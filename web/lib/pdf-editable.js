import { LIMITS, assertPixels } from './formats.js';
import { multiply, point, compact, linesFromItems, ruledTables, readingOrder, paragraphGroups } from './pdf-layout.js';

const identity=[1,0,0,1,0,0];
const twips=value=>Math.round(value*20);
const bounds=(matrix,box)=>{const corners=[[box[0],box[1]],[box[2],box[1]],[box[0],box[3]],[box[2],box[3]]].map(([x,y])=>point(matrix,x,y));return {x:Math.min(...corners.map(p=>p[0])),right:Math.max(...corners.map(p=>p[0])),top:Math.min(...corners.map(p=>p[1])),bottom:Math.max(...corners.map(p=>p[1]))};};

function graphics(list,viewport,OPS) {
  let state={matrix:identity,color:'000000'};const stack=[],segments=[],images=[],colors=[],fills=[];let painted='',hasArtwork=false,pathCoordinates=0;
  const textOps=new Set([OPS.showText,OPS.showSpacedText,OPS.nextLineShowText,OPS.nextLineSetSpacingShowText]);
  for(let i=0;i<list.fnArray.length;i++) {
    const op=list.fnArray[i],args=list.argsArray[i],matrix=multiply(viewport.transform,state.matrix);
    if(op===OPS.save||op===OPS.paintFormXObjectBegin){stack.push({...state});if(op===OPS.paintFormXObjectBegin&&args[0])state.matrix=multiply(state.matrix,args[0]);}
    else if(op===OPS.restore||op===OPS.paintFormXObjectEnd)state=stack.pop()||state;
    else if(op===OPS.transform)state.matrix=multiply(state.matrix,args);
    else if(op===OPS.setFillRGBColor&&typeof args[0]==='string')state.color=args[0].replace('#','').toUpperCase();
    else if(textOps.has(op)) {
      const glyphs=args.find(Array.isArray)||[];
      const str=compact(glyphs.map(g=>typeof g==='object'&&g?g.unicode||'':'').join(''));
      colors.push({start:painted.length,end:painted.length+str.length,color:state.color});painted+=str;
    } else if(op===OPS.constructPath && args[1]?.[0] instanceof Float32Array) {
      hasArtwork=true;pathCoordinates+=args[1][0].length;
      if(pathCoordinates>100000)throw new Error('This page contains too much vector artwork for editable conversion.');
      if([OPS.fill,OPS.eoFill,OPS.fillStroke,OPS.eoFillStroke].includes(args[0])&&args[2])fills.push({...bounds(matrix,args[2]),color:state.color});
      // PDF.js 6 DrawOPS: move=0, line=1, cubic=2, quadratic=3, close=4.
      // This adapter is intentionally pinned to our PDF.js version and tested with real PDFs.
      const path=args[1][0];let last=null,start=null;
      const add=(a,b)=>{if(a&&b)segments.push([...point(matrix,...a),...point(matrix,...b)]);};
      for(let n=0;n<path.length;){const command=path[n++];if(command===0){last=[path[n++],path[n++]];start=last;}else if(command===1){const next=[path[n++],path[n++]];add(last,next);last=next;}else if(command===4){add(last,start);last=start;}else if(command===2){n+=4;last=[path[n++],path[n++]];}else if(command===3){n+=2;last=[path[n++],path[n++]];}else break;}
    } else if([OPS.paintImageXObject,OPS.paintInlineImageXObject,OPS.paintImageMaskXObject].includes(op)) {
      const box=bounds(matrix,[0,0,1,1]);if(box.right-box.x>3&&box.bottom-box.top>3)images.push({...box,kind:'image'});
    }
  }
  if(segments.length>5000)throw new Error('This page contains too many drawing lines for editable conversion.');
  return {segments,images,painted,colors,textOps,hasArtwork,fills};
}

