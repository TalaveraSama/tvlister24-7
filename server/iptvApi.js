import { liveTsOnly, blockedPublicLiveOutput } from './liveOutputPolicy.js';
import { createTsResponseWriter, guardTsResponse } from './tsDelivery.js';
import { pipeContinuousTs } from './continuousTs.js';
import { waitForPlaybackSlot } from './sessionAdmission.js';
import { playbackSessionId, tagHlsManifest } from './playbackSession.js';
import { resolveLineOutput, advertisedLineOutputs } from './lineOutput.js';
import express from 'express';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { db } from './db.js';
import { getStreamBaseUrl } from './publicBase.js';
import { getEgressMbps } from './bandwidthMeter.js';
import { pickTarget } from './lbSelector.js';
import { getStreamHomeNodeId, isHomeNodeUsable } from './nodeAffinity.js';
import { resolveDeviceForLine } from './deviceRegistry.js';
import { signToken } from './auth.js';
import { extractClientIp, signUpstreamUrl, verifyUpstreamUrl, verifyToken, checkLoginRateLimit, clearLoginRateLimit, checkCredentialGate, noteCredentialFailure, clearCredentialFailures } from './auth.js';
import { isLiveChannel, ensureLiveState, liveUrlForPlayback, liveModeFor } from './youtubeLive.js';
import {
  registerDevice,
  verifyDeviceToken,
  revokeDevice,
  touchDeviceByToken,
  activeDeviceCount,
  listLineDevices,
  publicDevice,
  normalizeDeviceId,
  DEVICE_TOKEN_TTL_SECONDS
} from './devices.js';
import { resolveFlussonicUrlCandidates } from './flussonicImporter.js';
import { getOrCreateMnfSession, MnfToTsRemuxer } from './mnfProtocol.js';
import { resolveIpGeoSync } from './geoIspResolver.js';
import { ensureSlateManifestForStream, pipeSlateContinuousMpegTs } from './offlineSlateEngine.js';
import {
  isJellyfinRelaySource,
  isJellyfinStreamSource,
  isLegacyJellyfinDirectUrl,
  jellyfinItemIdFromSource,
  legacyJellyfinItemId,
  jellyfinStreamUrl
} from './jellyfin.js';
import { resolvePublicPosterUrl, normalizeXuiOrTmdbImageUrl, verifyLocalPosterPath } from './vodSyncTmdb.js';
import {
  computeChannel247LiveState,
  getLocalHlsManifestPath,
  getFreshLocalHlsManifestPath,
  getArchiveSegmentsInRange,
  buildFfmpegArgsForStream,
  startSupervisedWorker,
  hasWorkerMpegTsFeed,
  subscribeWorkerMpegTs,
  subscribeWorkerMpegTsAuto,
  getWorkerPid,
  getFfmpegEngineConfig,
  isFfmpegAvailable,
  getFfmpegBin,
  isStreamAudioLeveled,
  HLS_ROOT,
  DISK_HLS_ROOT,
  resolveHlsDirForKey,
  ARCHIVE_ROOT
} from './streamEngine.js';

export const iptvRouter = express.Router();
iptvRouter.use((req, res, next) => {
  if (liveTsOnly() && blockedPublicLiveOutput(req.path)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(403).type('text/plain').send('LIVE_TS_ONLY: selecciona MPEG-TS en el reproductor');
  }
  next();
});
iptvRouter.use((req, res, next) => {
  req.playbackSession = playbackSessionId(req.query._session);
  const send = res.send.bind(res);
  res.send = (body) => send(typeof body === 'string' && body.startsWith('#EXTM3U') && body.includes('#EXT-X-')
    ? tagHlsManifest(body, req.playbackSession) : body);
  next();
});

// Ensure CORS headers on all IPTV / WebTV / HLS player endpoints
iptvRouter.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Authorization, Origin, Accept');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

function xmlEscape(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatXmltvDate(isoOrDate) {
  const d = new Date(isoOrDate);
  const pad = (n) => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear().toString() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    ' +0000'
  );
}

export { getBaseUrl, getStreamBaseUrl } from './publicBase.js';

export function authenticateLine(username, password, req = null) {
  if (!username || !password) return { error: 'Credenciales requeridas', code: 401 };

  // Puerta anti-fuerza bruta: cuenta fallos por IP (10 min, 20 intentos) y los
  // aplica ANTES de mirar la contraseña. Un reproductor que acierta limpia el
  // contador, así que la reproducción normal no se ve afectada.
  const clientIp = req ? extractClientIp(req) : '';
  if (clientIp) {
    const gate = checkCredentialGate(clientIp);
    if (!gate.allowed) {
      return { error: `Demasiados intentos fallidos. Espera ${gate.retrySec} segundos.`, code: 429, retrySec: gate.retrySec };
    }
  }

  const line = db.prepare('SELECT * FROM lines WHERE username = ? AND password = ?').get(username, password);
  if (!line) {
    if (clientIp) noteCredentialFailure(clientIp);
    return { error: 'Usuario o contraseña inválidos', code: 401 };
  }
  if (clientIp) clearCredentialFailures(clientIp);
  if (line.status !== 'active') return { error: 'Línea suspendida o bloqueada', code: 403 };
  if (line.exp_date && new Date(line.exp_date).getTime() < Date.now()) {
    return { error: 'Suscripción expirada', code: 403 };
  }
  if (req && line.allowed_ips && line.allowed_ips.trim().length > 0 && line.allowed_ips.trim() !== '[]') {
    const clientIp = extractClientIp(req);
    const allowedList = line.allowed_ips.split(',').map((s) => s.trim()).filter(Boolean);
    if (allowedList.length > 0 && !allowedList.includes(clientIp)) {
      return { error: 'IP no autorizada para esta línea', code: 403 };
    }
  }

  // Registro de aparatos por MAC: el equipo se apunta solo en la primera
  // conexión y, si la línea ya tiene su cupo lleno, se rechaza (sólo en modo
  // `enforce`; por defecto `monitor` únicamente apunta y avisa).
  // `active_cons` que se le contesta a la app tiene que ser el de conexiones
  // vivas: hay reproductores que comparan ese número con `max_connections` y,
  // si sale lleno, muestran «tu cuenta ya está en uso en otro aparato».
  const registry = resolveDeviceForLine(line, req, { ip: clientIp });
  if (!registry.ok) {
    return {
      error: registry.message || 'Este aparato no está autorizado en la línea',
      code: registry.code || 403,
      device_error: registry.error,
      registry_mode: registry.mode
    };
  }
  return { line, device: registry.device || null, registry_mode: registry.mode };
}

function getAllowedIdSetsForLine(line) {
  let bouquetIds = [];
  try {
    bouquetIds = JSON.parse(line.bouquet_ids_json || '[]').map(Number).filter(Boolean);
  } catch {
    bouquetIds = [];
  }

  const allBouquets = db.prepare('SELECT * FROM bouquets').all();
  const matched = bouquetIds.length > 0 ? allBouquets.filter((b) => bouquetIds.includes(b.id)) : allBouquets;

  const streamSet = new Set();
  const ch247Set = new Set();
  const vodSet = new Set();
  const seriesSet = new Set();

  for (const b of matched) {
    try {
      JSON.parse(b.stream_ids_json || '[]').forEach((id) => streamSet.add(Number(id)));
      JSON.parse(b.channel247_ids_json || '[]').forEach((id) => ch247Set.add(Number(id)));
      JSON.parse(b.vod_ids_json || '[]').forEach((id) => vodSet.add(Number(id)));
      JSON.parse(b.series_ids_json || '[]').forEach((id) => seriesSet.add(Number(id)));
    } catch {
      // ignore malformed JSON
    }
  }

  return { streamSet, ch247Set, vodSet, seriesSet };
}

export function isItemAllowedForLine(line, kind, itemId) {
  const { streamSet, ch247Set, vodSet, seriesSet } = getAllowedIdSetsForLine(line);
  const idNum = Number(itemId);
  if (kind === 'live') return streamSet.size === 0 || streamSet.has(idNum);
  if (kind === 'channel247') return ch247Set.size === 0 || ch247Set.has(idNum);
  if (kind === 'vod') return vodSet.size === 0 || vodSet.has(idNum);
  if (kind === 'series') return seriesSet.size === 0 || seriesSet.has(idNum);
  return true;
}

export function expandStreamUpstreamUrls(stream) {
  // Sin failover: se reproduce únicamente el source activo del canal (source_url).
  // Si el canal tiene un segundo source guardado, NO se toca hasta que el
  // administrador cambie a él a mano.
  const rawList = [stream?.source_url].filter(Boolean);
  const expanded = [];
  for (const raw of rawList) {
    const trimmed = String(raw).trim();
    if (/^mnfs?:\/\//i.test(trimmed)) {
      expanded.push(trimmed.replace(/^mnf(s?):\/\//i, 'http$1://'));
    } else {
      for (const cand of resolveFlussonicUrlCandidates(trimmed)) {
        if (cand && !expanded.includes(cand)) expanded.push(cand);
      }
    }
  }
  return expanded;
}

function getAllowedContentForLine(line) {
  const { streamSet, ch247Set, vodSet, seriesSet } = getAllowedIdSetsForLine(line);

  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC').all();
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const allStreams = db.prepare('SELECT * FROM streams ORDER BY sort_order ASC, id ASC').all();
  const allCh247 = db.prepare('SELECT * FROM channels_247 ORDER BY sort_order ASC, id ASC').all();
  const allVod = db.prepare('SELECT * FROM vod_items ORDER BY id ASC').all();
  const allSeries = db.prepare('SELECT * FROM series ORDER BY id ASC').all();
  const allEpisodes = db.prepare('SELECT * FROM series_episodes ORDER BY season_num ASC, episode_num ASC, id ASC').all();

  const streams = (streamSet.size > 0 ? allStreams.filter((s) => streamSet.has(s.id)) : allStreams).map((s) => ({
    ...s,
    category_name: catMap.get(s.category_id) || 'Canales en Vivo'
  }));

  const channels247 = (ch247Set.size > 0 ? allCh247.filter((c) => ch247Set.has(c.id)) : allCh247).map((c) => ({
    ...c,
    category_name: catMap.get(c.category_id) || 'Canales 24/7'
  }));

  const vodItems = (vodSet.size > 0 ? allVod.filter((v) => vodSet.has(v.id)) : allVod).map((v) => ({
    ...v,
    category_name: catMap.get(v.category_id) || 'Películas VOD'
  }));

  const seriesItems = (seriesSet.size > 0 ? allSeries.filter((sr) => seriesSet.has(sr.id)) : allSeries).map((sr) => ({
    ...sr,
    category_name: catMap.get(sr.category_id) || 'Series TV',
    episodes: allEpisodes.filter((ep) => ep.series_id === sr.id)
  }));

  return { categories, streams, channels247, vodItems, seriesItems };
}

// HTTP 206 Byte-Range Media Streamer for local files (e.g. /home/xui/content/... or local disk VOD)
function getMediaMimeType(filePath = '') {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mp4' || ext === '.m4v') return 'video/mp4';
  if (ext === '.mkv') return 'video/x-matroska';
  if (ext === '.ts') return 'video/mp2t';
  if (ext === '.m3u8') return 'application/vnd.apple.mpegurl';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.avi') return 'video/x-msvideo';
  if (ext === '.mov') return 'video/quicktime';
  return 'application/octet-stream';
}

function serveLocalMediaFileWithRange(req, res, filePath, connId = null) {
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) return res.status(404).send('Archivo multimedia no válido');
  } catch {
    return res.status(404).send('Archivo multimedia local no encontrado');
  }

  const totalSize = stat.size;
  const contentType = getMediaMimeType(filePath);
  const range = req.headers.range;

  if (req.socket) req.socket.setTimeout(0);
  if (connId) {
    attachLiveConnectionSocket(connId, req, res);
  }

  if (req.method === 'HEAD') {
    res.writeHead(200, {
      'Content-Length': totalSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes'
    });
    return res.end();
  }

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;
    if (Number.isNaN(start) || start >= totalSize || end >= totalSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
      return res.end();
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${totalSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType
    });
    return fs.createReadStream(filePath, { start, end }).pipe(res);
  }

  res.writeHead(200, {
    'Content-Length': totalSize,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes'
  });
  return fs.createReadStream(filePath).pipe(res);
}

// Rewrite upstream HLS .m3u8 manifest so all segments & sub-playlists route through Stream Shield proxy
function rewriteHlsManifestForProxy(manifestText, manifestFinalUrl, proxyPrefix, streamId) {
  const selfPrefix = proxyPrefix.replace(/\/hls_proxy\/.*$/, '');
  const resolveAndSign = (rawUri) => {
    const trimmed = rawUri.trim();
    if (!trimmed) return trimmed;
    let absUrl;
    try {
      absUrl = new URL(trimmed, manifestFinalUrl).toString();
    } catch {
      return trimmed;
    }
    // La clave del DRM la sirve este mismo panel y ya está protegida por su
    // token: no hace falta (ni conviene) dar otra vuelta por el proxy.
    if (/\.\/|^https?:\/\//.test(trimmed) || trimmed.startsWith('/')) {
      try {
        const u = new URL(absUrl);
        if (selfPrefix && absUrl.startsWith(selfPrefix)) {
          return absUrl;
        }
      } catch {
        /* seguimos con la firma normal */
      }
    }
    const { u, sig } = signUpstreamUrl(absUrl, streamId);
    return `${proxyPrefix}?u=${encodeURIComponent(u)}&sig=${encodeURIComponent(sig)}`;
  };

  return manifestText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." inside #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA
        return line.replace(/URI="([^"]+)"/g, (_m, uriVal) => `URI="${resolveAndSign(uriVal)}"`);
      }
      return resolveAndSign(trimmed);
    })
    .join('\n');
}

/**
 * Elige quién atiende esta petición: el maestro o uno de los balancers.
 *
 * - Se mira el **ancho de banda** de cada nodo (lo que dice su latido), no sólo
 *   CPU/conexiones: así un VPS con 1 Gbps entra en el reparto y deja de recibir
 *   clientes cuando se llena.
 * - El maestro participa con su capacidad (`master_max_bandwidth_mbps`, 800 por
 *   defecto) y su salida **medida** en este proceso; si es el más libre, se
 *   sirve en local (devolver null).
 * - `lb_master_offload_pct` (0 = repartir siempre; 70 = el maestro sólo suelta
 *   clientes al pasar del 70 %).
 */
