import test from 'node:test';
import assert from 'node:assert/strict';
import {linesFromItems,ruledTables,readingOrder,paragraphGroups} from '../../web/lib/pdf-layout.js';
const item=(str,x,y,width=40)=>({str,x,y,width,top:y-9,bottom:y+2,size:11,bold:false});
test('reconstructs wrapped paragraphs without combining a heading or list items',()=>{
  const items=[{...item('Heading',40,30),size:20,bold:true},item('First line',40,60),item('second line',40,74),item('1. First item',40,100),item('2. Second item',40,114)];
  const paragraphs=paragraphGroups(linesFromItems(items));
  assert.equal(paragraphs.length,4);assert.equal(paragraphs[1].lines.length,2);assert.equal(paragraphs[2].lines.length,1);
});
test('separate columns retain separate editable containers and left-first reading order',()=>{
  const items=[];for(let n=0;n<4;n++)items.push(item('L'+n,40,60+n*14),item('R'+n,330,60+n*14));
  const blocks=readingOrder(linesFromItems(items),600);
  assert.equal(blocks.length,1);assert.equal(blocks[0].kind,'columns');
  assert.deepEqual(blocks[0].columns.map(col=>col.map(b=>b.items[0].str)),[['L0','L1','L2','L3'],['R0','R1','R2','R3']]);
});
test('closed grid produces table cells; separate tables sharing widths stay separate',()=>{
  const segments=[],items=[];
  for(const top of [50,200]){
    for(const y of [top,top+30,top+60])segments.push([40,y,140,y],[140,y,240,y]);
    for(const x of [40,140,240])segments.push([x,top,x,top+60]);
    items.push(item('A',45,top+20),item('B',145,top+20),item('C',45,top+50),item('D',145,top+50));
  }
  items.push(item('Outside',40,300));
  const result=ruledTables(segments,items);
  assert.equal(result.tables.length,2);assert.deepEqual(result.tables[0].rows.map(row=>row.map(cell=>cell[0].str)),[['A','B'],['C','D']]);
  assert.deepEqual(result.remaining.map(i=>i.str),['Outside']);
  assert.equal(ruledTables([],items).tables.length,0);
});
test('merged cells crossing internal ruling are not silently assigned to a wrong column',()=>{
  const segments=[[40,50,240,50],[40,80,240,80],[40,110,240,110],[40,50,40,110],[140,50,140,110],[240,50,240,110]];
  const items=[item('Spanning heading',45,70,180),item('A',45,100),item('B',145,100)];
  const result=ruledTables(segments,items);assert.equal(result.tables.length,0);assert.equal(result.remaining.length,3);
});
