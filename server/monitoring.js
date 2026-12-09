import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const METRICS = new Set(['conn_total', 'conn_hls', 'conn_ts', 'cpu', 'ram', 'disk', 'net_in', 'net_out']);
export function migrateMonitoring(db, backup) {
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='metrics_minute'").get();
  if (exists) return;
  // A failed backup aborts the migration; no streaming schema is altered.
  backup();
  db.exec('BEGIN IMMEDIATE');
  try {
  db.exec(`CREATE TABLE metrics_minute (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL,
      metric TEXT NOT NULL, server_id INTEGER NOT NULL DEFAULT 1, value REAL NOT NULL,
      UNIQUE(metric, ts, server_id)
    );
    CREATE INDEX idx_metrics_ts_metric ON metrics_minute(metric, ts);`);
  db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
export function backupMonitorDatabase(db, dbPath) {
  const dir = path.join(path.dirname(dbPath), 'backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, `before-monitor-${Date.now()}.db`);
  // VACUUM INTO takes a consistent SQLite snapshot, including committed WAL data.
  const previous = process.umask(0o077);
  try { db.prepare('VACUUM INTO ?').run(target); }
  finally { process.umask(previous); }
}
export function connectionTotals(db) {
  const row = db.prepare(`SELECT COUNT(*) AS total,
    COALESCE(SUM(protocol='HLS'),0) AS hls,
    COALESCE(SUM(protocol='MPEG-TS'),0) AS ts
    FROM active_connections WHERE datetime(last_ping_at) >= datetime('now','-120 seconds')`).get();
  return { ...row };
}
export function createHostSampler(dbPath) {
  let priorCpu, priorNet, priorTime;
  return () => {
    const cpus = os.cpus();
    const current = cpus.reduce((a, c) => ({idle:a.idle+c.times.idle, total:a.total+Object.values(c.times).reduce((n,v)=>n+v,0)}), {idle:0,total:0});
    const values = { ram: 100 * (1 - os.freemem()/os.totalmem()) };
    if (priorCpu && current.total > priorCpu.total) values.cpu = 100 * (1 - (current.idle-priorCpu.idle)/(current.total-priorCpu.total));
    priorCpu = current;
    try {
      const disk = fs.statfsSync(path.dirname(dbPath));
      if (disk.blocks > 0) values.disk = 100 * (1-disk.bavail/disk.blocks);
    } catch { /* unavailable metrics are absent, never fabricated as zero */ }
    try {
      const net = { input:0, output:0 };
      for (const line of fs.readFileSync('/proc/net/dev','utf8').split('\n').slice(2)) {
        const parts = line.trim().split(':');
        if (parts.length !== 2 || parts[0].trim() === 'lo') continue;
        const fields = parts[1].trim().split(/\s+/).map(Number);
        net.input += fields[0]; net.output += fields[8];
      }
      const time = performance.now();
      if (priorNet && time > priorTime && net.input >= priorNet.input && net.output >= priorNet.output) {
        values.net_in = (net.input-priorNet.input)*1000/(time-priorTime);
        values.net_out = (net.output-priorNet.output)*1000/(time-priorTime);
      }
      priorNet=net; priorTime=time;
    } catch { /* Linux network counters unavailable */ }
    return values;
  };
}
export function createMonitorCollector(db, { sampleHost, now = Date.now } = {}) {
  let pending=[];
  const sample = () => { pending.push(sampleHost()); if (pending.length > 2) pending.shift(); };
  const flush = () => {
    const ts = Math.floor(now()/60000)*60;
    const totals = connectionTotals(db);
    const values = {conn_total:totals.total,conn_hls:totals.hls,conn_ts:totals.ts};
    for (const metric of ['cpu','ram','disk','net_in','net_out']) {
      const samples=pending.map(v=>v[metric]).filter(Number.isFinite);
      if (samples.length) values[metric]=samples.reduce((a,b)=>a+b,0)/samples.length;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const save=db.prepare(`INSERT INTO metrics_minute(ts,metric,server_id,value) VALUES (?,?,1,?)
        ON CONFLICT(metric,ts,server_id) DO UPDATE SET value=excluded.value`);
      for (const [metric,value] of Object.entries(values)) save.run(ts,metric,value);
      db.prepare(`DELETE FROM metrics_minute WHERE ts < ? - CASE WHEN metric LIKE 'conn_%' THEN 2592000 ELSE 604800 END`).run(ts);
      db.exec('COMMIT'); pending=[];
    } catch(error) { db.exec('ROLLBACK'); throw error; }
  };
  return {sample,flush};
}
export function createMonitorRouter(db, enabled) {
  const router=express.Router();
  router.use((_req,res,next)=>{
    res.setHeader('Cache-Control','no-store');
    return enabled ? next() : res.status(404).json({ok:false,error:'MONITOR_DISABLED'});
  });
  router.get('/summary',(_req,res)=>{
    const connections=connectionTotals(db);
    const lines=db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(status='active'),0) AS active FROM lines").get();
    const streams=db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(status='running'),0) AS online FROM streams").get();
    res.json({ok:true,data:{connections,lines,streams,scope:'local',collected_at:Math.floor(Date.now()/1000)}});
  });
  router.get('/series',(req,res)=>{
    const range={ '1h':3600,'24h':86400,'7d':604800,'30d':2592000 }[req.query.range || '24h'];
    const metric=req.query.metric || 'conn_total';
    if (!METRICS.has(metric) || !range || (req.query.server_id && req.query.server_id !== '1')) return res.status(400).json({ok:false,error:'INVALID_QUERY'});
    const points=db.prepare('SELECT ts AS t,value AS v FROM metrics_minute WHERE metric=? AND server_id=1 AND ts>=? ORDER BY ts LIMIT 43201').all(metric,Math.floor(Date.now()/1000)-range);
    res.json({ok:true,data:{metric,unit:metric.startsWith('net_')?'bytes/s':['cpu','ram','disk'].includes(metric)?'percent':'connections',points}});
  });
  router.use((_error,_req,res,_next)=>res.status(500).json({ok:false,error:'MONITOR_UNAVAILABLE'}));
  return router;
}
export function startMonitoring(db, dbPath, enabled) {
  if (!enabled) return {enabled:false,stop(){}};
  try {
    migrateMonitoring(db,()=>backupMonitorDatabase(db,dbPath));
    const collector=createMonitorCollector(db,{sampleHost:createHostSampler(dbPath)});
    const safe=fn=>()=>{try {fn();} catch {console.warn('[monitor] No se pudo recolectar la muestra');}};
    safe(collector.sample)(); safe(collector.flush)();
    const timers=[setInterval(safe(collector.sample),30000),setInterval(safe(collector.flush),60000)];
    timers.forEach(t=>t.unref());
    return {enabled:true,stop(){timers.forEach(clearInterval);}};
  } catch {
    console.warn('[monitor] Monitoreo desactivado: respaldo o migración no disponible');
    return {enabled:false,stop(){}};
  }
}