function selectEdgeRedirect(req, opts = {}) {
  if (String(req.query.edge_origin || '') === '1') return null;

  const streamId = Number(opts.streamId) || 0;

  // Afinidad canal -> nodo: si el canal está asignado a un balancer sano, TODOS
  // sus clientes van ahí (así cada nodo pide sólo sus canales al maestro y su
  // 1 Gbps se suma de verdad). Si el nodo está lleno o caído, sigue el reparto.
  if (streamId > 0) {
    const homeId = getStreamHomeNodeId(streamId);
    if (homeId) {
      const home = db.prepare('SELECT * FROM servers WHERE id = ?').get(homeId);
      if (isHomeNodeUsable(home)) {
        const protoHome = home.https_port && req.protocol === 'https' ? 'https' : 'http';
        const portHome = protoHome === 'https' ? home.https_port : home.port || 8096;
        return { serverId: home.id, url: `${protoHome}://${home.host}:${portHome}${req.originalUrl}` };
      }
    }
  }

  const settings = Object.fromEntries(
    db
      .prepare(
        "SELECT key, value FROM settings WHERE key IN ('lb_routing_mode','master_max_bandwidth_mbps','lb_master_offload_pct')"
      )
      .all()
      .map((r) => [r.key, r.value])
  );

  const masterCap = Number(settings.master_max_bandwidth_mbps) || 800;
  const masterRatio = masterCap > 0 ? getEgressMbps() / masterCap : 0;

  const healthyEdges = db
    .prepare(
      `SELECT * FROM servers
       WHERE is_main = 0
         AND status = 'online'
         AND last_heartbeat_at IS NOT NULL
         AND datetime(last_heartbeat_at) >= datetime('now', '-90 seconds')`
    )
    .all();

  const best = pickTarget({
    nodes: healthyEdges,
    masterRatio,
    mode: String(settings.lb_routing_mode || 'load'),
    country: (req.headers['cf-ipcountry'] || req.headers['x-country-code'] || '').toUpperCase().trim(),
    isp: (req.headers['x-isp'] || req.headers['user-agent'] || '').toLowerCase(),
    offloadPct: Number(settings.lb_master_offload_pct) || 0
  });
  if (!best) return null;

  const proto = best.https_port && req.protocol === 'https' ? 'https' : 'http';
  const port = proto === 'https' ? best.https_port : best.port || 8096;
  return {
    serverId: best.id,
    url: `${proto}://${best.host}:${port}${req.originalUrl}`
  };
}

const activeLiveSockets = new Map(); // connId -> Set<{ close: () => void, hb: NodeJS.Timeout }>

let lastPruneAt = 0;
const PRUNE_INTERVAL_MS = 30_000;

/**
 * Limpia conexiones muertas como máximo cada 30 s.
 * Antes se ejecutaba en CADA petición de segmento: con 145 canales y varios
 * clientes eso son cientos de DELETE/escaneos por segundo que bloquean el
 * event loop de Node y provocan tirones en la reproducción.
 */
// Una conexión viva late cada 30 s (manifiesto/segmento HLS o el latido del
// socket MPEG-TS). Con 2 minutos sin latido se da por muerta: antes las de
// MPEG-TS aguantaban 15 minutos ocupando el cupo, y el cliente veía «cuenta en
// uso en otro aparato» sin que hubiera nadie reproduciendo.
const CONNECTION_STALE_SECONDS = 120;

export function pruneStaleConnections(force = false) {
  const now = Date.now();
  if (!force && now - lastPruneAt < PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;
  try {
    db.prepare(
      `DELETE FROM active_connections
       WHERE datetime(last_ping_at) < datetime('now', ?)`
    ).run(`-${CONNECTION_STALE_SECONDS} seconds`);
  } catch {
    // ignore SQLite busy race
  }
}

/**
 * Conexiones vivas de una línea. Se depura primero y se cuenta sólo lo que ha
 * latido hace menos de 2 minutos, así una sesión que se cortó no ocupa hueco.
 */
export function countLiveConnections(lineId) {
  // Aquí se depura siempre (una sentencia con índice): si se dejara al throttle
  // de 30 s, el panel seguiría enseñando sesiones fantasma al abrir la lista.
  pruneStaleConnections(true);
  try {
    return db
      .prepare(
        `SELECT COUNT(*) AS c FROM active_connections
          WHERE line_id = ? AND datetime(last_ping_at) >= datetime('now', ?)`
      )
      .get(Number(lineId), `-${CONNECTION_STALE_SECONDS} seconds`).c;
  } catch {
    return 0;
  }
}

export function attachLiveConnectionSocket(connId, req, res, onForceClose = null) {
  if (!connId) return;
  const hb = setInterval(() => {
    try {
      db.prepare("UPDATE active_connections SET last_ping_at = datetime('now') WHERE id = ?").run(connId);
    } catch {
      // ignore
    }
  }, 30_000);
  hb.unref?.();

  const handle = {
    hb,
    close: () => {
      clearInterval(hb);
      try {
        if (typeof onForceClose === 'function') onForceClose();
      } catch {
        // ignore
      }
      try {
        if (res && !res.writableEnded) res.destroy();
      } catch {
        // ignore
      }
    }
  };

  let set = activeLiveSockets.get(connId);
  if (!set) {
    set = new Set();
    activeLiveSockets.set(connId, set);
  }
  set.add(handle);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearInterval(hb);
    try { if (typeof onForceClose === 'function') onForceClose(); } catch { /* cleanup best effort */ }
    const s = activeLiveSockets.get(connId);
    if (s) {
      s.delete(handle);
      if (s.size === 0) activeLiveSockets.delete(connId);
    }
    try {
      if (!activeLiveSockets.has(connId)) db.prepare('DELETE FROM active_connections WHERE id = ?').run(connId);
    } catch {
      // ignore
    }
  };

  if (res && typeof res.once === 'function') res.once('close', cleanup);
}

export function kickConnectionSocket(connId) {
  const numericId = Number(connId);
  const set = activeLiveSockets.get(numericId);
  if (set) {
    for (const h of set) {
      h.close();
    }
    activeLiveSockets.delete(numericId);
  }
  db.prepare('DELETE FROM active_connections WHERE id = ?').run(numericId);
}

export function kickAllLineConnections(lineId) {
  const rows = db.prepare('SELECT id FROM active_connections WHERE line_id = ?').all(Number(lineId));
  for (const r of rows) {
    kickConnectionSocket(r.id);
  }
}


export function recordConnection(req, line, targetType, targetId, targetName, protocol = 'HLS', serverId = 1) {
  pruneStaleConnections();

  const ip = extractClientIp(req);

  const sessionKey = req.playbackSession || (req.playbackSession = playbackSessionId(req.query?._session));
  const ua = String(req.headers?.['user-agent'] || 'IPTV Player').trim().slice(0, 255) || 'IPTV Player';
  const geo = resolveIpGeoSync(ip, req);
  const country = geo.country || '--';
  const isp = geo.isp || 'Detectando ISP...';

  const existing = db
    .prepare(
      'SELECT id, country, isp FROM active_connections WHERE line_id = ? AND session_key = ?'
    )
    .get(line.id, sessionKey);

  if (existing) {
    const nextCountry = country !== '--' ? country : existing.country || '--';
    const nextIsp = isp !== 'Detectando ISP...' ? isp : existing.isp || isp;
    db.prepare(
      "UPDATE active_connections SET last_ping_at = datetime('now'), target_name = ?, protocol = ?, user_agent = ?, country = ?, isp = ?, server_id = ?, target_type = ?, target_id = ?, ip_address = ? WHERE id = ?"
    ).run(targetName, protocol, ua, nextCountry, nextIsp, serverId, targetType, targetId, ip, existing.id);
    return { allowed: true, connId: existing.id };
  }

  // Sólo cuentan las conexiones vivas: una fila vieja (cliente que se fue sin
  // cerrar) no debe ocupar el cupo de quien sí está viendo.
  const activeCount = db
    .prepare(
      `SELECT COUNT(*) as c FROM active_connections
        WHERE line_id = ? AND datetime(last_ping_at) >= datetime('now', ?)`
    )
    .get(line.id, `-${CONNECTION_STALE_SECONDS} seconds`).c;

  if (activeCount >= line.max_connections) {
    return { allowed: false, error: 'Límite máximo de conexiones simultáneas alcanzado' };
  }

  const info = db.prepare(`
    INSERT INTO active_connections (line_id, username, target_type, target_id, target_name, ip_address, country, isp, user_agent, protocol, server_id, session_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(line.id, line.username, targetType, targetId, targetName, ip, country, isp, ua, protocol, serverId, sessionKey);

  const newConnId = Number(info.lastInsertRowid);
  return { allowed: true, connId: newConnId };
}

async function serveSubscriberOfflineSlate(req, res, stream, username, password, protocol, connId = null) {
  const slate = await ensureSlateManifestForStream(stream);
  if (!slate || !slate.manifest) return false;

  if (protocol === 'MPEG-TS') {
    if (connId) attachLiveConnectionSocket(connId, req, res);
    pipeSlateContinuousMpegTs(req, res, slate.workerKey);
    return true;
  }

  const content = fs.readFileSync(slate.manifest, 'utf8');
  const baseSegUrl = `/hls_out/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${slate.workerKey}/`;
  const rewritten = content.replace(/^(?!#)([^\r\n]+)$/gm, (m) => `${baseSegUrl}${path.basename(m.trim())}`);
  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-TVLister-Fallback', 'offline-slate-loop');
  res.send(rewritten);
  return true;
}

function wakeOnDemandTranscodeIfNeeded(stream) {
  if (!isFfmpegAvailable()) return false;
  const workerKey = `stream_${stream.id}`;
  if (getWorkerPid(workerKey)) return true;

  const profile = stream.transcode_profile_id
    ? db.prepare('SELECT * FROM transcode_profiles WHERE id = ?').get(stream.transcode_profile_id)
    : null;

  const audioLeveled = isStreamAudioLeveled(stream, profile);
  const isRemuxOrTranscodeProfile =
    Boolean(stream.headend_node_id) ||
    audioLeveled ||
    (profile &&
      ((profile.video_codec && profile.video_codec !== 'copy') ||
        (profile.audio_codec && profile.audio_codec !== 'copy') ||
        Number(stream.transcode_profile_id) > 1 ||
        /copy\/copy|remux|2\.5|nivelado/i.test(String(profile.name || ''))));

  const needsFfmpeg =
    stream.stream_mode === 'transcode' || (stream.stream_mode === 'ondemand' && isRemuxOrTranscodeProfile);

  if (!needsFfmpeg) return false;

  startSupervisedWorker(
    workerKey,
    () => {
      const fresh = db.prepare('SELECT * FROM streams WHERE id = ?').get(stream.id);
      if (!fresh || fresh.status !== 'running') return null;
      const prof = fresh.transcode_profile_id
        ? db.prepare('SELECT * FROM transcode_profiles WHERE id = ?').get(fresh.transcode_profile_id)
        : null;
      return buildFfmpegArgsForStream(fresh, prof);
    },
    (pid) => {
      db.prepare('UPDATE streams SET pid = ? WHERE id = ?').run(pid, stream.id);
    }
  );
  return Boolean(getWorkerPid(workerKey));
}

async function waitForFreshWorkerManifest(workerKey, maxWaitMs = 4200) {
  let manifest = getFreshLocalHlsManifestPath(workerKey, 18);
  if (manifest) return manifest;
  if (!getWorkerPid(workerKey)) return null;

  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 180));
    manifest = getFreshLocalHlsManifestPath(workerKey, 18);
    if (manifest) return manifest;
    if (!getWorkerPid(workerKey)) break;
  }
  return getFreshLocalHlsManifestPath(workerKey, 18);
}

// 1. Standard M3U / M3U_Plus Playlist Generator (/get.php)
iptvRouter.get('/get.php', (req, res) => {
  const defaultFmtRow = db.prepare("SELECT value FROM settings WHERE key = 'default_output_format'").get();
  const { username, password } = req.query;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).type('text/plain').send(auth.error);

  const output = liveTsOnly() ? 'ts' : resolveLineOutput(req.query.output, auth.line.preferred_output, defaultFmtRow?.value);
  const baseUrl = getStreamBaseUrl(req);
  const isMnfOutput = output === 'mnf';
  const ext = isMnfOutput ? 'mnf' : output === 'ts' ? 'ts' : 'm3u8';
  const livePrefix = isMnfOutput ? 'mnf' : 'live';
  const { streams, channels247, vodItems, seriesItems } = getAllowedContentForLine(auth.line);

  const epgUrl = `${baseUrl}/xmltv.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
  const linesOut = [`#EXTM3U x-tvg-url="${epgUrl}"`];

  let chNo = 1;
  for (const s of streams) {
    const catchupAttr =
      s.tv_archive_days > 0
        ? ` catchup="default" catchup-days="${s.tv_archive_days}" catchup-source="${baseUrl}/timeshift/${encodeURIComponent(username)}/${encodeURIComponent(password)}/{duration}/{Y}-{m}-{d}:{H}-{M}/${s.id}.m3u8"`
        : '';
    const pubLogo = resolvePublicPosterUrl(s.logo_url, baseUrl);
    linesOut.push(
      `#EXTINF:-1 tvg-chno="${chNo++}" tvg-id="${s.epg_channel_id || `stream-${s.id}`}" tvg-name="${s.name}" tvg-logo="${pubLogo}"${catchupAttr} group-title="${s.category_name}",${s.name}`
    );
    linesOut.push(`${baseUrl}/${livePrefix}/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${s.id}.${ext}`);
  }

  for (const ch of channels247) {
    const virtualId = 10000 + ch.id;
    linesOut.push(
      `#EXTINF:-1 tvg-chno="${chNo++}" tvg-id="${ch.epg_channel_id || `ch247-${ch.id}`}" tvg-name="${ch.name}" tvg-logo="${ch.logo_url || ''}" group-title="${ch.category_name}",[24/7] ${ch.name}`
    );
    linesOut.push(`${baseUrl}/live/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${virtualId}.${ext === 'mnf' ? 'm3u8' : ext}`);
  }

  for (const v of vodItems) {
    linesOut.push(
      `#EXTINF:-1 tvg-id="" tvg-name="${v.title}" tvg-logo="${v.poster_url || ''}" group-title="VOD - ${v.category_name}",${v.title} (${v.release_year || ''})`
    );
    linesOut.push(
      `${baseUrl}/movie/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${v.id}.${v.container_ext || 'mp4'}`
    );
  }

  for (const sr of seriesItems) {
    for (const ep of sr.episodes || []) {
      const sPad = String(ep.season_num).padStart(2, '0');
      const ePad = String(ep.episode_num).padStart(2, '0');
      linesOut.push(
        `#EXTINF:-1 tvg-id="" tvg-name="${sr.title} S${sPad}E${ePad}" tvg-logo="${sr.poster_url || ''}" group-title="Series - ${sr.title}",${sr.title} S${sPad}E${ePad} - ${ep.title}`
      );
      linesOut.push(
        `${baseUrl}/series/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${ep.id}.${ep.container_ext || 'mp4'}`
      );
    }
  }

  res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8');
  res.setHeader('Content-Disposition', `inline; filename="tvlister_${username}.m3u"`);
  res.send(linesOut.join('\n') + '\n');
});

