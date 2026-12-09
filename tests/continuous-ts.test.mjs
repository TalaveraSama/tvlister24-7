import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import { pipeContinuousTs } from '../server/continuousTs.js';
function fixture() {
 const req={aborted:false}; const res=new PassThrough(); res.destroyed=false;
 const headers={}; res.setHeader=(key,value)=>headers[key]=value;
 res.status=code=>{res.statusCode=code;return res;};
 const child=new EventEmitter(); child.stdout=new PassThrough(); const kills=[];
 child.kill=signal=>kills.push(signal);
 return {req,res,headers,child,kills};
}
test('HLS source is remuxed to continuous TS; response closure terminates only its process', async () => {
 const a=fixture(), b=fixture(); let args;
 pipeContinuousTs(a.req,a.res,{bin:'ffmpeg',url:'http://origin/live.m3u8',spawnProcess:(bin,argv)=>{args=argv;return a.child;}});
 pipeContinuousTs(b.req,b.res,{bin:'ffmpeg',url:'http://origin/other.m3u8',spawnProcess:()=>b.child});
 assert.equal(a.headers['Content-Type'],'video/mp2t');
 assert.equal(args[args.indexOf('-c')+1],'copy');
 assert.equal(args[args.indexOf('-f')+1],'mpegts');
 const chunks=[]; a.res.on('data',chunk=>chunks.push(chunk));
 a.child.stdout.write(Buffer.from([0x47,0,0,0]));
 assert.equal(Buffer.concat(chunks)[0],0x47);
 a.res.emit('close'); assert.deepEqual(a.kills,['SIGTERM']); assert.deepEqual(b.kills,[]);
 a.child.emit('exit',0); b.res.emit('close'); b.child.emit('exit',0);
});
test('startup failure ends response and cancelled client never spawns a process',()=>{
 const a=fixture();
 pipeContinuousTs(a.req,a.res,{bin:'missing',url:'http://origin',spawnProcess:()=>{throw Error('spawn failed');}});
 assert.equal(a.res.statusCode,502); assert.equal(a.res.writableEnded,true);
 let called=false;
 pipeContinuousTs({aborted:true},fixture().res,{spawnProcess:()=>{called=true;}});
 assert.equal(called,false);
});
test('live TS path forces proxy and handles both HLS extension and content type',()=>{
 const source=fs.readFileSync(new URL('../server/iptvApi.js',import.meta.url),'utf8');
 assert.ok(source.includes("protocol === 'MPEG-TS' ||\n    isLoopbackUpstream"));
 assert.ok(source.includes("isLikelyHls && protocol === 'MPEG-TS'"));
 assert.ok(source.includes("upstreamType.includes('mpegurl')"));
 assert.ok(source.includes('if (result.allowed) attachLiveConnectionSocket(result.connId, req, res)'));
});
