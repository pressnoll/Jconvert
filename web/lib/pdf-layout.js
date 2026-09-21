// Geometry helpers are independent of PDF.js and Word packaging so reconstruction
// can be tested against explicit reading-order and table expectations.
export const multiply = (a,b) => [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
export const point = (m,x,y) => [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
export const compact = text => text.normalize('NFKC').replace(/\s/g,'');
const near=(a,b,t=2)=>Math.abs(a-b)<=t;
const unique=values=>values.sort((a,b)=>a-b).filter((v,i,a)=>!i||!near(v,a[i-1]));

export function linesFromItems(items) {
  const lines=[];
  for(const item of [...items].sort((a,b)=>a.y-b.y||a.x-b.x)) {
    let line=lines.at(-1);
    if(!line || !near(line.y,item.y,Math.max(2,item.size*.2))) {
      line={kind:'text',y:item.y,top:item.top,bottom:item.bottom,items:[]};lines.push(line);
    }
    line.items.push(item);line.top=Math.min(line.top,item.top);line.bottom=Math.max(line.bottom,item.bottom);
  }
  const fragments=[];
  for(const line of lines) {
    let fragment;
    for(const item of line.items.sort((a,b)=>a.x-b.x)) {
      if(!fragment || item.x-fragment.right>Math.max(18,item.size*2.5)) {
        fragment={...line,items:[],x:item.x,right:item.x,size:item.size};fragments.push(fragment);
      }
      fragment.items.push(item);fragment.right=Math.max(fragment.right,item.x+item.width);fragment.size=Math.max(fragment.size,item.size);
    }
  }
  return fragments;
}

// Only infer tables from closed, repeated ruling lines. Whitespace columns alone
// are deliberately not evidence of a table. Merged/irregular cells fall back to text.
export function ruledTables(segments, items) {
  const horizontal=segments.filter(s=>near(s[1],s[3],.6)&&Math.abs(s[2]-s[0])>20).map(s=>({y:(s[1]+s[3])/2,left:Math.min(s[0],s[2]),right:Math.max(s[0],s[2])}));
  const vertical=segments.filter(s=>near(s[0],s[2],.6)&&Math.abs(s[3]-s[1])>8).map(s=>({x:(s[0]+s[2])/2,top:Math.min(s[1],s[3]),bottom:Math.max(s[1],s[3])}));
  // Coalesce adjacent cell edges into a full row boundary.
  const merged=[];
  for(const h of horizontal.sort((a,b)=>a.y-b.y||a.left-b.left)) {
    const previous=merged.at(-1);
    if(previous&&near(previous.y,h.y)&&h.left<=previous.right+2)previous.right=Math.max(previous.right,h.right);
    else merged.push({...h});
  }
  const groups=[];
  for(const h of merged) {
    let group=groups.find(g=>near(g[0].left,h.left)&&near(g[0].right,h.right));
    if(!group){group=[];groups.push(group);}group.push(h);
  }
  const covers=(x,top,bottom)=>{let end=top;for(const span of vertical.filter(v=>near(v.x,x)).sort((a,b)=>a.top-b.top)){if(span.top>end+2)break;if(span.bottom>=end)end=span.bottom;}return end>=bottom-2;};
  const connected=[];
  for(const group of groups){let run=[];for(const line of group.sort((a,b)=>a.y-b.y)){const last=run.at(-1);if(last&&(!covers(line.left,last.y,line.y)||!covers(line.right,last.y,line.y))){connected.push(run);run=[];}run.push(line);}connected.push(run);}
  const tables=[];const assigned=new Set();
  for(const group of connected) {
    const ys=unique(group.map(h=>h.y));if(ys.length<2)continue;
    const {left,right}=group[0],top=ys[0],bottom=ys.at(-1);
    const xs=unique(vertical.filter(v=>v.x>=left-2&&v.x<=right+2&&v.bottom>=top&&v.top<=bottom).map(v=>v.x)).filter(x=>covers(x,top,bottom));
    if(xs.length<3||xs.length>21||ys.length>201||!near(xs[0],left)||!near(xs.at(-1),right))continue;
    const inside=items.filter(i=>!assigned.has(i)&&i.x>=left-2&&i.x+i.width<=right+2&&i.y>top&&i.y<bottom);
    if(inside.length<2)continue;
    const rows=ys.slice(0,-1).map(()=>xs.slice(0,-1).map(()=>[]));
    let valid=true;
    for(const item of inside){const r=ys.findIndex((y,index)=>item.y>y&&item.y<ys[index+1]);const c=xs.findIndex((x,index)=>item.x>=x-2&&item.x+item.width<=xs[index+1]+2);if(r<0||c<0){valid=false;break;}rows[r][c].push(item);}
    if(!valid)continue;
    inside.forEach(i=>assigned.add(i));tables.push({kind:'table',x:left,right,top,bottom,ys,xs,rows});
  }
  return {tables,remaining:items.filter(i=>!assigned.has(i))};
}

export function readingOrder(blocks,width) {
  const sorted=[...blocks].sort((a,b)=>a.top-b.top||a.x-b.x);
  // A central gutter with several text lines on both sides is a two-column band.
  // Full-width blocks delimit bands, keeping headings above the columns they span.
  const candidates=[.4,.45,.5,.55,.6].map(f=>width*f);
  let split=null,best=0;
  for(const x of candidates){const left=blocks.filter(b=>b.kind==='text'&&b.right<x-8).length,right=blocks.filter(b=>b.kind==='text'&&b.x>x+8).length;const crossing=blocks.filter(b=>b.kind==='text'&&b.x<x&&b.right>x).length;const score=Math.min(left,right)-crossing*2;if(left>=3&&right>=3&&score>best){best=score;split=x;}}
  if(split===null)return sorted;
  const output=[];let band=[];
  const flush=()=>{
    const left=band.filter(b=>b.right<split).sort((a,b)=>a.top-b.top),right=band.filter(b=>b.right>=split).sort((a,b)=>a.top-b.top);
    if(left.length&&right.length)output.push({kind:'columns',columns:[left,right],x:Math.min(...left.map(b=>b.x)),right:Math.max(...right.map(b=>b.right)),top:Math.min(...band.map(b=>b.top)),bottom:Math.max(...band.map(b=>b.bottom)),split});
    else output.push(...band);
    band=[];
  };
  for(const block of sorted){if(block.x<split&&block.right>split){flush();output.push(block);}else band.push(block);}flush();return output;
}

export function paragraphGroups(blocks) {
  const groups=[];
  for(const block of blocks){const previous=groups.at(-1),last=previous?.lines?.at(-1);const list=/^\s*(?:[•●▪‣-]|\d+[.)])\s/.test(block.items?.map(i=>i.str).join('')||'');
    const join=last&&block.kind==='text'&&!list&&!previous.list&&near(last.x,block.x,3)&&near(last.size,block.size,1)&&block.y>last.y&&block.y-last.y<=last.size*1.65&&block.top>=last.top&&!(last.items.every(i=>i.bold)&&!block.items.every(i=>i.bold));
    if(join){previous.lines.push(block);previous.bottom=block.bottom;previous.right=Math.max(previous.right,block.right);}
    else if(block.kind==='text')groups.push({...block,lines:[block],list});
    else groups.push(block);
  }
  return groups;
}