// 1b. Enigma2 Bouquet Feed (/enigma2.php)
iptvRouter.get('/enigma2.php', (req, res) => {
  const { username, password, type = 'get_live_streams' } = req.query;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).type('text/plain').send(auth.error);

  const baseUrl = getStreamBaseUrl(req);
  const { streams, channels247, vodItems } = getAllowedContentForLine(auth.line);

  const xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<items>'];
  if (type === 'get_vod_streams') {
    for (const v of vodItems) {
      xml.push('  <channel>');
      xml.push(`    <title>${Buffer.from(v.title).toString('base64')}</title>`);
      xml.push(`    <description>${Buffer.from(v.plot || '').toString('base64')}</description>`);
      xml.push(`    <stream_url><![CDATA[${baseUrl}/movie/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${v.id}.${v.container_ext || 'mp4'}]]></stream_url>`);
      xml.push('  </channel>');
    }
  } else {
    for (const s of streams) {
      xml.push('  <channel>');
      xml.push(`    <title>${Buffer.from(s.name).toString('base64')}</title>`);
      xml.push(`    <stream_url><![CDATA[${baseUrl}/live/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${s.id}.ts]]></stream_url>`);
      xml.push('  </channel>');
    }
    for (const ch of channels247) {
      xml.push('  <channel>');
      xml.push(`    <title>${Buffer.from(`[24/7] ${ch.name}`).toString('base64')}</title>`);
      xml.push(`    <stream_url><![CDATA[${baseUrl}/live/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${10000 + ch.id}.m3u8]]></stream_url>`);
      xml.push('  </channel>');
    }
  }
  xml.push('</items>');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(xml.join('\n'));
});

// 2. Standard XMLTV Electronic Program Guide (/xmltv.php & /xmltv.xml.gz)
function buildXmltvPayload() {
  const streams = db.prepare('SELECT * FROM streams ORDER BY sort_order ASC, id ASC').all();
  const channels247 = db.prepare('SELECT * FROM channels_247 ORDER BY sort_order ASC, id ASC').all();
  const staticPrograms = db.prepare('SELECT * FROM epg_programs ORDER BY start_time ASC').all();

  const xml = ['<?xml version="1.0" encoding="UTF-8"?>'];
  xml.push('<tv generator-info-name="TVLister 24/7 Engine" generator-info-url="https://tvlister24-7.local">');

  for (const s of streams) {
    const cid = xmlEscape(s.epg_channel_id || `stream-${s.id}`);
    xml.push(`  <channel id="${cid}">`);
    xml.push(`    <display-name>${xmlEscape(s.name)}</display-name>`);
    if (s.logo_url) xml.push(`    <icon src="${xmlEscape(s.logo_url)}" />`);
    xml.push('  </channel>');
  }

  for (const ch of channels247) {
    const cid = xmlEscape(ch.epg_channel_id || `ch247-${ch.id}`);
    xml.push(`  <channel id="${cid}">`);
    xml.push(`    <display-name>${xmlEscape(ch.name)}</display-name>`);
    if (ch.logo_url) xml.push(`    <icon src="${xmlEscape(ch.logo_url)}" />`);
    xml.push('  </channel>');
  }

  for (const p of staticPrograms) {
    xml.push(
      `  <programme start="${formatXmltvDate(p.start_time)}" stop="${formatXmltvDate(p.end_time)}" channel="${xmlEscape(p.channel_epg_id)}">`
    );
    xml.push(`    <title lang="${xmlEscape(p.lang || 'es')}">${xmlEscape(p.title)}</title>`);
    if (p.description) {
      xml.push(`    <desc lang="${xmlEscape(p.lang || 'es')}">${xmlEscape(p.description)}</desc>`);
    }
    xml.push('  </programme>');
  }

  for (const ch of channels247) {
    const cid = xmlEscape(ch.epg_channel_id || `ch247-${ch.id}`);
    const state = computeChannel247LiveState(ch);
    for (const slot of state.schedule) {
      xml.push(
        `  <programme start="${formatXmltvDate(slot.start_iso)}" stop="${formatXmltvDate(slot.end_iso)}" channel="${cid}">`
      );
      xml.push(`    <title lang="es">${xmlEscape(slot.title)}</title>`);
      xml.push(`    <desc lang="es">Emisión continua 24/7 en ${xmlEscape(ch.name)}.</desc>`);
      xml.push('  </programme>');
    }
  }

  xml.push('</tv>');
  return xml.join('\n');
}

iptvRouter.get(['/xmltv.php', '/xmltv.xml.gz'], (req, res) => {
  const { username, password, gzip } = req.query;
  if (username || password) {
    const auth = authenticateLine(username, password, req);
    if (auth.error) return res.status(auth.code).type('text/plain').send(auth.error);
  }

  const xmlBody = buildXmltvPayload();
  if (req.path.endsWith('.gz') || gzip === '1' || gzip === 'true') {
    const compressed = zlib.gzipSync(Buffer.from(xmlBody, 'utf8'));
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'inline; filename="xmltv.xml.gz"');
    return res.send(compressed);
  }

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(xmlBody);
});

// 3. Xtream Codes Compatible Player & Panel API (/player_api.php & /panel_api.php)
const handlePlayerApi = (req, res) => {
  const params = { ...req.query, ...req.body };
  const { username, password, action } = params;

  // Fuerza bruta contra las líneas por la API del reproductor: mismas
  // credenciales que la lista M3U, así que se frena igual que el login del
  // panel. El freno se mira ANTES de autenticar (si se mirara sólo al fallar,
  // el que acierta a la duodécima seguiría entrando y no frenaría nada).
  const clientIp = extractClientIp(req);
  const limit = checkLoginRateLimit(clientIp);
  if (!limit.allowed) {
    res.set('Retry-After', String(limit.retrySec));
    return res.json({
      user_info: { auth: 0, message: `Demasiados intentos. Espera ${limit.retrySec} segundos.` },
      error: 'rate_limited',
      retry_after: limit.retrySec
    });
  }
  const auth = authenticateLine(username, password, req);
  if (auth.error) {
    return res.json({ user_info: { auth: 0, message: auth.error } });
  }
  clearLoginRateLimit(clientIp);

  const { line } = auth;
  const baseUrl = getStreamBaseUrl(req);
  const parsedUrl = new URL(baseUrl);
  const { categories, streams, channels247, vodItems, seriesItems } = getAllowedContentForLine(line);
  const activeConns = countLiveConnections(line.id);

  if (!action) {
    return res.json({
      user_info: {
        username: line.username,
        password: line.password,
        message: 'Bienvenido a TVLister 24/7',
        auth: 1,
        status: 'Active',
        exp_date: line.exp_date ? String(Math.floor(new Date(line.exp_date).getTime() / 1000)) : null,
        is_trial: String(line.is_trial),
        active_cons: String(activeConns),
        created_at: String(Math.floor(new Date(line.created_at).getTime() / 1000 || Date.now() / 1000)),
        max_connections: String(line.max_connections),
        allowed_output_formats: liveTsOnly() ? ['ts'] : advertisedLineOutputs(line.preferred_output, db.prepare("SELECT value FROM settings WHERE key = 'default_output_format'").get()?.value)
      },
      server_info: {
        url: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? '443' : '80'),
        https_port: '443',
        server_protocol: parsedUrl.protocol.replace(':', ''),
        rtmp_port: '1935',
        timezone: 'UTC',
        timestamp_now: Math.floor(Date.now() / 1000),
        time_now: new Date().toISOString()
      }
    });
  }

  // --- Aparatos (anti-compartición) ---------------------------------------
  // La app se identifica UNA vez y guarda el token. A partir de ahí el panel
  // sabe cuántos aparatos tiene la línea y puede desvincularlos sin cambiar la
  // contraseña a nadie.
  if (action === 'register_device') {
    const reg = registerDevice(
      line,
      {
        device_id: params.device_id,
        device_name: params.device_name || params.model,
        platform: params.platform || params.os,
        app_version: params.app_version || params.version
      },
      clientIp
    );
    if (!reg.ok) {
      return res.status(reg.code).json({
        auth: 1,
        registered: false,
        error: reg.error,
        message: reg.message
      });
    }
    return res.json({
      auth: 1,
      registered: true,
      device: reg.device,
      device_token: reg.token,
      token_ttl_seconds: reg.expires_in,
      device_limit: reg.limit,
      device_lock: Number(line.device_lock) === 1,
      // Lo que la app compara con `max_connections`: conexiones vivas, no
      // aparatos apuntados (si no, la app pinta «cuenta en uso en otro aparato»).
      active_cons: String(countLiveConnections(line.id)),
      max_connections: String(line.max_connections)
    });
  }

  if (action === 'heartbeat') {
    const token = String(params.device_token || req.headers['x-device-token'] || '').trim();
    if (!token) return res.status(400).json({ auth: 0, error: 'device_token_required', message: 'Falta device_token' });
    const check = verifyDeviceToken(token, { lineId: line.id });
    if (!check) return res.status(401).json({ auth: 0, error: 'device_invalid', message: 'Token de aparato inválido' });
    if (check.revoked) {
      return res.status(403).json({ auth: 0, error: 'device_revoked', message: 'Aparato desvinculado. Contacta con tu proveedor.' });
    }
    touchDeviceByToken(token, clientIp);
    const activeConns = countLiveConnections(line.id);
    return res.json({
      auth: 1,
      status: line.status,
      exp_date: line.exp_date ? String(Math.floor(new Date(line.exp_date).getTime() / 1000)) : null,
      server_time: Math.floor(Date.now() / 1000),
      device: publicDevice(check.row),
      active_cons: String(activeConns),
      max_connections: String(line.max_connections),
      device_lock: Number(line.device_lock) === 1
    });
  }

  // DRM retirado (v2.6.15): se contesta con un error explícito para que la app
  // deje de pedir licencias en vez de recibir una lista vacía.
  if (action === 'get_drm') {
    return res.status(410).json({
      auth: 0,
      error: 'drm_retired',
      message: 'El DRM se ha retirado: el video no va cifrado. Quita esta llamada de la app.'
    });
  }

  if (action === 'unlink_device') {
    const deviceId = normalizeDeviceId(params.device_id);
    const token = String(params.device_token || req.headers['x-device-token'] || '').trim();
    const check = token ? verifyDeviceToken(token, { lineId: line.id }) : null;
    if (!deviceId && !check) {
      return res.status(400).json({ auth: 0, error: 'device_id_required', message: 'Falta device_id o device_token' });
    }
    const target = deviceId || check.row.device_id;
    const done = revokeDevice(line.id, target, 'app');
    return res.json({ auth: 1, unlinked: done, device_id: target });
  }

  if (action === 'get_live_categories') {
    const usedCatIds = new Set([...streams.map((s) => s.category_id), ...channels247.map((c) => c.category_id)]);
    return res.json(
      categories
        .filter((c) => (c.type === 'live' || c.type === 'channel247') && (usedCatIds.size === 0 || usedCatIds.has(c.id)))
        .map((c) => ({
          category_id: String(c.id),
          category_name: c.name,
          parent_id: 0
        }))
    );
  }

  if (action === 'get_live_streams') {
    const catFilter = params.category_id ? String(params.category_id) : null;
    const out = [];
    let num = 1;
    for (const s of streams) {
      if (catFilter && String(s.category_id) !== catFilter) continue;
      out.push({
        num: num++,
        name: s.name,
        stream_type: 'live',
        stream_id: s.id,
        stream_icon: resolvePublicPosterUrl(s.logo_url, baseUrl),
        epg_channel_id: s.epg_channel_id || `stream-${s.id}`,
        added: String(Math.floor(Date.now() / 1000)),
        category_id: String(s.category_id || 1),
        custom_sid: '',
        tv_archive: s.tv_archive_days > 0 ? 1 : 0,
        direct_source: '',
        tv_archive_duration: s.tv_archive_days
      });
    }
    for (const ch of channels247) {
      if (catFilter && String(ch.category_id) !== catFilter) continue;
      out.push({
        num: num++,
        name: `[24/7] ${ch.name}`,
        stream_type: 'live',
        stream_id: 10000 + ch.id,
        stream_icon: ch.logo_url || '',
        epg_channel_id: ch.epg_channel_id || `ch247-${ch.id}`,
        added: String(Math.floor(Date.now() / 1000)),
        category_id: String(ch.category_id || 4),
        custom_sid: '',
        tv_archive: 0,
        direct_source: '',
        tv_archive_duration: 0
      });
    }
    return res.json(out);
  }

  if (action === 'get_vod_categories') {
    const usedVodCats = new Set(vodItems.map((v) => v.category_id));
    return res.json(
      categories
        .filter((c) => c.type === 'vod' && (usedVodCats.size === 0 || usedVodCats.has(c.id)))
        .map((c) => ({
          category_id: String(c.id),
          category_name: c.name,
          parent_id: 0
        }))
    );
  }

  if (action === 'get_vod_streams') {
    const catFilter = params.category_id ? String(params.category_id) : null;
    return res.json(
      vodItems
        .filter((v) => !catFilter || String(v.category_id) === catFilter)
        .map((v, idx) => {
          const poster = resolvePublicPosterUrl(v.poster_url, baseUrl);
          return {
            num: idx + 1,
            name: v.title,
            stream_type: 'movie',
            stream_id: v.id,
            stream_icon: poster,
            cover: poster,
            rating: String(v.rating || 8.0),
            rating_5based: Number(((v.rating || 8) / 2).toFixed(1)),
            added: String(Math.floor(Date.now() / 1000)),
            category_id: String(v.category_id || 6),
            container_extension: v.container_ext || 'mp4',
            custom_sid: '',
            direct_source: ''
          };
        })
    );
  }

  if (action === 'get_vod_info') {
    const vodId = Number(params.vod_id);
    const v = vodItems.find((x) => x.id === vodId);
    if (!v) return res.json({ info: {}, movie_data: {} });
    const poster = resolvePublicPosterUrl(v.poster_url, baseUrl);
    const backdropRaw = normalizeXuiOrTmdbImageUrl(v.backdrop_url || '', 'backdrop');
    const backdrop = backdropRaw.startsWith('/') ? `${baseUrl}${backdropRaw}` : backdropRaw;
    const durSecs = Number(v.duration_sec) || 5400;
    const hh = String(Math.floor(durSecs / 3600)).padStart(2, '0');
    const mm = String(Math.floor((durSecs % 3600) / 60)).padStart(2, '0');
    const ss = String(durSecs % 60).padStart(2, '0');
    return res.json({
      info: {
        tmdb_id: v.tmdb_id || '',
        name: v.title,
        o_name: v.title,
        cover_big: poster,
        movie_image: poster,
        releasedate: String(v.release_year || 2024),
        plot: v.plot || '',
        description: v.plot || '',
        genre: v.genre || 'General',
        rating: String(v.rating || 8.0),
        duration_secs: durSecs,
        duration: `${hh}:${mm}:${ss}`,
        backdrop_path: backdrop ? [backdrop] : poster ? [poster] : []
      },
      movie_data: {
        stream_id: v.id,
        name: v.title,
        added: String(Math.floor(Date.now() / 1000)),
        category_id: String(v.category_id || 6),
        container_extension: v.container_ext || 'mp4'
      }
    });
  }

  if (action === 'get_series_categories') {
    const usedSeriesCats = new Set(seriesItems.map((sr) => sr.category_id));
    const sCats = categories.filter((c) => c.type === 'series' && (usedSeriesCats.size === 0 || usedSeriesCats.has(c.id)));
    const list = sCats.length > 0 ? sCats : categories.filter((c) => c.type === 'vod');
    return res.json(
      list.map((c) => ({
        category_id: String(c.id),
        category_name: c.name,
        parent_id: 0
      }))
    );
  }

  if (action === 'get_series') {
    const catFilter = params.category_id ? String(params.category_id) : null;
    return res.json(
      seriesItems
        .filter((sr) => !catFilter || String(sr.category_id) === catFilter)
        .map((sr, idx) => {
          const poster = resolvePublicPosterUrl(sr.poster_url, baseUrl);
          const backdropRaw = normalizeXuiOrTmdbImageUrl(sr.backdrop_url || '', 'backdrop');
          const backdrop = backdropRaw.startsWith('/') ? `${baseUrl}${backdropRaw}` : backdropRaw;
          return {
            num: idx + 1,
            name: sr.title,
            series_id: sr.id,
            cover: poster,
            plot: sr.plot || '',
            cast: '',
            director: '',
            genre: sr.genre || 'Drama',
            releaseDate: `${sr.release_year || 2024}-01-01`,
            last_modified: String(Math.floor(Date.now() / 1000)),
            rating: String(sr.rating || 8.5),
            rating_5based: Number(((sr.rating || 8.5) / 2).toFixed(1)),
            backdrop_path: backdrop ? [backdrop] : [],
            youtube_trailer: '',
            episode_run_time: '45',
            category_id: String(sr.category_id || 8)
          };
        })
    );
  }

  if (action === 'get_series_info') {
    const seriesId = Number(params.series_id);
    const sr = seriesItems.find((x) => x.id === seriesId);
    if (!sr) return res.json({ seasons: [], info: {}, episodes: {} });
    const poster = resolvePublicPosterUrl(sr.poster_url, baseUrl);
    const backdropRaw = normalizeXuiOrTmdbImageUrl(sr.backdrop_url || '', 'backdrop');
    const backdrop = backdropRaw.startsWith('/') ? `${baseUrl}${backdropRaw}` : backdropRaw;

    const episodesBySeason = {};
    const seasonSet = new Set();
    for (const ep of sr.episodes || []) {
      const sKey = String(ep.season_num || 1);
      seasonSet.add(Number(ep.season_num || 1));
      if (!episodesBySeason[sKey]) episodesBySeason[sKey] = [];
      episodesBySeason[sKey].push({
        id: String(ep.id),
        episode_num: ep.episode_num,
        title: ep.title,
        container_extension: ep.container_ext || 'mp4',
        info: {
          duration_secs: ep.duration_sec || 2400,
          duration: `${Math.round((ep.duration_sec || 2400) / 60)} min`,
          plot: ep.plot || sr.plot || '',
          movie_image: poster
        },
        custom_sid: '',
        added: String(Math.floor(Date.now() / 1000)),
        season: Number(ep.season_num || 1),
        direct_source: ''
      });
    }

    const seasons = Array.from(seasonSet)
      .sort((a, b) => a - b)
      .map((sNum) => ({
        air_date: `${sr.release_year || 2024}-01-01`,
        episode_count: (episodesBySeason[String(sNum)] || []).length,
        id: sNum,
        name: `Temporada ${sNum}`,
        overview: sr.plot || '',
        season_number: sNum,
        cover: poster
      }));

    return res.json({
      seasons,
      info: {
        tmdb_id: sr.tmdb_id || '',
        name: sr.title,
        cover: poster,
        plot: sr.plot || '',
        genre: sr.genre || '',
        releaseDate: `${sr.release_year || 2024}-01-01`,
        rating: String(sr.rating || 8.5),
        backdrop_path: backdrop ? [backdrop] : [],
        category_id: String(sr.category_id || 8)
      },
      episodes: episodesBySeason
    });
  }

  if (action === 'get_short_epg' || action === 'get_simple_data_table') {
    const streamId = Number(params.stream_id);
    if (streamId > 10000) {
      const ch = db.prepare('SELECT * FROM channels_247 WHERE id = ?').get(streamId - 10000);
      if (!ch) return res.json({ epg_listings: [] });
      const state = computeChannel247LiveState(ch);
      return res.json({
        epg_listings: state.schedule.slice(0, 6).map((slot, idx) => ({
          id: String(idx + 1),
          title: Buffer.from(slot.title).toString('base64'),
          lang: 'es',
          start: slot.start_iso,
          end: slot.end_iso,
          description: Buffer.from(`Señal continua 24/7 en ${ch.name}`).toString('base64'),
          start_timestamp: String(slot.start_epoch),
          stop_timestamp: String(slot.end_epoch)
        }))
      });
    }
    const s = db.prepare('SELECT * FROM streams WHERE id = ?').get(streamId);
    if (!s) return res.json({ epg_listings: [] });
    const progs = db.prepare('SELECT * FROM epg_programs WHERE channel_epg_id = ? LIMIT 6').all(s.epg_channel_id);
    return res.json({
      epg_listings: progs.map((p) => ({
        id: String(p.id),
        title: Buffer.from(p.title).toString('base64'),
        lang: p.lang || 'es',
        start: p.start_time,
        end: p.end_time,
        description: Buffer.from(p.description || '').toString('base64')
      }))
    });
  }

  return res.json([]);
};

