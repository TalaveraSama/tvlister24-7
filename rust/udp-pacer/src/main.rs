//! Bounded MPEG-TS -> UDP worker. stdin is the backpressure boundary.
#![forbid(unsafe_code)]
use std::{
    env,
    io::{self, Read, Write},
    net::{Ipv4Addr, SocketAddrV4, UdpSocket},
    process,
    sync::mpsc::{self, Receiver, TryRecvError},
    thread,
    time::{Duration, Instant},
};

const TS: usize = 188;
const CHUNK: usize = TS * 224;
const QUEUE_CHUNKS: usize = 16;

#[derive(Debug)]
struct Config {
    destination: SocketAddrV4,
    bind: Ipv4Addr,
    kbps: u32,
    packet_size: usize,
    ttl: u32,
    fill: bool,
}
impl Config {
    fn parse(args: &[String]) -> Result<Self, String> {
        if args.len() != 7 {
            return Err("uso: tvlister-udp-pacer IP:PUERTO BIND_IPV4 KBPS 188|1316 TTL 0|1".into());
        }
        let destination: SocketAddrV4 = args[1].parse().map_err(|_| "destino IPv4 inválido")?;
        if destination.port() == 0 || destination.ip().is_unspecified() || destination.ip().is_broadcast() {
            return Err("destino UDP no permitido".into());
        }
        let bind = args[2].parse().map_err(|_| "bind IPv4 inválido")?;
        let kbps = args[3].parse().map_err(|_| "bitrate inválido")?;
        if !(100..=200_000).contains(&kbps) {
            return Err("KBPS debe estar entre 100 y 200000".into());
        }
        let packet_size = args[4].parse().map_err(|_| "tamaño inválido")?;
        if packet_size != TS && packet_size != TS * 7 {
            return Err("el datagrama debe medir 188 o 1316 bytes".into());
        }
        let ttl = args[5].parse().map_err(|_| "TTL inválido")?;
        if !(1..=255).contains(&ttl) {
            return Err("TTL debe estar entre 1 y 255".into());
        }
        let fill = match args[6].as_str() {
            "0" => false,
            "1" => true,
            _ => return Err("fill debe ser 0 o 1".into()),
        };
        Ok(Self { destination, bind, kbps, packet_size, ttl, fill })
    }
}

fn null_packet() -> [u8; TS] {
    let mut packet = [0xff; TS];
    packet[..4].copy_from_slice(&[0x47, 0x1f, 0xff, 0x10]);
    packet
}

/// Sync only after seeing two sync bytes 188 bytes apart. Never assumes
/// a pipe read ends on a TS boundary. Retains at most two packets of lookahead.
#[derive(Default)]
struct Aligner {
    bytes: std::collections::VecDeque<u8>,
    synced: bool,
    discarded: u64,
}
impl Aligner {
    fn extend(&mut self, bytes: &[u8]) { self.bytes.extend(bytes); }
    fn packet(&mut self) -> Option<[u8; TS]> {
        loop {
            if !self.synced {
                if self.bytes.len() <= TS { return None; }
                if self.bytes[0] == 0x47 && self.bytes[TS] == 0x47 {
                    self.synced = true;
                } else {
                    self.bytes.pop_front();
                    self.discarded += 1;
                    continue;
                }
            }
            if self.bytes.len() < TS { return None; }
            if self.bytes[0] != 0x47 {
                self.synced = false;
                continue;
            }
            let mut out = [0; TS];
            for byte in &mut out { *byte = self.bytes.pop_front()?; }
            return Some(out);
        }
    }
}

fn input() -> Receiver<io::Result<Vec<u8>>> {
    let (tx, rx) = mpsc::sync_channel(QUEUE_CHUNKS);
    thread::spawn(move || {
        let mut stdin = io::stdin().lock();
        loop {
            let mut bytes = vec![0; CHUNK];
            match stdin.read(&mut bytes) {
                Ok(0) => break,
                Ok(n) => { bytes.truncate(n); if tx.send(Ok(bytes)).is_err() { break; } }
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => { let _ = tx.send(Err(e)); break; }
            }
        }
    });
    rx
}

