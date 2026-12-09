import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForPlaybackSlot } from '../server/sessionAdmission.js';
function clock() {
 let time = 0;
 return { now: () => time, sleep: async ms => { time += ms; } };
}
test('channel switch waits for old connection to close without touching other viewers', async () => {
 const c = clock();
 const viewers = new Set([1,2,3,4,5]);
 const result = await waitForPlaybackSlot(() => {
   if (viewers.size >= 5) return {allowed:false};
   viewers.add(6); return {allowed:true};
 }, {...c, sleep: async ms => { await c.sleep(ms); if (c.now() >= 300) viewers.delete(5); }});
 assert.equal(result.allowed,true);
 assert.deepEqual([...viewers], [1,2,3,4,6]);
});
test('sixth viewer rejected after bounded wait, all five retained', async () => {
 const viewers = [1,2,3,4,5]; const c = clock();
 const result = await waitForPlaybackSlot(() => ({allowed:false,error:'full'}),c);
 assert.equal(result.allowed,false); assert.equal(c.now(),2000);
 assert.deepEqual(viewers,[1,2,3,4,5]);
});
test('cancelled request never acquires a slot', async () => {
 let called=false;
 const result=await waitForPlaybackSlot(() => {called=true;return {allowed:true};},{cancelled:()=>true});
 assert.equal(result.allowed,false); assert.equal(called,false);
});
test('concurrent contenders cannot both reserve the last slot', async () => {
 let count=4; const attempt=()=>count<5 ? (++count,{allowed:true}) : {allowed:false};
 const results=await Promise.all([waitForPlaybackSlot(attempt,{waitMs:0}),waitForPlaybackSlot(attempt,{waitMs:0})]);
 assert.equal(results.filter(r=>r.allowed).length,1); assert.equal(count,5);
});

test('TS close releases slot and upstream exactly once, request close does not', async () => {
 const { EventEmitter } = await import('node:events');
 const { readFileSync } = await import('node:fs');
 const source = readFileSync(new URL('../server/iptvApi.js',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('export function attachLiveConnectionSocket('),source.indexOf('\nexport function kickConnectionSocket')).replace('export ','');
 const deleted=[]; const sockets=new Map();
 const attach=new Function('db','activeLiveSockets',body+';return attachLiveConnectionSocket;')({prepare:()=>({run:id=>deleted.push(id)})},sockets);
 const req=new EventEmitter(); const res=new EventEmitter(); let released=0;
 attach(7,req,res,()=>released++);
 req.emit('close'); assert.deepEqual(deleted,[]);
 res.emit('close'); res.emit('close');
 assert.deepEqual(deleted,[7]); assert.equal(released,1); assert.equal(sockets.size,0);
});
