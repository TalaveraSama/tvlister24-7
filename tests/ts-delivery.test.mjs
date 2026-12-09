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