iptvRouter.get('/player_api.php', handlePlayerApi);
iptvRouter.post('/player_api.php', handlePlayerApi);
iptvRouter.get('/panel_api.php', handlePlayerApi);
iptvRouter.post('/panel_api.php', handlePlayerApi);

// Serve local FFmpeg-transcoded HLS segments securely
// Contadores ligeros de fallos de segmento por canal (sirven para detectar tirones reales)
const segMissCounters = new Map();
const SEG_MISS_WINDOW_MS = 5 * 60 * 1000;

export function noteSegmentMiss(workerKey) {
  const now = Date.now();
  const cur = segMissCounters.get(workerKey) || { count: 0, firstAt: now, lastAt: now };
  if (now - cur.firstAt > SEG_MISS_WINDOW_MS) {
    cur.count = 0;
    cur.firstAt = now;
  }
  cur.count += 1;
  cur.lastAt = now;
  segMissCounters.set(workerKey, cur);
}

export function getSegmentMissStats() {
  const now = Date.now();
  const out = {};
  let total = 0;
  for (const [key, cur] of segMissCounters) {
    if (now - cur.firstAt > SEG_MISS_WINDOW_MS) {
      segMissCounters.delete(key);
      continue;
    }
    out[key] = cur.count;
    total += cur.count;
  }
  return { total, byWorker: out };
}

// ============================================================================
// PREBUFFER DE ENTREGA (equivalente al X-XUI-Prebuffer de XUI.one)
// ----------------------------------------------------------------------------
// XUI.one, antes de entregar el TS en vivo, manda los segmentos ya escritos para
// que el decodificador arranque con imagen y PAT/PMT. Aquí se replica el
// comportamiento sin duplicar datos: se espera a que la ventana HLS tenga N
// segmentos (0 = apagado, comportamiento validado) y se refleja en el burst
// inicial del tailer MPEG-TS (streamEngine: burstSegments).
// ============================================================================
const PREBUFFER_WINDOW_MS = 5 * 60 * 1000;
let prebufferStats = { windowStart: Date.now(), waits: 0, satisfied: 0, timedOut: 0, totalWaitMs: 0 };

function countManifestSegments(text = '') {
  let n = 0;
  for (const line of String(text).split(/\r?\n/)) {
    const t = line.trim();
    if (t && !t.startsWith('#')) n += 1;
  }
  return n;
}

/** Segmentos de prebuffer pedidos por el reproductor (cabecera XUI o ?prebuffer=). */
export function resolvePrebufferRequest(req) {
  const engine = getFfmpegEngineConfig();
  const configured = Math.max(0, Number(engine?.prebufferSegments) || 0);
  const waitMs = Math.max(0, Number(engine?.prebufferWaitMs) || 0);
  const raw = req?.get?.('x-xui-prebuffer') ?? req?.query?.prebuffer;
  if (raw === undefined || raw === null || raw === '') {
    return { segments: configured, waitMs, source: 'config' };
  }
  const txt = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(txt)) {
    return { segments: configured || 3, waitMs, source: 'xui-header' };
  }
  const n = Number(txt);
  if (Number.isFinite(n)) {
    return { segments: Math.min(6, Math.max(0, Math.round(n))), waitMs, source: 'request' };
  }
  return { segments: configured, waitMs, source: 'config' };
}

function notePrebufferWait(waitedMs, satisfied) {
  const now = Date.now();
  if (now - prebufferStats.windowStart > PREBUFFER_WINDOW_MS) {
    prebufferStats = { windowStart: now, waits: 0, satisfied: 0, timedOut: 0, totalWaitMs: 0 };
  }
  prebufferStats.waits += 1;
  prebufferStats.totalWaitMs += waitedMs;
  if (satisfied) prebufferStats.satisfied += 1;
  else prebufferStats.timedOut += 1;
}

export function getPrebufferStats() {
  const now = Date.now();
  if (now - prebufferStats.windowStart > PREBUFFER_WINDOW_MS) {
    prebufferStats = { windowStart: now, waits: 0, satisfied: 0, timedOut: 0, totalWaitMs: 0 };
  }
  const avgMs = prebufferStats.waits > 0 ? Math.round(prebufferStats.totalWaitMs / prebufferStats.waits) : 0;
  return {
    windowSeconds: Math.round(PREBUFFER_WINDOW_MS / 1000),
    ...prebufferStats,
    avgMs
  };
}

/** Lee el manifiesto y, si hace falta, espera a que tenga `segments` segmentos. */
async function readManifestWithPrebuffer(manifestPath, { segments, waitMs }) {
  const read = () => {
    try {
      return fs.readFileSync(manifestPath, 'utf8');
    } catch {
      return null;
    }
  };
  let text = read();
  if (!text || segments <= 0) return { text, waitedMs: 0, satisfied: true, applied: false };
  if (countManifestSegments(text) >= segments) return { text, waitedMs: 0, satisfied: true, applied: true };

  const startedAt = Date.now();
  const deadline = startedAt + waitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 150));
    const next = read();
    if (!next) continue;
    text = next;
    if (countManifestSegments(next) >= segments) {
      const waitedMs = Date.now() - startedAt;
      notePrebufferWait(waitedMs, true);
      return { text: next, waitedMs, satisfied: true, applied: true };
    }
  }
  const waitedMs = Date.now() - startedAt;
  notePrebufferWait(waitedMs, false);
  return { text: read() || text, waitedMs, satisfied: false, applied: true };
}

/**
 * Sirve un manifiesto HLS local reescribiendo sus segmentos a /hls_out/… y
 * aplicando el prebuffer estilo XUI.one. Devuelve true si ya respondió.
 */
