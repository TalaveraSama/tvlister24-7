import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {liveTsOnly,blockedPublicLiveOutput} from '../server/liveOutputPolicy.js';
test('TS-only switch explicit and reversible',()=>{
 const old=process.env.TVLISTER_LIVE_TS_ONLY;
 try {
 delete process.env.TVLISTER_LIVE_TS_ONLY;assert.equal(liveTsOnly(),false);
 process.env.TVLISTER_LIVE_TS_ONLY='1';assert.equal(liveTsOnly(),true);
 process.env.TVLISTER_LIVE_TS_ONLY='0';assert.equal(liveTsOnly(),false);
 } finally {if(old===undefined)delete process.env.TVLISTER_LIVE_TS_ONLY;else process.env.TVLISTER_LIVE_TS_ONLY=old;}
});
test('block public live HLS/MNF without touching catalog, VOD or admin preview',()=>{
 for(const p of ['/live/u/p/1.m3u8','/hls_out/u/p/stream_1/0.ts','/hls_proxy/u/p/1','/mnf/u/p/1.mnf'])assert.equal(blockedPublicLiveOutput(p),true);
 for(const p of ['/live/u/p/1.ts','/get.php','/player_api.php','/movie/u/p/1.mp4','/series/u/p/1.mkv','/api/admin/preview/hls_local/stream_1/index.m3u8'])assert.equal(blockedPublicLiveOutput(p),false);
 const source=fs.readFileSync(new URL('../server/iptvApi.js',import.meta.url),'utf8');
 assert.ok(source.includes("const output = liveTsOnly() ? 'ts'"));
 assert.ok(source.includes("allowed_output_formats: liveTsOnly() ? ['ts']"));
});
