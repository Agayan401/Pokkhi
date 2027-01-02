import factory from './avif_enc.js';
let encoder;
const MAX=8*1024*1024;
function stillAvif(a){if(a.length<16)return false;const v=new DataView(a.buffer,a.byteOffset,a.byteLength);let end=v.getUint32(0);if(end<16||end>Math.min(a.length,256)||String.fromCharCode(...a.subarray(4,8))!=='ftyp')return false;for(let i=8;i+4<=end;i+=4)if(i!==12&&String.fromCharCode(...a.subarray(i,i+4))==='avif')return true;return false;}
self.onmessage=async({data})=>{
 try{
   const a=new Uint8Array(data.buffer),original=stillAvif(a);let bitmap;
   try{bitmap=await createImageBitmap(new Blob([a],{type:original?'image/avif':data.type||'application/octet-stream'}));}catch{throw Error('This image cannot be decoded on this device. Try JPEG, PNG, WebP or a still AVIF. Some HEIC, TIFF and RAW files must be exported first.')}
   const ow=bitmap.width,oh=bitmap.height;
   if(original){bitmap.close();if(a.length>MAX||ow>10000||oh>10000||ow*oh>55e6)throw Error('Original AVIF exceeds the publishing limit (8 MB or 55 megapixels). Choose a smaller AVIF.');self.postMessage({buffer:a.buffer,width:ow,height:oh,original:true},[a.buffer]);return;}
   const ratio=Math.min(1,4800/Math.max(ow,oh)),width=Math.max(1,Math.round(ow*ratio)),height=Math.max(1,Math.round(oh*ratio));
   if(width*height>24e6){bitmap.close();throw Error('Image is too large. Choose a smaller file.')}
   const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0,width,height);bitmap.close();
   const pixels=ctx.getImageData(0,0,width,height).data;
   self.postMessage({progress:'Encoding AVIF…'});
   encoder ||= factory({locateFile:name=>new URL(name,import.meta.url).href});
   const m=await encoder;
   const options={quality:85,qualityAlpha:-1,denoiseLevel:0,tileColsLog2:0,tileRowsLog2:0,speed:6,subsample:1,chromaDeltaQ:false,sharpness:0,tune:0,enableSharpYUV:false,bitDepth:8,lossless:false};
   const out=m.encode(new Uint8Array(pixels.buffer),width,height,options);
   if(!out||out.byteLength>MAX)throw Error('Converted image exceeds 8 MB. Choose a smaller image.');
   const result=new Uint8Array(out).buffer;
   self.postMessage({buffer:result,width,height,original:false},[result]);
 }catch(err){self.postMessage({error:err.message||'Image conversion failed.'});}
};