fn run(config: Config) -> io::Result<()> {
    let socket = UdpSocket::bind(SocketAddrV4::new(config.bind, 0))?;
    socket.set_multicast_ttl_v4(config.ttl)?;
    socket.set_write_timeout(Some(Duration::from_millis(250)))?;
    socket.connect(config.destination)?;
    let rx = input();
    let mut aligner = Aligner::default();
    let mut datagram = vec![0; config.packet_size];
    let mut used = 0;
    let mut started = false;
    let mut eof = false;
    // Per-datagram deadlines: no token debt and no catch-up burst after a pause.
    let interval = Duration::from_secs_f64(config.packet_size as f64 * 8.0 / (config.kbps as f64 * 1000.0));
    let mut deadline = Instant::now();
    let mut report_at = Instant::now();
    let mut sent_bytes: u64 = 0;
    let mut datagrams: u64 = 0;
    let mut null_packets: u64 = 0;
    let mut window_bytes: u64 = 0;
    loop {
        while used < datagram.len() {
            if let Some(packet) = aligner.packet() {
                datagram[used..used + TS].copy_from_slice(&packet);
                used += TS;
                started = true;
                continue;
            }
            // Read only when the current chunk is consumed: the bounded channel
            // cannot be silently emptied into an unbounded secondary queue.
            match rx.try_recv() {
                Ok(bytes) => aligner.extend(&bytes?),
                Err(TryRecvError::Disconnected) => { eof = true; break; }
                Err(TryRecvError::Empty) => break,
            }
        }
        if eof && used == 0 { break; }
        if used < datagram.len() {
            if !started || (!config.fill && !eof) {
                thread::sleep(Duration::from_millis(1));
                deadline = Instant::now();
                continue;
            }
            // A final partial datagram is padded with complete null packets.
            while used < datagram.len() {
                datagram[used..used + TS].copy_from_slice(&null_packet());
                used += TS;
                null_packets += 1;
            }
        }
        if let Some(wait) = deadline.checked_duration_since(Instant::now()) { thread::sleep(wait); }
        let n = socket.send(&datagram)?;
        if n != datagram.len() { return Err(io::Error::new(io::ErrorKind::WriteZero, "datagrama UDP parcial")); }
        deadline = Instant::now() + interval;
        used = 0;
        sent_bytes += n as u64;
        window_bytes += n as u64;
        datagrams += 1;
        let elapsed = report_at.elapsed();
        if elapsed >= Duration::from_secs(1) {
            let kbps = window_bytes as f64 * 8.0 / elapsed.as_secs_f64() / 1000.0;
            writeln!(io::stdout().lock(), "{{\"sent_bytes\":{sent_bytes},\"datagrams\":{datagrams},\"null_packets\":{null_packets},\"discarded_bytes\":{},\"sent_kbps\":{kbps:.2}}}", aligner.discarded)?;
            report_at = Instant::now();
            window_bytes = 0;
        }
    }
    if !aligner.bytes.is_empty() {
        eprintln!("EOF: {} bytes incompletos/no sincronizados descartados", aligner.bytes.len());
    }
    Ok(())
}
fn main() {
    let result = Config::parse(&env::args().collect::<Vec<_>>())
        .map_err(io::Error::other).and_then(run);
    if let Err(error) = result { eprintln!("udp-pacer: {error}"); process::exit(1); }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn null_is_standard_ts() { assert_eq!(&null_packet()[..4], &[0x47, 0x1f, 0xff, 0x10]); }
    #[test]
    fn arbitrary_read_boundaries() {
        let mut aligner = Aligner::default();
        let p = null_packet();
        aligner.extend(&p[..73]);
        assert!(aligner.packet().is_none());
        aligner.extend(&p[73..]);
        assert!(aligner.packet().is_none()); // Needs next sync byte.
        aligner.extend(&p);
        assert_eq!(aligner.packet(), Some(p));
        assert_eq!(aligner.packet(), Some(p));
        assert!(aligner.packet().is_none());
    }
    #[test]
    fn garbage_and_sync_loss() {
        let mut a = Aligner::default();
        a.extend(&[0, 1, 2, 0x47, 4]);
        a.extend(&null_packet()); a.extend(&null_packet());
        assert_eq!(a.packet(), Some(null_packet()));
        assert_eq!(a.discarded, 5);
        assert_eq!(a.packet(), Some(null_packet()));
        a.extend(&[0; TS]); a.extend(&null_packet()); a.extend(&null_packet());
        assert_eq!(a.packet(), Some(null_packet()));
        assert_eq!(a.discarded, 5 + TS as u64);
    }
    #[test]
    fn bounded_garbage() {
        let mut a = Aligner::default();
        for _ in 0..100 { a.extend(&[0; CHUNK]); assert!(a.packet().is_none()); assert!(a.bytes.len() <= TS); }
    }
    #[test]
    fn validates_configuration() {
        let valid: Vec<String> = ["pacer", "239.1.1.1:1234", "0.0.0.0", "3000", "1316", "16", "1"].map(String::from).to_vec();
        assert!(Config::parse(&valid).is_ok());
        for (index, value) in [(1, "0.0.0.0:1234"), (1, "127.0.0.1:0"), (2, "bad"), (3, "0"), (3, "NaN"), (4, "189"), (5, "256"), (6, "true")] {
            let mut args = valid.clone(); args[index] = value.into(); assert!(Config::parse(&args).is_err());
        }
    }
}
