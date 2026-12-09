import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const src=fs.readFileSync(new URL('../server/streamEngine.js',import.meta.url),'utf8');
const start=src.indexOf('export function createHlsSegmentTailer(');
const end=src.indexOf('\n}\n',start)+2;
const create=new Function('fs','path',src.slice(start,end).replace('export ','')+';return createHlsSegmentTailer;')(fs,path);
test('local TS tailer sends each segment once, ends once, and stops reading',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tailer-ts-'));
 const manifest=path.join(dir,'index.m3u8');
 const done=[];const bytes=[];
 fs.writeFileSync(path.join(dir,'0.ts'),Buffer.alloc(188,1));
 fs.writeFileSync(path.join(dir,'1.ts'),Buffer.alloc(188,2));
 fs.writeFileSync(manifest,'#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:0\n0.ts\n1.ts\n');
 let notify;
 const finished=new Promise(resolve=>{notify=resolve;});
 const tailer=create({manifestPath:manifest,intervalMs:10,onChunk:b=>bytes.push(b),onSegmentEnd:name=>{done.push(name);if(done.length===2)notify();}});
 let timeout;
 try {
 await Promise.race([finished,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('tailer timeout')),1500);})]);
 tailer.stop();
 assert.deepEqual(done,['0.ts','1.ts']);
 assert.deepEqual([...Buffer.concat(bytes)],[...Buffer.alloc(188,1),...Buffer.alloc(188,2)]);
 assert.equal(tailer.debugState.queued,0);
 } finally {clearTimeout(timeout);tailer.stop();fs.rmSync(dir,{recursive:true,force:true});}
});