function textItems(content,page,viewport,paint) {
  let cursor=0,colorIndex=0;
  return content.items.filter(item=>item.str?.trim()).map(item=>{
    const transform=multiply(viewport.transform,item.transform),size=Math.hypot(transform[2],transform[3]);
    if(Math.abs(transform[1])>.1*size||transform[0]<0||item.dir==='ttb')throw new Error('Editable Word conversion does not yet support rotated or vertical text. Choose a PDF with horizontal text, or export plain text.');
    if(item.dir==='rtl')throw new Error('Formatted Word reconstruction does not yet support right-to-left text reliably. Choose Plain text output to retain the text.');
    const style=content.styles[item.fontName]||{};
    let font;try{font=page.commonObjs.get(item.fontName);}catch{}
    const name=(font?.name||style.fontFamily||'Arial').replace(/^[A-Z]{6}\+/,'');
    const normalized=compact(item.str),offset=paint.painted.indexOf(normalized,cursor);
    let color='000000';const runs=[];
    if(offset>=0){
      let position=offset;
      for(const char of item.str){
        while(colorIndex<paint.colors.length-1&&paint.colors[colorIndex].end<=position)colorIndex++;
        color=paint.colors[colorIndex]?.color||'000000';
        if(runs.at(-1)?.color===color)runs.at(-1).text+=char;else runs.push({text:char,color});
        position+=compact(char).length;
      }
      cursor=offset+normalized.length;
    }else runs.push({text:item.str,color});
    const family=/courier|mono/i.test(name)?'Courier New':/times|serif/i.test(name)&&!/sans/i.test(name)?'Times New Roman':/helvetica|arial|sans/i.test(name)?'Arial':name.replace(/[-,](Bold|Italic|Oblique|Regular).*$/i,'');
    return {...item,runs,x:transform[4],y:transform[5],top:transform[5]-size*(style.ascent||.8),bottom:transform[5]+size*Math.abs(style.descent||.2),width:item.width*viewport.scale,size:Math.max(1,size),font:family,bold:Boolean(font?.bold)||/bold|black|heavy|demi/i.test(name),italics:Boolean(font?.italic)||/italic|oblique/i.test(name),color};
  });
}

function wordParagraphs(blocks,docx,left,right) {
  const {Paragraph,TextRun,AlignmentType}=docx;
  return paragraphGroups(blocks).map(block=>{
    const children=[];
    for(const [lineIndex,line] of block.lines.entries()){
      if(lineIndex)children.push(new TextRun(' '));
      let previous;
      for(const item of line.items){const gap=previous?item.x-(previous.x+previous.width):0;const prefix=previous&&gap>item.size*.12&&!/\s$/.test(previous.str)&&!/^\s/.test(item.str)?' ':'';
        for(const [runIndex,run] of item.runs.entries())children.push(new TextRun({text:(runIndex===0?prefix:'')+run.text,font:item.font,size:Math.round(item.size*2),bold:item.bold,italics:item.italics,color:run.color,rightToLeft:item.dir==='rtl'}));previous=item;}
    }
    const centered=Math.abs((block.x+block.right)/2-(left+right)/2)<5&&block.right-block.x<(right-left)*.85;
    const alignedRight=!centered&&Math.abs(block.right-right)<4&&block.x-left>30;
    const alignment=centered?AlignmentType.CENTER:alignedRight?AlignmentType.RIGHT:AlignmentType.LEFT;
    const lineGap=block.lines.length>1?block.lines[1].y-block.lines[0].y:block.size*1.15;
    return new Paragraph({alignment,bidi:block.items[0]?.dir==='rtl',indent:alignment===AlignmentType.LEFT?{left:twips(Math.max(0,block.x-left))}:undefined,spacing:{before:0,after:0,line:twips(Math.max(block.size*1.05,lineGap)),lineRule:'atLeast'},keepNext:block.items.every(i=>i.bold)&&block.lines.length===1,children});
  });
}