async function serveLocalHlsManifest(req, res, manifestPath, { username, password, workerKey }) {
  const pre = resolvePrebufferRequest(req);
  const { text, waitedMs, satisfied } = await readManifestWithPrebuffer(manifestPath, pre);
  if (!text) {
    res.status(404).send('Manifiesto HLS no disponible');
    return true;
  }
  const baseSegUrl = `/hls_out/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${workerKey}/`;
  const rewritten = text.replace(/^(?!#)([^\r\n]+)$/gm, (m) => `${baseSegUrl}${path.basename(m.trim())}`);
  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.setHeader('Cache-Control', 'no-store');
  if (pre.segments > 0) {
    res.setHeader('X-TVLister-Prebuffer', String(pre.segments));
    res.setHeader('X-TVLister-Prebuffer-Wait', String(waitedMs));
    res.setHeader('X-TVLister-Prebuffer-State', satisfied ? 'ready' : 'timeout');
  }
  res.send(rewritten);
  return true;
}

iptvRouter.get('/hls_out/:username/:password/:workerKey/:fileName', (req, res) => {
  const { username, password, workerKey, fileName } = req.params;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).send(auth.error);

  const safeKey = path.basename(workerKey);
  const safeFile = path.basename(fileName);
  // El RAMDisk puede desbordarse con 145 canales HD; resolveHlsDirForKey deriva ese canal a disco
  let fullPath = path.join(resolveHlsDirForKey(safeKey), safeFile);
  if (!fs.existsSync(fullPath)) {
    const diskPath = path.join(DISK_HLS_ROOT, safeKey, safeFile);
    if (fs.existsSync(diskPath)) {
      fullPath = diskPath;
    } else {
      // Manifiesto/segmento todavía no escrito por FFmpeg: pedir reintento corto al reproductor
      noteSegmentMiss(safeKey);
      res.setHeader('Retry-After', '1');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).send('Segment not ready');
    }
  }

  // Refresh live subscriber connection telemetry (IP, User-Agent, ISP) on local HLS segment fetches
  if (safeKey.startsWith('stream_')) {
    const sid = Number(safeKey.replace('stream_', ''));
    const st = sid ? db.prepare('SELECT id, name FROM streams WHERE id = ?').get(sid) : null;
    if (st) {
      const connection = recordConnection(req, auth.line, 'live', st.id, st.name, 'HLS');
      if (!connection.allowed) return res.status(403).send(connection.error);
    }
  } else if (safeKey.startsWith('ch247_')) {
    const cid = Number(safeKey.replace('ch247_', ''));
    const ch = cid ? db.prepare('SELECT id, name FROM channels_247 WHERE id = ?').get(cid) : null;
    if (ch) {
      const connection = recordConnection(req, auth.line, 'channel247', ch.id, ch.name, 'HLS');
      if (!connection.allowed) return res.status(403).send(connection.error);
    }
  }

  if (safeFile.endsWith('.m3u8')) {
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-store');
  } else if (safeFile.endsWith('.ts')) {
    res.setHeader('Content-Type', 'video/mp2t');
    // OJO: "immutable, max-age=10" en vivo hacía que, al reiniciarse un canal,
    // FFmpeg volviera a escribir index0.ts... y el reproductor reutilizara el
    // segmento VIEJO en caché (salto/repetición = tirón). Ahora se revalida
    // siempre con ETag: nunca se sirve contenido viejo y se evita re-descargar.
    res.setHeader('Cache-Control', 'no-cache');
    try {
      const st = fs.statSync(fullPath);
      res.setHeader('Content-Length', String(st.size));
      const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
      res.setHeader('ETag', etag);
      if (String(req.headers['if-none-match'] || '') === etag) {
        res.removeHeader('Content-Length');
        return res.status(304).end();
      }
    } catch {
      // tamaño no disponible (segmento rotando)
    }
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }

  if (safeFile.endsWith('.m3u8')) return res.send(fs.readFileSync(fullPath, 'utf8'));
  const stream = fs.createReadStream(fullPath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(404).send('Segment not ready');
    else if (!res.writableEnded) res.end();
  });
  stream.pipe(res);
});

// Stream Shield HLS Upstream Proxy (hides upstream provider URLs/credentials & solves upstream IP-Lock)
iptvRouter.get('/hls_proxy/:username/:password/:streamId', async (req, res) => {
  const { username, password, streamId } = req.params;
  const { u, sig } = req.query;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).send(auth.error);

  const sid = Number(streamId);
  if (!isItemAllowedForLine(auth.line, 'live', sid)) {
    return res.status(403).send('Canal fuera de tu bouquet');
  }

  const targetUrl = verifyUpstreamUrl(String(u || ''), String(sig || ''), sid);
  if (!targetUrl) {
    return res.status(400).send('Firma de segmento HLS inválida');
  }

  const stream = db.prepare('SELECT id, name, user_agent FROM streams WHERE id = ?').get(sid);
  const ua = stream?.user_agent || 'TVLister/2.3';

  // Refresh viewer heartbeat while fetching HLS sub-playlists/segments
  if (stream) {
    const connection = recordConnection(req, auth.line, 'live', stream.id, stream.name, 'HLS');
    if (!connection.allowed) return res.status(403).send(connection.error);
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12000);
  req.on('close', () => ac.abort());

  try {
    const upRes = await fetch(targetUrl, {
      headers: { 'User-Agent': ua },
      redirect: 'follow',
      signal: ac.signal
    });
    clearTimeout(timer);
    if (!upRes.ok || !upRes.body) {
      return res.status(upRes.status || 502).send('Upstream HLS no disponible');
    }

    const cType = (upRes.headers.get('content-type') || '').toLowerCase();
    const isSubManifest =
      cType.includes('mpegurl') ||
      targetUrl.split('?')[0].toLowerCase().endsWith('.m3u8');

    if (isSubManifest) {
      const text = await upRes.text();
      if (text.includes('#EXTM3U')) {
        const proxyPrefix = `${getStreamBaseUrl(req)}/hls_proxy/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${sid}`;
        const rewritten = rewriteHlsManifestForProxy(text, upRes.url || targetUrl, proxyPrefix, sid);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(rewritten);
      }
    }

    res.setHeader('Content-Type', upRes.headers.get('content-type') || 'video/mp2t');
    res.setHeader('Cache-Control', 'no-store');
    return Readable.fromWeb(upRes.body).pipe(res);
  } catch {
    clearTimeout(timer);
    if (!res.headersSent) res.status(502).send('Error conectando con proveedor HLS');
  }
});

/**
 * Entrega de un canal ya autenticado. Se separa del router para que la WebTV
 * pueda reproducir con una URL FIRMADA (token) sin que el navegador vea nunca
 * las credenciales de la línea ni la URL del proveedor.
 */
async function admitLiveConnection(req, res, line, targetType, targetId, targetName, protocol, serverId = 1) {
  const attempt = () => recordConnection(req, line, targetType, targetId, targetName, protocol, serverId);
  if (protocol !== 'MPEG-TS') return attempt();
  const result = await waitForPlaybackSlot(attempt, {
    cancelled: () => res.destroyed || req.aborted
  });
  // Reserve and release even during upstream startup/errors, not only after its first byte.
  if (result.allowed) {
    attachLiveConnectionSocket(result.connId, req, res);
    guardTsResponse(req, res);
  }
  return result;
}

async function serveLiveForLine(req, res, { line, username, password, streamSpec }) {
  const auth = { line };

  const rawId = streamSpec.replace(/\.(m3u8|ts)$/i, '');
  if (liveTsOnly() && /\.m3u8$/i.test(streamSpec)) {
    return res.status(403).send('LIVE_TS_ONLY: selecciona MPEG-TS en el reproductor');
  }
  const protocol = liveTsOnly() || streamSpec.toLowerCase().endsWith('.ts') ? 'MPEG-TS' : 'HLS';
  const numericId = Number(rawId);

  // Enforce Bouquet Entitlement
  if (numericId > 10000 || rawId.startsWith('ch247_')) {
    const chId = rawId.startsWith('ch247_') ? Number(rawId.replace('ch247_', '')) : numericId - 10000;
    if (!isItemAllowedForLine(auth.line, 'channel247', chId)) {
      return res.status(403).send('Canal 24/7 no incluido en el paquete contratado');
    }
  } else if (!isItemAllowedForLine(auth.line, 'live', numericId)) {
    return res.status(403).send('Canal no incluido en el paquete contratado');
  }

  // Edge Load Balancer Smart Routing (afinidad del canal + reparto por carga)
  const edgeTarget = selectEdgeRedirect(req, {
    streamId: numericId > 10000 || rawId.startsWith('ch247_') ? 0 : numericId
  });
  if (edgeTarget) {
    if (numericId > 10000 || rawId.startsWith('ch247_')) {
      const chId = rawId.startsWith('ch247_') ? Number(rawId.replace('ch247_', '')) : numericId - 10000;
      const ch = db.prepare('SELECT id, name FROM channels_247 WHERE id = ?').get(chId);
      if (ch) {
        const c = await admitLiveConnection(req, res, auth.line, 'channel247', ch.id, ch.name, protocol, edgeTarget.serverId);
        if (!c.allowed) return res.status(429).send(c.error);
      }
    } else {
      const st = db.prepare('SELECT id, name FROM streams WHERE id = ?').get(numericId);
      if (st) {
        const c = await admitLiveConnection(req, res, auth.line, 'live', st.id, st.name, protocol, edgeTarget.serverId);
        if (!c.allowed) return res.status(429).send(c.error);
      }
    }
    return res.redirect(302, edgeTarget.url);
  }

  // 24/7 Channel Delivery
  if (numericId > 10000 || rawId.startsWith('ch247_')) {
    const chId = rawId.startsWith('ch247_') ? Number(rawId.replace('ch247_', '')) : numericId - 10000;
    const ch = db.prepare('SELECT * FROM channels_247 WHERE id = ?').get(chId);
    if (!ch || ch.status !== 'running') {
      return res.status(404).send('Canal 24/7 fuera del aire');
    }
    const conn = await admitLiveConnection(req, res, auth.line, 'channel247', ch.id, ch.name, protocol);
    if (!conn.allowed) return res.status(429).send(conn.error);

    const workerKey = `ch247_${ch.id}`;
    const localManifest = getLocalHlsManifestPath(workerKey);
    if (localManifest) {
      if (protocol === 'MPEG-TS') {
        attachLiveConnectionSocket(conn.connId, req, res);
        return pipeSlateContinuousMpegTs(req, res, workerKey);
      }
      return serveLocalHlsManifest(req, res, localManifest, { username, password, workerKey });
    }

    // ── Canal con señal en vivo (YouTube / HLS) ───────────────────────────
    if (isLiveChannel(ch)) {
      // Con motor FFmpeg el cliente debe consumir la copia del panel (HLS
      // servido arriba). Aquí sólo llega si el motor aún no tiene segmentos.
      if (String(ch.engine_mode || 'virtual') !== 'virtual') {
        return res
          .status(503)
          .send('El canal en vivo está arrancando: el motor todavía no tiene segmentos. Reintenta en unos segundos.');
      }
      let liveUrl = liveUrlForPlayback(ch);
      let liveState = null;
      if (!liveUrl) {
        try {
          liveState = await ensureLiveState(ch);
          liveUrl = liveState?.ok && liveState?.url ? liveState.url : '';
        } catch {
          liveUrl = '';
        }
      }
      // Una lista de vídeos no se puede entregar con un 302 (el cliente tendría
      // que ir encadenando URLs): sólo el motor FFmpeg la une en un HLS.
      const modeNow = liveState?.mode || liveModeFor(db.prepare('SELECT * FROM channels_247 WHERE id = ?').get(ch.id) || ch);
      if (modeNow === 'playlist') {
        return res
          .status(503)
          .send(
            'Este canal emite una LISTA de YouTube: actívalo con motor FFmpeg y el panel la une en un solo HLS. ' +
              'Sin motor sólo se pueden entregar directos o vídeos sueltos.'
          );
      }
      if (!liveUrl) {
        return res.status(503).send(`Señal en vivo no disponible: ${liveState?.error || 'sin señal ahora'}`);
      }
      if (protocol === 'MPEG-TS') {
        return res
          .status(503)
          .send('Canal de señal en vivo: usa la entrega HLS (.m3u8) o activa el motor FFmpeg del canal.');
      }
      return res.redirect(302, liveUrl);
    }

    const state = computeChannel247LiveState(ch);
    if (!state.currentItem?.url) {
      return res.status(404).send('Playlist 24/7 vacía');
    }
    if (state.currentItem.url.startsWith('/') && fs.existsSync(state.currentItem.url)) {
      return serveLocalMediaFileWithRange(req, res, state.currentItem.url, conn.connId);
    }
    return res.redirect(302, state.currentItem.url);
  }

  // Standard Live Stream Delivery
  const stream = db.prepare('SELECT * FROM streams WHERE id = ?').get(numericId);
  if (!stream) return res.status(404).send('Canal no encontrado');
  if (stream.status === 'stopped') {
    const connStopped = await admitLiveConnection(req, res, auth.line, 'live', stream.id, `${stream.name} [Bucle Offline]`, protocol);
    if (connStopped.allowed) {
      const servedSlate = await serveSubscriberOfflineSlate(
        req,
        res,
        stream,
        username,
        password,
        protocol,
        connStopped.connId
      );
      if (servedSlate) return;
    }
    return res.status(503).send('Canal detenido por el administrador');
  }

  if (stream.status === 'ondemand_idle') {
    db.prepare("UPDATE streams SET status = 'running', uptime_started_at = datetime('now') WHERE id = ?").run(stream.id);
    stream.status = 'running';
  }

  const hasActiveWorker = wakeOnDemandTranscodeIfNeeded(stream);

  const conn = await admitLiveConnection(req, res, auth.line, 'live', stream.id, stream.name, protocol);
  if (!conn.allowed) return res.status(429).send(conn.error);

  // 1) Local FFmpeg-transcoded / Copy-Remux / Audio-Leveled 24/7 Worker (Continuous RAM MPEG-TS for Flussonic tshttp:// & .ts apps + RAMDisk HLS)
  const workerKey = `stream_${stream.id}`;
  if (protocol === 'MPEG-TS' && hasWorkerMpegTsFeed(workerKey)) {
    if (req.socket) req.socket.setTimeout(0);
    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('X-TVLister-Engine', 'ProLiant-Continuous-MPEGTS-247');
    const unsub = subscribeWorkerMpegTsAuto(workerKey, createTsResponseWriter(res));
    if (unsub) {
      attachLiveConnectionSocket(conn.connId, req, res, unsub);
      res.once('close', unsub);
      return;
    }
  }

  const coldWaitMs = stream.headend_node_id ? 10500 : 4200;
  const localManifest = hasActiveWorker
    ? await waitForFreshWorkerManifest(workerKey, coldWaitMs)
    : getFreshLocalHlsManifestPath(workerKey, 18);
  if (localManifest) {
    if (protocol === 'MPEG-TS') {
      // Canal en modo HLS nativo (RAMDisk): se entrega MPEG-TS continuo y ORDENADO desde los segmentos.
      // (Antes se reenviaba el último segmento cada 1 s -> segmentos repetidos/saltados = "pegones" en HD)
      if (req.socket) req.socket.setTimeout(0);
      res.setHeader('Content-Type', 'video/mp2t');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-TVLister-Engine', 'RAMDisk-HLS-to-Continuous-MPEGTS');
      const tsUnsub = subscribeWorkerMpegTsAuto(workerKey, createTsResponseWriter(res));
      if (tsUnsub) {
        attachLiveConnectionSocket(conn.connId, req, res, tsUnsub);
        res.once('close', tsUnsub);
        return;
      }
      attachLiveConnectionSocket(conn.connId, req, res);
      return pipeSlateContinuousMpegTs(req, res, workerKey);
    }
    return serveLocalHlsManifest(req, res, localManifest, { username, password, workerKey });
  }

  // 2) Local file path on server disk (e.g. XUI.one local media)
  if (stream.source_url.startsWith('/') && fs.existsSync(stream.source_url)) {
    return serveLocalMediaFileWithRange(req, res, stream.source_url, conn.connId);
  }

  // 3) Stream Shield Reverse Proxy (Flussonic M4F/CMAF, Local RTMP/SRT/RTSP Loopback, HLS .m3u8 rewriting, MNF->TS remux, and MPEG-TS Failover)
  const proxySetting = db.prepare("SELECT value FROM settings WHERE key = 'proxy_direct_ts'").get();
  const candidates = expandStreamUpstreamUrls(stream);
  const isLoopbackUpstream = /^https?:\/\/(127\.|localhost|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
    String(stream.source_url || '').trim()
  );

  if (
    protocol === 'MPEG-TS' ||
    isLoopbackUpstream ||
    proxySetting?.value === 'true' ||
    stream.source_url.startsWith('m4f') ||
    stream.source_url.startsWith('mnf')
  ) {
    if (req.socket) req.socket.setTimeout(0);

    for (const upstreamUrl of candidates) {
      const cleanPath = upstreamUrl.split('?')[0].toLowerCase();
      const isLikelyHls = cleanPath.endsWith('.m3u8');
      const isLikelyMnf = cleanPath.endsWith('.mnf') || /^mnfs?:\/\//i.test(stream.source_url);

      if (isLikelyHls && protocol === 'MPEG-TS') {
        if (!isFfmpegAvailable()) return res.status(503).send('FFmpeg necesario para convertir HLS a TS continuo');
        return pipeContinuousTs(req, res, {
          bin: getFfmpegBin(), url: upstreamUrl, userAgent: stream.user_agent || 'TVLister'
        });
      }
      if (isLikelyHls) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 8000);
        try {
          const upRes = await fetch(upstreamUrl, {
            headers: { 'User-Agent': stream.user_agent || 'TVLister/2.3' },
            redirect: 'follow',
            signal: ac.signal
          });
          clearTimeout(timer);
          if (upRes.ok) {
            const manifestText = await upRes.text();
            if (manifestText.includes('#EXTM3U')) {
              const proxyPrefix = `${getStreamBaseUrl(req)}/hls_proxy/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${stream.id}`;
              const rewritten = rewriteHlsManifestForProxy(
                manifestText,
                upRes.url || upstreamUrl,
                proxyPrefix,
                stream.id
              );
              res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
              res.setHeader('Cache-Control', 'no-store');
              return res.send(rewritten);
            }
          }
        } catch {
          clearTimeout(timer);
          // failover to next candidate / backup_url
        }
      } else {
        const ac = new AbortController();
        try {
          const upRes = await fetch(upstreamUrl, {
            headers: { 'User-Agent': stream.user_agent || 'TVLister/2.3' },
            redirect: 'follow',
            signal: ac.signal
          });
          if (upRes.ok && upRes.body) {
            const upstreamType = (upRes.headers.get('content-type') || '').toLowerCase();
            if (protocol === 'MPEG-TS' && (upstreamType.includes('mpegurl') || upstreamType.includes('m3u8'))) {
              await upRes.body.cancel();
              if (!isFfmpegAvailable()) return res.status(503).send('FFmpeg necesario para convertir HLS a TS continuo');
              return pipeContinuousTs(req, res, { bin: getFfmpegBin(), url: upstreamUrl, userAgent: stream.user_agent || 'TVLister' });
            }
            attachLiveConnectionSocket(conn.connId, req, res, () => ac.abort());

            // If upstream is TVLister Media NanoFrame (MNF v1), remux on-the-fly to standard 188-byte MPEG-TS for legacy players!
            if (isLikelyMnf || upstreamType.includes('-mnf')) {
              res.setHeader('Content-Type', 'video/mp2t');
              res.setHeader('Cache-Control', 'no-store');
              res.setHeader('X-Upstream-Protocol', 'MNF/1.0');
              const remuxer = new MnfToTsRemuxer();
              remuxer.on('ts', (tsBuf) => {
                if (!res.writableEnded) res.write(tsBuf);
              });
              const reader = upRes.body.getReader();
              (async () => {
                try {
                  while (!res.writableEnded) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value) remuxer.push(Buffer.from(value));
                  }
                } catch {
                  // client closed or upstream ended
                } finally {
                  if (!res.writableEnded) res.end();
                }
              })();
              return;
            }

            res.setHeader('Content-Type', upRes.headers.get('content-type') || 'video/mp2t');
            res.setHeader('Cache-Control', 'no-store');
            return Readable.fromWeb(upRes.body).pipe(res);
          }
        } catch {
          // failover to next candidate / backup_url
        }
      }
    }

    // All upstream sources failed or have no live signal -> fall back to Offline Video/Image Loop Slate!
    const servedSlate = await serveSubscriberOfflineSlate(
      req,
      res,
      stream,
      username,
      password,
      protocol,
      conn.connId
    );
    if (servedSlate) return;

    if (isLoopbackUpstream) {
      return res
        .status(503)
        .send('Señal RTMP/SRT/RTSP sin transmisión activa en este momento (verifica que OBS/Encoder esté EN VIVO).');
    }
  }

  if (!candidates[0] && !stream.source_url) {
    const servedSlate = await serveSubscriberOfflineSlate(
      req,
      res,
      stream,
      username,
      password,
      protocol,
      conn.connId
    );
    if (servedSlate) return;
    return res.status(503).send('Canal sin fuente configurada.');
  }

  return res.redirect(302, candidates[0] || stream.source_url);
}

