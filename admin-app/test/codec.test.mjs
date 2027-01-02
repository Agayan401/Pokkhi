import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import factory from '../assets/codec/avif_enc.js';
import {inspectAvif} from '../worker.mjs';
test('actual pinned WASM encoder creates a valid still AVIF',async()=>{
 const bin=fs.readFileSync(new URL('../assets/codec/avif_enc.wasm',import.meta.url));
 const m=await factory({instantiateWasm:(info,receive)=>WebAssembly.instantiate(bin,info).then(({instance,module})=>receive(instance,module))});
 const pixels=new Uint8Array(320*200*4).fill(255);
 const out=m.encode(pixels,320,200,{quality:85,qualityAlpha:-1,denoiseLevel:0,tileColsLog2:0,tileRowsLog2:0,speed:6,subsample:1,chromaDeltaQ:false,sharpness:0,tune:0,enableSharpYUV:false,bitDepth:8,lossless:false});
 const info=inspectAvif(new Uint8Array(out));assert.equal(info.width,320);assert.equal(info.height,200);
});
