import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTsResponseWriter } from '../server/tsDelivery.js';
test('slow response closes independently without dropping packets into another viewer', () => {
  const make = length => ({writableLength:length, destroyed:false, writes:[], write(chunk){this.writes.push(chunk);return true;},destroy(){this.destroyed=true;}});
  const slow=make(950), healthy=make(0), chunk=Buffer.alloc(188);
  assert.equal(createTsResponseWriter(slow,{maxBufferedBytes:1000})(chunk),false);
  assert.equal(slow.destroyed,true); assert.equal(slow.writes.length,0);
  assert.equal(createTsResponseWriter(healthy,{maxBufferedBytes:1000})(chunk),true);
  assert.equal(healthy.destroyed,false); assert.equal(healthy.writes[0],chunk);
});
test('closed viewer waiting for a segment cannot be promoted back into subscription', async () => {
 const source=fs.readFileSync(new URL('../server/streamEngine.js',import.meta.url),'utf8');
 const fn=source.slice(source.indexOf('function subscribeTailer('),source.indexOf('\n/**',source.indexOf('function subscribeTailer(')));
 const subscribe=new Function(fn+';return subscribeTailer;')();
 const state={tsSubscribers:new Set(),pendingTsSubscribers:new Set(),tailerSegmentOpen:true,stoppedManually:true};
 const onChunk=()=>{};
 const detach=subscribe(state,onChunk,null);
 assert.equal(state.pendingTsSubscribers.size,1);
 detach();
 assert.equal(state.pendingTsSubscribers.size,0);
 assert.equal(state.tsSubscribers.size,0);
 assert.equal(onChunk.__promoteTimer,undefined);
});

test('TS guard times out only stalled response and clears listeners/timer', async () => {
 const { EventEmitter } = await import('node:events');
 const { guardTsResponse } = await import('../server/tsDelivery.js');
 let time=0, tick, cancelled=0; const reasons=[];
 const res=new EventEmitter(); res.write=()=>true; res.destroy=()=>{res.destroyed=true;res.emit('close');};
 const original=res.write;
 const options={now:()=>time,schedule:fn=>{tick=fn;return {unref(){}};},cancel:()=>cancelled++,onTimeout:r=>reasons.push(r)};
 guardTsResponse({},res,options);
 time=19000;tick();assert.equal(res.destroyed,undefined);
 res.write(Buffer.alloc(188));time=38000;tick();assert.equal(res.destroyed,undefined);
 time=39000;tick();assert.equal(res.destroyed,true);
 assert.deepEqual(reasons,['source_idle']);assert.equal(cancelled,1);assert.equal(res.write,original);
 assert.equal(res.listenerCount('drain'),0);
});
test('TS guard handles blocked clients, startup and normal completion', async () => {
 const { EventEmitter } = await import('node:events');
 const { guardTsResponse } = await import('../server/tsDelivery.js');
 for (const mode of ['blocked','startup','finish']) {
 let time=0,tick,cancelled=0;const reasons=[];
 const res=new EventEmitter();res.write=()=>false;res.destroy=()=>{res.destroyed=true;res.emit('close');};
 guardTsResponse({},res,{now:()=>time,schedule:fn=>{tick=fn;return {};},cancel:()=>cancelled++,onTimeout:r=>reasons.push(r)});
 if(mode==='blocked') {res.write(Buffer.alloc(188));time=10000;tick();assert.deepEqual(reasons,['slow_client']);}
 if(mode==='startup') {time=20000;tick();assert.deepEqual(reasons,['startup_timeout']);}
 if(mode==='finish') {res.writableEnded=true;res.emit('finish');assert.deepEqual(reasons,[]);}
 assert.equal(cancelled,1);
 }
});