// Guardia de aparato: sólo se aplica a las líneas con `device_lock = 1`. En las
// demás (todas, por defecto) /live y la lista M3U siguen funcionando igual.
function deviceGuard(req, line) {
  if (Number(line.device_lock) !== 1) return { ok: true };
  const token = String(req.headers['x-device-token'] || req.query.device_token || '').trim();
  const bearer = String(req.headers.authorization || '');
  const raw = token || (bearer.toLowerCase().startsWith('device ') ? bearer.slice(7).trim() : '');
  if (!raw) {
    return { ok: false, code: 403, error: 'device_required', message: 'Esta línea requiere un aparato vinculado (X-Device-Token).' };
  }
  const res = verifyDeviceToken(raw, { lineId: line.id, touch: true });
  if (!res) return { ok: false, code: 403, error: 'device_invalid', message: 'Token de aparato inválido.' };
  if (res.revoked) return { ok: false, code: 403, error: 'device_revoked', message: 'Aparato desvinculado. Contacta con tu proveedor.' };
  return { ok: true, deviceId: res.deviceId };
}

// 4. Live Stream Delivery (/live/:username/:password/:streamSpec AND short Xtream /:username/:password/:numericId)
iptvRouter.get('/live/:username/:password/:streamSpec', async (req, res) => {
  const { username, password, streamSpec } = req.params;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).send(auth.error);
  const guard = deviceGuard(req, auth.line);
  if (!guard.ok) return res.status(guard.code).json({ error: guard.error, message: guard.message });
  return serveLiveForLine(req, res, { line: auth.line, username, password, streamSpec });
});

// Reproducción de la WebTV (y de cualquier enlace "player") con URL firmada y
// caducable: no expone credenciales ni el origen real del canal.
iptvRouter.get('/webtv_play/:token', async (req, res) => {
  const payload = verifyToken(String(req.params.token || ''));
  if (!payload || payload.scope !== 'webtv_play') return res.status(401).send('Enlace de reproducción no válido o caducado');

  const line = db.prepare('SELECT * FROM lines WHERE id = ?').get(Number(payload.id));
  if (!line) return res.status(401).send('Línea no encontrada');
  if (line.status !== 'active') return res.status(403).send('Línea suspendida');
  if (line.exp_date && new Date(line.exp_date).getTime() < Date.now()) return res.status(403).send('Suscripción expirada');

  const streamSpec = `${payload.streamId}.${payload.ext === 'ts' ? 'ts' : 'm3u8'}`;
  return serveLiveForLine(req, res, {
    line,
    username: line.username,
    password: line.password,
    streamSpec
  });
});

// 4b. Native Ultra-Light MNF v1 (TVLister Media NanoFrame) Delivery (/mnf/:username/:password/:streamSpec)
iptvRouter.get('/mnf/:username/:password/:streamSpec', (req, res) => {
  const { username, password, streamSpec } = req.params;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).send(auth.error);

  const numericId = Number(String(streamSpec).replace(/\.(mnf|ts|m3u8)$/i, ''));
  if (!isItemAllowedForLine(auth.line, 'live', numericId)) {
    return res.status(403).send('Canal no incluido en tu paquete');
  }

  const stream = db.prepare('SELECT * FROM streams WHERE id = ?').get(numericId);
  if (!stream) return res.status(404).send('Canal no encontrado');
  if (stream.status === 'stopped') return res.status(503).send('Canal detenido');

  const conn = recordConnection(req, auth.line, 'live', stream.id, stream.name, 'MNF');
  if (!conn.allowed) return res.status(429).send(conn.error);

  if (req.socket) {
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
  }

  res.writeHead(200, {
    'Content-Type': 'application/x-tvlister-mnf',
    'Cache-Control': 'no-store, no-transform',
    'Connection': 'keep-alive',
    'X-Protocol': 'MNF/1.0 (TVLister Media NanoFrame)',
  });

  const upstreamUrls = expandStreamUpstreamUrls(stream);
  const { session, release } = getOrCreateMnfSession({
    streamId: stream.id,
    upstreamUrls,
  });

  const sendChunk = (buf) => {
    if (!res.writableEnded) {
      res.write(buf);
    }
  };

  session.addSubscriber(sendChunk);

  attachLiveConnectionSocket(conn.connId, req, res, () => release(sendChunk));
  req.once('close', () => {
    release(sendChunk);
  });
});

iptvRouter.get(/^\/([^/]+)\/([^/]+)\/(\d+(?:\.(?:ts|m3u8))?)$/i, (req, res) => {
  req.params = {
    username: decodeURIComponent(req.params[0]),
    password: decodeURIComponent(req.params[1]),
    streamSpec: req.params[2]
  };
  return serveLiveStreamRequest(req, res);
});

// 5. Movie VOD Delivery (/movie/:username/:password/:vodSpec)
// VOD / series con enlace firmado para la WebTV (sin credenciales ni origen real)
/**
 * Retransmite el vídeo de Jellyfin por el propio panel.
 *
 * Jellyfin en otra máquina: el cliente no puede ir directo a él (y no debe ver
 * la API Key). El panel pide el archivo con `static=true` y reenvía el `Range`
 * tal cual, así el *seek* del reproductor funciona igual que con un archivo en
 * disco.
 */
async function serveJellyfinRelay(req, res, source, { upstreamName = '' } = {}) {
  const itemId = isJellyfinStreamSource(source) ? jellyfinItemIdFromSource(source) : legacyJellyfinItemId(source);
  if (!itemId) return res.status(404).send('Elemento de Jellyfin no válido');

  let upstreamUrl;
  try {
    upstreamUrl = jellyfinStreamUrl(itemId);
  } catch (err) {
    return res.status(502).send(`Jellyfin no está disponible: ${err.message}`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  // Sólo se corta la descarga si el cliente se va ANTES de terminar: `req`/`res`
  // emiten 'close' también al completarse, y abortar ahí cortaría las descargas
  // largas a medias.
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });

  const headers = {};
  if (req.headers.range) headers.Range = String(req.headers.range);
  if (req.headers['if-range']) headers['If-Range'] = String(req.headers['if-range']);

  let upstream;
  try {
    upstream = await fetch(upstreamUrl, { headers, method: req.method === 'HEAD' ? 'HEAD' : 'GET', signal: controller.signal });
  } catch (err) {
    clearTimeout(timer);
    return res
      .status(502)
      .send(
        err.name === 'AbortError'
          ? 'Jellyfin tardó demasiado en responder'
          : 'No se pudo conectar con el servidor de Jellyfin'
      );
  }
  clearTimeout(timer);
  if (req.socket) req.socket.setTimeout(0);

  // 416 lo manda Jellyfin cuando el rango pedido no cabe: se reenvía tal cual
  // para que el reproductor sepa el tamaño real.
  if (upstream.status === 416) {
    const cr = upstream.headers.get('content-range');
    res.writeHead(416, { 'Accept-Ranges': 'bytes', ...(cr ? { 'Content-Range': cr } : {}) });
    return res.end();
  }
  if (!upstream.ok && upstream.status !== 206) {
    const detail =
      upstream.status === 401 || upstream.status === 403
        ? 'API Key de Jellyfin rechazada'
        : `Jellyfin respondió HTTP ${upstream.status}`;
    return res.status(upstream.status === 404 ? 404 : 502).send(detail);
  }

  const ext = String(upstreamName || '').toLowerCase();
  let contentType = upstream.headers.get('content-type') || '';
  if (!contentType || contentType.includes('octet-stream')) {
    contentType =
      /\.(mkv)$/.test(ext)
        ? 'video/x-matroska'
        : /\.(mp4|m4v)$/.test(ext)
          ? 'video/mp4'
          : /\.(webm)$/.test(ext)
            ? 'video/webm'
            : /\.(avi)$/.test(ext)
              ? 'video/x-msvideo'
              : /\.(mov)$/.test(ext)
                ? 'video/quicktime'
                : /\.(ts|m2ts)$/.test(ext)
                  ? 'video/mp2t'
                  : 'video/mp4';
  }

  const outHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store'
  };
  for (const name of ['content-length', 'content-range']) {
    const value = upstream.headers.get(name);
    if (value) outHeaders[name === 'content-length' ? 'Content-Length' : 'Content-Range'] = value;
  }
  res.writeHead(upstream.status, outHeaders);
  if (req.method === 'HEAD' || !upstream.body) return res.end();

  const stream = Readable.fromWeb(upstream.body);
  stream.on('error', () => {
    try {
      res.destroy();
    } catch {
      /* el cliente ya cerró */
    }
  });
  res.on('close', () => {
    try {
      stream.destroy();
    } catch {
      /* nada que liberar */
    }
  });
  return stream.pipe(res);
}

