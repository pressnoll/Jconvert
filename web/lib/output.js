import { LIMITS, MiB } from './formats.js';
// Seekable, bounded storage for browsers without a disk picker. Header rewrites
// replace existing bytes instead of accumulating every historical write.
export class BoundedOutput {
  constructor(limit = LIMITS.bufferedOutputBytes) { this.limit=limit; this.blocks=new Map(); this.size=0; this.blockSize=MiB; }
  write({position, data}) {
    const end=position+data.byteLength;
    if(!Number.isSafeInteger(position)||position<0||end>this.limit) throw new Error('The output exceeds this browser’s 256 MiB download buffer. Use desktop Chrome or Edge with “Save directly to disk” for larger files.');
    for(let i=0;i<data.length;) {
      const index=Math.floor((position+i)/this.blockSize), offset=(position+i)%this.blockSize;
      let block=this.blocks.get(index); if(!block){block=new Uint8Array(this.blockSize);this.blocks.set(index,block);}
      const count=Math.min(data.length-i,this.blockSize-offset); block.set(data.subarray(i,i+count),offset);i+=count;
    }
    this.size=Math.max(this.size,end);
  }
  blob(type) { const parts=[];for(let i=0;i<Math.ceil(this.size/this.blockSize);i++){const length=Math.min(this.blockSize,this.size-i*this.blockSize);parts.push((this.blocks.get(i)||new Uint8Array(length)).subarray(0,length));}return new Blob(parts,{type}); }
}