export async function pdfEditableWord(pdf,progress) {
  const [docx,{OPS}]=await Promise.all([import('docx'),import('pdfjs-dist')]);
  const {Document,Packer,Paragraph,ImageRun,Table,TableRow,TableCell,WidthType,TableLayoutType,SectionType,PageOrientation,BorderStyle,HeightRule}=docx;
  const sections=[];let characters=0,imageBytes=0;
  for(let number=1;number<=pdf.numPages;number++) {
    progress(`Rebuilding editable page ${number} of ${pdf.numPages}`,(number-1)/pdf.numPages);
    const page=await pdf.getPage(number);let canvas;
    try{
      const viewport=page.getViewport({scale:1});
      if(Math.max(viewport.width,viewport.height)>1584)throw new Error('This PDF exceeds Word’s 22-inch page limit.');
      const [content,list]=await Promise.all([page.getTextContent(),page.getOperatorList()]);
      if(list.fnArray.length>200000)throw new Error('This page is too complex for editable conversion. Split or simplify the PDF.');
      if(content.items.length>20000)throw new Error('This page has too many text fragments for editable conversion.');
      characters+=content.items.reduce((sum,item)=>sum+(item.str?.length||0),0);
      if(characters>LIMITS.transcriptCharacters)throw new Error('This document exceeds the 2-million-character conversion limit.');
      const paint=graphics(list,viewport,OPS),items=textItems(content,page,viewport,paint);
      if(!items.length&&(paint.images.length||paint.hasArtwork))throw new Error(`Page ${number} has no extractable text and may be scanned. Editable conversion needs a text-based PDF; OCR is not included yet.`);
      if(paint.images.some(box=>(box.right-box.x)*(box.bottom-box.top)>viewport.width*viewport.height*.75))throw new Error(`Page ${number} uses a full-page image behind its text. Editable reconstruction cannot separate this safely yet. Choose Plain text or Page images output.`);
      const {tables,remaining}=ruledTables(paint.segments,items);
      const imageBlocks=paint.images.filter((box,index,all)=>!all.slice(0,index).some(b=>Math.abs(b.x-box.x)<1&&Math.abs(b.top-box.top)<1&&Math.abs(b.right-box.right)<1&&Math.abs(b.bottom-box.bottom)<1));
      if(imageBlocks.length>200)throw new Error('This page contains too many images for editable conversion.');
      if(imageBlocks.length){
        const renderViewport=page.getViewport({scale:1.5});assertPixels(Math.ceil(renderViewport.width),Math.ceil(renderViewport.height));
        canvas=new OffscreenCanvas(Math.ceil(renderViewport.width),Math.ceil(renderViewport.height));
        await page.render({canvasContext:canvas.getContext('2d'),viewport:renderViewport,background:'white',operationsFilter:index=>!paint.textOps.has(list.fnArray[index])}).promise;
        for(const box of imageBlocks){
          box.x=Math.max(0,box.x);box.top=Math.max(0,box.top);box.right=Math.min(viewport.width,box.right);box.bottom=Math.min(viewport.height,box.bottom);
          const width=Math.ceil((box.right-box.x)*1.5),height=Math.ceil((box.bottom-box.top)*1.5);if(width<1||height<1)continue;
          const crop=new OffscreenCanvas(width,height);
          try{crop.getContext('2d').drawImage(canvas,box.x*1.5,box.top*1.5,width,height,0,0,width,height);const blob=await crop.convertToBlob({type:'image/png'});imageBytes+=blob.size;if(imageBytes>128*1024*1024)throw new Error('Document images exceed the 128 MiB conversion budget.');box.data=new Uint8Array(await blob.arrayBuffer());}finally{crop.width=crop.height=0;}
        }
      }
      const blocks=readingOrder([...linesFromItems(remaining),...tables,...imageBlocks.filter(b=>b.data)],viewport.width);
      const left=blocks.length?Math.max(0,Math.min(54,...blocks.map(b=>b.x))):54;
      const right=viewport.width-(blocks.length?Math.max(0,Math.min(54,...blocks.map(b=>viewport.width-b.right))):54);
      const top=blocks.length?Math.max(0,Math.min(72,...blocks.map(b=>b.top))):54;
      function buildChildren(blocks,left,right,top){
      const children=[];let previousBottom=top,textBatch=[];
      const spacer=height=>new Paragraph({spacing:{before:0,after:0,line:twips(height),lineRule:'exact'},children:[]});
      const flush=()=>{if(!textBatch.length)return;for(const group of paragraphGroups(textBatch)){const paragraph=wordParagraphs(group.lines,docx,left,right)[0];children.push(paragraph);previousBottom=group.bottom;}textBatch=[];};
      for(const block of blocks){
        if(block.kind==='text'){
          // Separate actual paragraph gaps, while allowing wrapped lines to reflow.
          const last=textBatch.at(-1);if(last&&(block.y<last.y||block.top-last.bottom>block.size*.55||Math.abs(block.x-last.x)>3)){flush();}
          if(!textBatch.length&&block.top-previousBottom>3)children.push(spacer(block.top-previousBottom));
          textBatch.push(block);continue;
        }
        flush();
        if(block.top-previousBottom>3)children.push(spacer(block.top-previousBottom));
        if(block.kind==='columns'){
          const border={style:BorderStyle.NONE,size:0,color:'FFFFFF'};
          const gutter=12,edges=[left,block.split,right];
          children.push(new Table({width:{size:twips(right-left),type:WidthType.DXA},layout:TableLayoutType.FIXED,columnWidths:[twips(block.split-left),twips(right-block.split)],borders:{top:border,bottom:border,left:border,right:border,insideHorizontal:border,insideVertical:border},rows:[new TableRow({children:block.columns.map((column,index)=>new TableCell({margins:{top:0,bottom:0,left:0,right:twips(index===0?gutter:0)},children:buildChildren(column,edges[index],edges[index+1]-(index===0?gutter:0),block.top)}))})]}));
        }else if(block.kind==='table'){
          const border={style:BorderStyle.SINGLE,size:4,color:'000000'};
          children.push(new Table({width:{size:twips(block.right-block.x),type:WidthType.DXA},indent:{size:twips(Math.max(0,block.x-left)),type:WidthType.DXA},layout:TableLayoutType.FIXED,columnWidths:block.xs.slice(1).map((x,i)=>twips(x-block.xs[i])),borders:{top:border,bottom:border,left:border,right:border,insideHorizontal:border,insideVertical:border},rows:block.rows.map((row,r)=>new TableRow({cantSplit:true,height:{value:twips(block.ys[r+1]-block.ys[r]),rule:HeightRule.ATLEAST},children:row.map((cell,c)=>{
            const fill=paint.fills.findLast(f=>f.x<=block.xs[c]+2&&f.right>=block.xs[c+1]-2&&f.top<=block.ys[r]+2&&f.bottom>=block.ys[r+1]-2);
            return new TableCell({width:{size:twips(block.xs[c+1]-block.xs[c]),type:WidthType.DXA},shading:fill?{fill:fill.color}:undefined,margins:{top:40,bottom:40,left:60,right:60},children:cell.length?wordParagraphs(linesFromItems(cell),docx,block.xs[c]+3,block.xs[c+1]-3):[new Paragraph('')]});
          })}))}));
        }else children.push(new Paragraph({indent:{left:twips(Math.max(0,block.x-left))},spacing:{before:0,after:0},children:[new ImageRun({type:'png',data:block.data,transformation:{width:(block.right-block.x)*4/3,height:(block.bottom-block.top)*4/3},altText:{title:'Image from PDF',description:'Original document image',name:`Page ${number} image`}})]}));
        previousBottom=block.bottom;
      }
      flush();
      return children.length?children:[new Paragraph('')];
      }
      const children=buildChildren(blocks,left,right,top);
      sections.push({properties:{type:SectionType.NEXT_PAGE,page:{size:{width:twips(Math.min(viewport.width,viewport.height)),height:twips(Math.max(viewport.width,viewport.height)),orientation:viewport.width>viewport.height?PageOrientation.LANDSCAPE:PageOrientation.PORTRAIT},margin:{left:twips(left),right:twips(viewport.width-right),top:twips(top),bottom:240,header:0,footer:0}}},children:children.length?children:[new Paragraph('')]});
    }finally{if(canvas)canvas.width=canvas.height=0;page.cleanup();}
  }
  progress('Packaging editable Word document',null);
  return Packer.toBlob(new Document({sections}));
}