async function serveVodForLine(req, res, line, vodId) {
  const vod = db.prepare('SELECT * FROM vod_items WHERE id = ?').get(Number(vodId));
  if (!vod) return res.status(404).send('VOD no encontrado');
  if (!isItemAllowedForLine(line, 'vod', vod.id)) return res.status(403).send('Película VOD no incluida en tu paquete');

  const edgeTarget = selectEdgeRedirect(req);
  const conn = recordConnection(req, line, 'vod', vod.id, vod.title, 'VOD', edgeTarget?.serverId || 1);
  if (!conn.allowed) return res.status(429).send(conn.error);
  if (edgeTarget) return res.redirect(302, edgeTarget.url);
  if (vod.source_url.startsWith('/')) return serveLocalMediaFileWithRange(req, res, vod.source_url, conn.connId);
  if (isJellyfinRelaySource(vod.source_url)) {
    return serveJellyfinRelay(req, res, vod.source_url, { upstreamName: `.${vod.container_ext || ''}` });
  }
  return res.redirect(302, vod.source_url);
}

async function serveEpisodeForLine(req, res, line, epId) {
  const ep = db
    .prepare(
      `SELECT e.*, s.title as series_title FROM series_episodes e
       LEFT JOIN series s ON s.id = e.series_id WHERE e.id = ?`
    )
    .get(Number(epId));
  if (!ep) return res.status(404).send('Episodio no encontrado');
  if (!isItemAllowedForLine(line, 'series', ep.series_id)) return res.status(403).send('Serie no incluida en tu paquete');

  const edgeTarget = selectEdgeRedirect(req);
  const label = `${ep.series_title || 'Serie'} S${ep.season_num}E${ep.episode_num}`;
  const conn = recordConnection(req, line, 'series', ep.id, label, 'Series', edgeTarget?.serverId || 1);
  if (!conn.allowed) return res.status(429).send(conn.error);
  if (edgeTarget) return res.redirect(302, edgeTarget.url);
  if (ep.source_url.startsWith('/')) return serveLocalMediaFileWithRange(req, res, ep.source_url, conn.connId);
  if (isJellyfinRelaySource(ep.source_url)) {
    return serveJellyfinRelay(req, res, ep.source_url, { upstreamName: `.${ep.container_ext || ''}` });
  }
  return res.redirect(302, ep.source_url);
}

async function handleWebTvPlayToken(req, res, kind) {
  const payload = verifyToken(String(req.params.token || ''));
  if (!payload || payload.scope !== 'webtv_play' || (payload.kind && payload.kind !== kind)) {
    return res.status(401).send('Enlace de reproducción no válido o caducado');
  }
  const line = db.prepare('SELECT * FROM lines WHERE id = ?').get(Number(payload.id));
  if (!line) return res.status(401).send('Línea no encontrada');
  if (line.status !== 'active') return res.status(403).send('Línea suspendida');
  if (line.exp_date && new Date(line.exp_date).getTime() < Date.now()) return res.status(403).send('Suscripción expirada');

  if (kind === 'vod') return serveVodForLine(req, res, line, payload.streamId);
  if (kind === 'series') return serveEpisodeForLine(req, res, line, payload.streamId);
  return res.status(400).send('Tipo de enlace no válido');
}

iptvRouter.get('/webtv_vod/:token', (req, res) => handleWebTvPlayToken(req, res, 'vod'));
iptvRouter.get('/webtv_series/:token', (req, res) => handleWebTvPlayToken(req, res, 'series'));

iptvRouter.all('/movie/:username/:password/:vodSpec', (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
  const { username, password, vodSpec } = req.params;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).send(auth.error);
  const guard = deviceGuard(req, auth.line);
  if (!guard.ok) return res.status(guard.code).json({ error: guard.error, message: guard.message });
  return serveVodForLine(req, res, auth.line, Number(String(vodSpec).split('.')[0]));
});

// 5b. Series Episode Delivery (/series/:username/:password/:episodeSpec)
iptvRouter.all('/series/:username/:password/:episodeSpec', (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
  const { username, password, episodeSpec } = req.params;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).send(auth.error);
  const guard = deviceGuard(req, auth.line);
  if (!guard.ok) return res.status(guard.code).json({ error: guard.error, message: guard.message });
  return serveEpisodeForLine(req, res, auth.line, Number(String(episodeSpec).split('.')[0]));
});

// 5c. TV Archive / Catchup & Timeshift Delivery
function parseTimeshiftStartEpoch(rawStart = '') {
  const s = String(rawStart).trim();
  if (/^\d{10}$/.test(s)) return Number(s);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[:\sT](\d{2})[-:](\d{2})/);
  if (m) {
    const [, yr, mo, dy, hr, mi] = m;
    return Math.floor(Date.UTC(Number(yr), Number(mo) - 1, Number(dy), Number(hr), Number(mi), 0) / 1000);
  }
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? Math.floor(Date.now() / 1000) - 1800 : Math.floor(parsed / 1000);
}

iptvRouter.get('/archive_seg/:username/:password/:streamId/:fileName', (req, res) => {
  const { username, password, streamId, fileName } = req.params;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).send(auth.error);

  const safeFile = path.basename(fileName);
  if (!/^seg_\d+\.ts$/.test(safeFile)) return res.status(400).send('Invalid segment');
  const fullPath = path.join(ARCHIVE_ROOT, `stream_${Number(streamId)}`, safeFile);
  if (!fs.existsSync(fullPath)) return res.status(404).send('Archive segment not found');

  res.setHeader('Content-Type', 'video/mp2t');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  fs.createReadStream(fullPath).pipe(res);
});

async function handleTimeshiftPlayback(req, res, { username, password, streamSpec, startRaw, durationMin }) {
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).send(auth.error);

  const streamId = Number(String(streamSpec).replace(/\.(m3u8|ts)$/i, ''));
  const stream = db.prepare('SELECT * FROM streams WHERE id = ?').get(streamId);
  if (!stream) return res.status(404).send('Canal no encontrado para Catchup');
  if (!isItemAllowedForLine(auth.line, 'live', stream.id)) {
    return res.status(403).send('Canal no incluido en tu paquete');
  }

  const conn = recordConnection(req, auth.line, 'catchup', stream.id, `[Catchup] ${stream.name}`, 'Timeshift');
  if (!conn.allowed) return res.status(429).send(conn.error);

  const startEpoch = parseTimeshiftStartEpoch(startRaw);
  const durationSec = Math.max(60, (Number(durationMin) || 60) * 60);
  const segments = getArchiveSegmentsInRange(stream.id, startEpoch, durationSec);

  if (segments.length === 0) {
    return res.redirect(302, stream.source_url);
  }

  const wantsRawTs = String(streamSpec).toLowerCase().endsWith('.ts');
  if (wantsRawTs) {
    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Cache-Control', 'no-store');
    for (const seg of segments) {
      if (res.writableEnded || res.destroyed) break;
      await new Promise((resolve) => {
        const rs = fs.createReadStream(seg.fullPath);
        rs.on('end', resolve);
        rs.on('error', resolve);
        rs.pipe(res, { end: false });
      });
    }
    return res.end();
  }

  const baseUrl = getStreamBaseUrl(req);
  const m3u8 = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-TARGETDURATION:12',
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD'
  ];
  for (const seg of segments) {
    m3u8.push('#EXTINF:10.0,');
    m3u8.push(
      `${baseUrl}/archive_seg/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${stream.id}/${seg.filename}`
    );
  }
  m3u8.push('#EXT-X-ENDLIST');
  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.send(m3u8.join('\n') + '\n');
}

iptvRouter.get('/timeshift/:username/:password/:duration/:start/:streamSpec', (req, res) => {
  const { username, password, duration, start, streamSpec } = req.params;
  return handleTimeshiftPlayback(req, res, {
    username,
    password,
    streamSpec,
    startRaw: start,
    durationMin: duration
  });
});

iptvRouter.get('/streaming/timeshift.php', (req, res) => {
  const { username, password, stream, start, duration } = req.query;
  return handleTimeshiftPlayback(req, res, {
    username,
    password,
    streamSpec: `${stream || ''}.m3u8`,
    startRaw: start,
    durationMin: duration
  });
});

// 6. Built-in WebTV HTML5 Client Portal Endpoints (/api/webtv/*)
iptvRouter.post('/api/webtv/login', (req, res) => {
  const { username, password } = req.body || {};

  // Mismo freno que el login del panel: sin esto se puede probar contraseñas
  // en bucle contra las líneas desde el portal público.
  const clientIp = extractClientIp(req);
  const rl = checkLoginRateLimit(clientIp);
  if (!rl.allowed) {
    return res.status(429).json({ error: `Demasiados intentos. Espera ${rl.retrySec || 60} segundos.` });
  }

  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).json({ error: auth.error });
  clearLoginRateLimit(clientIp);

  const { line } = auth;
  // La contraseña NO se devuelve al navegador: ya la conoce quien la escribió.
  res.json({
    line: {
      id: line.id,
      username: line.username,
      exp_date: line.exp_date,
      max_connections: line.max_connections,
      device_type: line.device_type
    }
  });
});

iptvRouter.get('/api/webtv/catalog', (req, res) => {
  const { username, password } = req.query;
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).json({ error: auth.error });

  const { categories, streams, channels247, vodItems, seriesItems } = getAllowedContentForLine(auth.line);
  const allPrograms = db.prepare('SELECT * FROM epg_programs ORDER BY start_time ASC').all();

  // Enlaces de reproducción firmados y caducables. El navegador NO recibe la
  // URL del proveedor (llevaba sus credenciales) ni la de la línea.
  const PLAYLINK_TTL_MS = 6 * 3600 * 1000;
  const webTvPlayUrl = (streamId, ext = 'm3u8', kind = 'live') => {
    const token = signToken({
      scope: 'webtv_play',
      kind,
      id: auth.line.id,
      streamId: Number(streamId),
      ext,
      exp: Date.now() + PLAYLINK_TTL_MS
    });
    const base = kind === 'vod' ? '/webtv_vod' : kind === 'series' ? '/webtv_series' : '/webtv_play';
    return `${base}/${token}`;
  };

  const publicStreamFields = (s) => {
    const { source_url, backup_url, original_source_url, astra_local_url, user_agent, notes, ...safe } = s;
    return safe;
  };

  const enrichedStreams = streams.map((s) => ({
    ...publicStreamFields(s),
    play_url: webTvPlayUrl(s.id),
    epg: allPrograms.filter((p) => p.channel_epg_id === s.epg_channel_id).slice(0, 3)
  }));

  const enrichedCh247 = channels247.map((ch) => ({
    ...ch,
    play_url: webTvPlayUrl(10000 + ch.id),
    liveState: (() => {
      const st = computeChannel247LiveState(ch);
      const { currentItem, ...rest } = st || {};
      return {
        ...rest,
        // Se conserva el título/tipo (para el OSD) pero nunca la URL real.
        currentTitle: currentItem?.title || ''
      };
    })()
  }));

  const activeMessages = db
    .prepare(
      'SELECT * FROM osd_messages WHERE active = 1 AND (target_line_id IS NULL OR target_line_id = ?) ORDER BY id DESC LIMIT 3'
    )
    .all(auth.line.id);

  res.json({
    categories,
    streams: enrichedStreams,
    channels247: enrichedCh247,
    vodItems: vodItems.map((v) => {
      const { source_url, ...safe } = v;
      return {
        ...safe,
        play_url: webTvPlayUrl(v.id, v.container_ext || 'mp4', 'vod'),
        poster_url: normalizeXuiOrTmdbImageUrl(v.poster_url || '', 'poster'),
        backdrop_url: normalizeXuiOrTmdbImageUrl(v.backdrop_url || '', 'backdrop')
      };
    }),
    series: seriesItems.map((sr) => {
      const { poster_url, backdrop_url, episodes, ...safe } = sr;
      return {
        ...safe,
        poster_url: normalizeXuiOrTmdbImageUrl(poster_url || '', 'poster'),
        backdrop_url: normalizeXuiOrTmdbImageUrl(backdrop_url || '', 'backdrop'),
        episodes: (episodes || []).map((ep) => {
          const { source_url, ...epSafe } = ep;
          return { ...epSafe, play_url: webTvPlayUrl(ep.id, ep.container_ext || 'mp4', 'series') };
        })
      };
    }),
    osdMessages: activeMessages
  });
});

iptvRouter.get('/api/webtv/channel247/:id/state', (req, res) => {
  const ch = db.prepare('SELECT * FROM channels_247 WHERE id = ?').get(Number(req.params.id));
  if (!ch) return res.status(404).json({ error: 'Canal 24/7 no encontrado' });
  res.json({
    id: ch.id,
    name: ch.name,
    watermark_text: ch.watermark_text,
    status: ch.status,
    liveState: computeChannel247LiveState(ch)
  });
});

iptvRouter.post('/api/webtv/ping', (req, res) => {
  const { username, password, target_type, target_id, target_name } = req.body || {};
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).json({ error: auth.error });

  const conn = recordConnection(req, auth.line, target_type || 'live', Number(target_id) || 1, target_name || 'Stream', 'WebTV');
  if (!conn.allowed) return res.status(429).json({ error: conn.error });

  const activeMessages = db
    .prepare(
      'SELECT * FROM osd_messages WHERE active = 1 AND (target_line_id IS NULL OR target_line_id = ?) ORDER BY id DESC LIMIT 2'
    )
    .all(auth.line.id);

  res.json({ ok: true, osdMessages: activeMessages });
});

