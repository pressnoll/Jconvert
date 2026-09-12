import { assertPixels } from './formats.js';
export async function imageDimensions(file) {
  const bytes=new Uint8Array(await file.slice(0,2*1024*1024).arrayBuffer());
  const view=new DataView(bytes.buffer), ascii=(p,n)=>String.fromCharCode(...bytes.subarray(p,p+n));
  let w,h;
  if(bytes.length>=24&&ascii(1,3)==='PNG'){w=view.getUint32(16);h=view.getUint32(20);}
  else if(bytes.length>=10&&ascii(0,3)==='GIF'){w=view.getUint16(6,true);h=view.getUint16(8,true);}
  else if(bytes.length>=26&&ascii(0,2)==='BM'){w=Math.abs(view.getInt32(18,true));h=Math.abs(view.getInt32(22,true));}
  else if(bytes.length>=30&&ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP') {
    const kind=ascii(12,4);
    if(kind==='VP8X'){w=1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16);h=1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16);}
    else if(kind==='VP8 '){w=view.getUint16(26,true)&0x3fff;h=view.getUint16(28,true)&0x3fff;}
    else if(kind==='VP8L'){const bits=view.getUint32(21,true);w=(bits&0x3fff)+1;h=((bits>>>14)&0x3fff)+1;}
  } else if(bytes[0]===0xff&&bytes[1]===0xd8) {
    let p=2;while(p+8<bytes.length){if(bytes[p++]!==0xff)break;while(bytes[p]===0xff)p++;const marker=bytes[p++];if(marker===0xda||marker===0xd9)break;const len=view.getUint16(p);if(len<2)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){h=view.getUint16(p+3);w=view.getUint16(p+5);break;}p+=len;}
  } else if(bytes.length>24&&ascii(4,4)==='ftyp') {
    // AVIF dimensions live in an ispe property. Reject files whose bounded header
    // cannot establish dimensions instead of allocating an unchecked canvas.
    for(let p=4;p+16<=bytes.length;p++)if(ascii(p,4)==='ispe'&&view.getUint32(p-4)>=20){w=view.getUint32(p+8);h=view.getUint32(p+12);break;}
  }
  if(!w||!h)throw new Error('Could not safely read the image dimensions. This image variant is not supported.');
  assertPixels(w,h);return {width:w,height:h};
}
export async function convertImage(file,options) {
  await imageDimensions(file);
  const bitmap=await createImageBitmap(file);
  try {
    assertPixels(bitmap.width,bitmap.height);
    const requested=Number(options.width)||bitmap.width;
    const width=Math.min(bitmap.width,Math.max(1,Math.round(requested))),height=Math.max(1,Math.round(bitmap.height*width/bitmap.width));
    assertPixels(width,height);const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d');
    if(options.format==='jpg'||options.format==='pdf'){ctx.fillStyle='#ffffff';ctx.fillRect(0,0,width,height);}
    ctx.drawImage(bitmap,0,0,width,height);
    if(options.format==='pdf') {
      const {jsPDF}=await import('jspdf');const pdf=new jsPDF({orientation:width>height?'landscape':'portrait',unit:'pt',format:'a4'});
      const png=new Uint8Array(await (await canvas.convertToBlob({type:'image/png'})).arrayBuffer());
      const pageW=pdf.internal.pageSize.getWidth(),pageH=pdf.internal.pageSize.getHeight(),ratio=Math.min((pageW-48)/width,(pageH-48)/height);
      pdf.addImage(png,'PNG',(pageW-width*ratio)/2,(pageH-height*ratio)/2,width*ratio,height*ratio);return pdf.output('blob');
    }
    const mime={png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[options.format];
    const blob=await canvas.convertToBlob({type:mime,quality:Number(options.quality||85)/100});
    if(blob.type!==mime)throw new Error('Your browser does not support encoding this image format.');
    return blob;
  } finally {bitmap.close();}
}
