import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { migrateMonitoring, backupMonitorDatabase, connectionTotals, createMonitorCollector, createMonitorRouter, startMonitoring } from '../server/monitoring.js';
function fixture() {
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE active_connections(protocol,last_ping_at);
 INSERT INTO active_connections VALUES ('HLS',datetime('now')),('MPEG-TS',datetime('now')),('HLS',datetime('now','-130 seconds'));
 CREATE TABLE lines(status); INSERT INTO lines VALUES ('active');
 CREATE TABLE streams(status); INSERT INTO streams VALUES ('running');`);
 return db;
}
test('flag off leaves schema untouched; backup failure aborts schema creation',()=>{
 const db=fixture(); assert.equal(startMonitoring(db,'unused',false).enabled,false);
 assert.throws(()=>migrateMonitoring(db,()=>{throw Error('backup failed');}));
 assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='metrics_minute'").get(),undefined); db.close();
});
test('idempotent schema, live-only counts, minute upsert and retention',()=>{
 const db=fixture(); let backups=0;
 migrateMonitoring(db,()=>backups++); migrateMonitoring(db,()=>backups++); assert.equal(backups,1);
 assert.deepEqual(connectionTotals(db),{total:2,hls:1,ts:1});
 const now=Date.now(); const collector=createMonitorCollector(db,{sampleHost:()=>({ram:50,cpu:20}),now:()=>now});
 collector.sample(); collector.flush(); collector.sample(); collector.flush();
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM metrics_minute WHERE metric='conn_total'").get().n,1);
 const save=db.prepare('INSERT INTO metrics_minute(ts,metric,value) VALUES (?,?,?)');
 save.run(Math.floor(now/1000)-8*86400,'cpu',1);
 save.run(Math.floor(now/1000)-31*86400,'conn_total',1);
 collector.flush(); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM metrics_minute WHERE value=1 AND ts<?').get(Math.floor(now/1000)-86400).n,0);
 db.close();
});
test('consistent file backup precedes migration and excludes future schema',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'monitor-test-')); const filename=path.join(dir,'panel.db'); const db=new DatabaseSync(filename);
 try {
 db.exec('PRAGMA journal_mode=WAL; CREATE TABLE settings(value); INSERT INTO settings VALUES (42)');
 migrateMonitoring(db,()=>backupMonitorDatabase(db,filename));
 const backupPath=path.join(dir,'backups',fs.readdirSync(path.join(dir,'backups'))[0]);
 assert.equal(fs.statSync(backupPath).mode & 0o777,0o600);
 const copy=new DatabaseSync(backupPath,{readOnly:true});
 assert.equal(copy.prepare('SELECT value FROM settings').get().value,42);
 assert.equal(copy.prepare("SELECT name FROM sqlite_master WHERE name='metrics_minute'").get(),undefined);copy.close();
 } finally {db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('API explicit public fields, series validation and feature disabled response', async()=>{
 const db=fixture();migrateMonitoring(db,()=>{});
 const app=express(); app.use('/on',createMonitorRouter(db,true));app.use('/off',createMonitorRouter(db,false));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r)); const base=`http://127.0.0.1:${server.address().port}`;
 try {
 const response=await fetch(base+'/on/summary'); assert.equal(response.headers.get('cache-control'),'no-store');
 const body=await response.json();assert.equal(body.data.connections.total,2);assert.equal(JSON.stringify(body).includes('password'),false);
 assert.equal((await fetch(base+'/on/series?metric=invalid')).status,400);
 assert.equal((await fetch(base+'/off/summary')).status,404);
 const src=fs.readFileSync(new URL('../server/index.js',import.meta.url),'utf8');
 assert.ok(src.includes("app.use('/api/monitor', requireAuth, requireAdmin,"));
 } finally {server.closeAllConnections();await new Promise(r=>server.close(r));db.close();}
});