iptvRouter.post('/api/webtv/claim', (req, res) => {
  const { username, password, stream_name, issue_type, message } = req.body || {};
  const auth = authenticateLine(username, password, req);
  if (auth.error) return res.status(auth.code).json({ error: auth.error });

  if (!stream_name) return res.status(400).json({ error: 'Selecciona el canal o contenido' });

  db.prepare(
    'INSERT INTO client_claims (line_username, stream_name, issue_type, message, status) VALUES (?, ?, ?, ?, ?)'
  ).run(auth.line.username, stream_name, issue_type || 'buffering', message || '', 'open');

  res.json({ ok: true, message: 'Reporte enviado al panel de administración.' });
});

iptvRouter.get('/api/webtv/speedtest', (req, res) => {
  const sizeKb = Math.min(512, Math.max(64, Number(req.query.kb) || 256));
  const payload = crypto.randomBytes(sizeKb * 1024);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.send(payload);
});

// Read-only bridge for XUI.one local movie/series covers stored in /home/xui/wwwdir/images/
iptvRouter.get('/xui_images/:fileName', (req, res) => {
  const safeName = path.basename(String(req.params.fileName || ''));
  if (!safeName || !/\.(jpg|jpeg|png|webp|gif)$/i.test(safeName)) {
    return res.status(404).end();
  }
  const candidates = [
    path.join('/home/xui/wwwdir/images', safeName),
    path.join('/home/xui/content/images', safeName),
  ];
  for (const fullPath of candidates) {
    if (fs.existsSync(fullPath)) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.sendFile(fullPath);
    }
  }
  return res.status(404).end();
});

// Read-only HMAC-signed local sidecar movie poster (e.g. Movie.jpg / poster.jpg inside a Watch Folder)
iptvRouter.get('/vod_local_poster', (req, res) => {
  const filePath = verifyLocalPosterPath(String(req.query.p || ''), String(req.query.sig || ''));
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).end();
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(filePath);
});

// ==================== ADMIN LIVE MONITOR PROXY (Solves 127.0.0.1 RTMP Loopback, Local Disk VOD & CORS) ====================
function checkAdminPreviewJwt(req) {
  const authHeader = req.headers.authorization || '';
  const rawJwt = String(req.query.jwt || (authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '')).trim();
  const payload = verifyToken(rawJwt);
  // Antes valía cualquier token firmado, incluido uno de código de acceso (que
  // no es un usuario y no es admin). La vista previa es sólo de administración.
  if (!payload || payload.role !== 'admin' || !payload.id) return { user: null, rawJwt };
  return { user: payload, rawJwt };
}

iptvRouter.get('/api/admin/preview/hls_local/:workerKey/:fileName', (req, res) => {
  const { user } = checkAdminPreviewJwt(req);
  if (!user) return res.status(401).send('Sesión expirada');
  const safeKey = path.basename(String(req.params.workerKey || ''));
  const safeFile = path.basename(String(req.params.fileName || ''));
  let fullPath = path.join(resolveHlsDirForKey(safeKey), safeFile);
  if (!fs.existsSync(fullPath)) {
    const diskPath = path.join(DISK_HLS_ROOT, safeKey, safeFile);
    if (!fs.existsSync(diskPath)) return res.status(404).send('Segment not ready');
    fullPath = diskPath;
  }
  res.setHeader(
    'Content-Type',
    safeFile.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t'
  );
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(fullPath).pipe(res);
});

iptvRouter.get('/api/admin/preview/hls_seg', async (req, res) => {
  const { user, rawJwt } = checkAdminPreviewJwt(req);
  if (!user) return res.status(401).send('Sesión expirada');

  const sid = Number(req.query.id) || 0;
  const targetUrl = verifyUpstreamUrl(String(req.query.u || ''), String(req.query.sig || ''), sid);
  if (!targetUrl) return res.status(400).send('Firma HLS inválida');

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 10000);
  req.on('close', () => ac.abort());

  try {
    const upRes = await fetch(targetUrl, {
      headers: { 'User-Agent': 'TVLister-Monitor/2.3' },
      redirect: 'follow',
      signal: ac.signal,
    });
    clearTimeout(timer);
    if (!upRes.ok || !upRes.body) {
      return res.status(upRes.status || 502).send('Segmento no disponible');
    }

    const cType = (upRes.headers.get('content-type') || '').toLowerCase();
    const cleanTarget = targetUrl.split('?')[0].toLowerCase();
    const isSubManifest = cType.includes('mpegurl') || cleanTarget.endsWith('.m3u8');

    if (isSubManifest) {
      const text = await upRes.text();
      if (text.includes('#EXTM3U')) {
        const proxyPrefix = `/api/admin/preview/hls_seg`;
        const rewritten = rewriteHlsManifestForProxy(text, upRes.url || targetUrl, proxyPrefix, sid)
          .replace(/\/api\/admin\/preview\/hls_seg\?/g, `/api/admin/preview/hls_seg?jwt=${encodeURIComponent(rawJwt)}&id=${sid}&`);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(rewritten);
      }
    }

    res.setHeader(
      'Content-Type',
      upRes.headers.get('content-type') || (cleanTarget.endsWith('.mp4') || cleanTarget.endsWith('.m4s') ? 'video/mp4' : 'video/mp2t')
    );
    res.setHeader('Cache-Control', 'no-store');
    return Readable.fromWeb(upRes.body).pipe(res);
  } catch {
    clearTimeout(timer);
    if (!res.headersSent) res.status(502).send('Error cargando segmento de vista previa');
  }
});

iptvRouter.get('/api/admin/preview/stream', async (req, res) => {
  const { user, rawJwt } = checkAdminPreviewJwt(req);
  if (!user) return res.status(401).json({ error: 'No autorizado' });

  const rawUrl = String(req.query.url || '').trim();
  const kind = String(req.query.kind || 'live');
  const sid = Number(req.query.id) || 0;

  // 1. Check active local FFmpeg worker for stream / channel247 (also wake On-Demand live streams for preview)
  if (sid > 0 && (kind === 'live' || kind === 'channel247')) {
    let hasWorker = false;
    let isRemoteHeadend = false;
    if (kind === 'live') {
      const stRow = db.prepare('SELECT * FROM streams WHERE id = ?').get(sid);
      if (stRow && stRow.status !== 'stopped') {
        isRemoteHeadend = Boolean(stRow.headend_node_id);
        if (stRow.status === 'ondemand_idle') {
          db.prepare("UPDATE streams SET status = 'running', uptime_started_at = datetime('now') WHERE id = ?").run(sid);
          stRow.status = 'running';
        }
        hasWorker = wakeOnDemandTranscodeIfNeeded(stRow);
      }
    }
    const workerKey = kind === 'channel247' ? `ch247_${sid}` : `stream_${sid}`;
    const localManifest =
      kind === 'live'
        ? hasWorker
          ? await waitForFreshWorkerManifest(workerKey, isRemoteHeadend ? 10500 : 4200)
          : getFreshLocalHlsManifestPath(workerKey, 18)
        : getLocalHlsManifestPath(workerKey);
    if (localManifest) {
      const content = fs.readFileSync(localManifest, 'utf8');
      const segBase = `/api/admin/preview/hls_local/${encodeURIComponent(workerKey)}/`;
      const qSuffix = `?jwt=${encodeURIComponent(rawJwt)}`;
      const rewritten = content.replace(
        /^(?!#)([^\r\n]+)$/gm,
        (m) => `${segBase}${path.basename(m.trim())}${qSuffix}`
      );
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(rewritten);
    }
  }

  // 2. Local disk media file (VOD movie / series episode / 24-7 file)
  if (rawUrl.startsWith('/') && fs.existsSync(rawUrl)) {
    return serveLocalMediaFileWithRange(req, res, rawUrl, null);
  }

  // 2b. VOD servido desde Jellyfin (otra máquina): se retransmite por el panel
  if (isLegacyJellyfinDirectUrl(rawUrl) || isJellyfinStreamSource(rawUrl)) {
    let upstreamName = '';
    if (sid > 0) {
      const row =
        kind === 'series'
          ? db.prepare('SELECT container_ext FROM series_episodes WHERE id = ?').get(sid)
          : db.prepare('SELECT container_ext FROM vod_items WHERE id = ?').get(sid);
      upstreamName = `.${String(row?.container_ext || '').trim()}`;
    }
    return serveJellyfinRelay(req, res, rawUrl, { upstreamName });
  }

  // 3. Expand Flussonic m4f://, MNF mnf://, or HTTP(S) (including 127.0.0.1:18888 RTMP Ingest!)
  const streamObj =
    sid > 0 && kind === 'live'
      ? db.prepare('SELECT * FROM streams WHERE id = ?').get(sid) || { source_url: rawUrl }
      : { source_url: rawUrl };

  const candidates = expandStreamUpstreamUrls(streamObj);
  const isLocalIngest = /^https?:\/\/127\.0\.0\.1:\d+\/live\//i.test(rawUrl);
  let lastUpstreamFailure = null;

  for (const upstreamUrl of candidates) {
    const cleanPath = upstreamUrl.split('?')[0].toLowerCase();
    // Skip .flv backup candidate when HLS player requests .m3u8
    if (isLocalIngest && cleanPath.endsWith('.flv')) continue;

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 7000);
    req.on('close', () => ac.abort());

    try {
      const upRes = await fetch(upstreamUrl, {
        headers: { 'User-Agent': streamObj.user_agent || 'TVLister-Monitor/2.3' },
        redirect: 'follow',
        signal: ac.signal,
      });
      clearTimeout(timer);

      if (!upRes.ok || !upRes.body) {
        lastUpstreamFailure = {
          url: upstreamUrl,
          status: upRes.status,
          reason:
            upRes.status === 401 || upRes.status === 403
              ? 'el origen rechaza el acceso (token/IP/User-Agent)'
              : upRes.status === 404
                ? 'la ruta del canal no existe en el origen'
                : `el origen respondió HTTP ${upRes.status}`,
          tried: candidates.length
        };
        continue;
      }

      const cType = (upRes.headers.get('content-type') || '').toLowerCase();
      const isHls = cType.includes('mpegurl') || cleanPath.endsWith('.m3u8');

      if (isHls) {
        const manifestText = await upRes.text();
        if (manifestText.includes('#EXTM3U')) {
          const proxyPrefix = `/api/admin/preview/hls_seg`;
          const rewritten = rewriteHlsManifestForProxy(
            manifestText,
            upRes.url || upstreamUrl,
            proxyPrefix,
            sid
          ).replace(
            /\/api\/admin\/preview\/hls_seg\?/g,
            `/api/admin/preview/hls_seg?jwt=${encodeURIComponent(rawJwt)}&id=${sid}&`
          );
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
          res.setHeader('Cache-Control', 'no-store');
          return res.send(rewritten);
        }
      } else {
        if (req.socket) req.socket.setTimeout(0);
        res.setHeader('Content-Type', upRes.headers.get('content-type') || 'video/mp2t');
        res.setHeader('Cache-Control', 'no-store');
        return Readable.fromWeb(upRes.body).pipe(res);
      }
    } catch (err) {
      clearTimeout(timer);
      const code = err?.cause?.code || err?.code || '';
      lastUpstreamFailure = {
        url: upstreamUrl,
        status: null,
        reason:
          err?.name === 'AbortError' || code === 'ABORT_ERR'
            ? 'el origen no respondió en 7 s (timeout)'
            : code === 'ENOTFOUND'
              ? 'el dominio del origen no resuelve (DNS)'
              : code === 'ECONNREFUSED'
                ? 'conexión rechazada: puerto cerrado o servicio caído'
                : code === 'ECONNRESET'
                  ? 'el origen cortó la conexión'
                  : err?.message || 'error de red',
        tried: candidates.length
      };
    }
  }

  // Fallback to Offline Loop Slate (Imagen o Video en Bucle) when live channel has no signal
  if (kind === 'live') {
    const slate = await ensureSlateManifestForStream(streamObj);
    if (slate && slate.manifest) {
      const content = fs.readFileSync(slate.manifest, 'utf8');
      const segBase = `/api/admin/preview/hls_local/${encodeURIComponent(slate.workerKey)}/`;
      const qSuffix = `?jwt=${encodeURIComponent(rawJwt)}`;
      const rewritten = content.replace(
        /^(?!#)([^\r\n]+)$/gm,
        (m) => `${segBase}${path.basename(m.trim())}${qSuffix}`
      );
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-TVLister-Fallback', 'offline-slate-loop');
      return res.send(rewritten);
    }
  }

  if (isLocalIngest) {
    const keyMatch = rawUrl.match(/\/live\/([^/?#]+)/i);
    const keyName = keyMatch ? keyMatch[1] : '';
    const ep = keyName
      ? db.prepare('SELECT status, publisher_ip FROM ingest_endpoints WHERE stream_key = ?').get(keyName)
      : null;
    const rtmpPort = db.prepare("SELECT value FROM settings WHERE key = 'ingest_rtmp_port'").get()?.value || '1935';
    return res.status(404).json({
      code: 'INGEST_WAITING',
      streamKey: keyName,
      ingestStatus: ep?.status || 'idle',
      rtmpPort,
      error:
        ep?.status === 'live'
          ? `Señal RTMP recibida (${ep.publisher_ip || 'encoder'}) — generando primeros segmentos de video HLS (espera 2 segundos)...`
          : `Este canal RTMP está en espera de señal. Inicia transmisión desde OBS / vMix hacia rtmp://${req.hostname}:${rtmpPort}/live con clave "${keyName}".`,
    });
  }

  const failure = lastUpstreamFailure || {};
  return res.status(502).json({
    code: 'UPSTREAM_ERROR',
    error: 'La fuente de origen no respondió o está temporalmente fuera de línea.',
    detail: {
      // el token de la URL se enmascara: el admin puede identificar el origen sin exponerlo
      url: String(failure.url || rawUrl || '').replace(/([?&](?:token|password|pass|key|auth)=)([^&]{4})[^&]*/gi, '$1$2***'),
      status: failure.status || null,
      reason: failure.reason || 'sin respuesta',
      tried: failure.tried || candidates.length
    },
    hint: 'Abre el menú ⋯ del canal → Diagnosticar origen para ver el recorrido completo.'
  });
});


