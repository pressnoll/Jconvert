/** RFC 4180-style parsing with limits and explicit data-loss checks. */
export function parseCsv(text) {
  text=text.replace(/^\uFEFF/,'');
  const rows=[]; let row=[],field='',quoted=false,afterQuote=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(quoted) { if(c==='"') {if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;afterQuote=true;}} else field+=c; }
    else if(c===',' || c==='\n' || c==='\r') {
      row.push(field);field='';afterQuote=false;
      if(c!==',') {rows.push(row);row=[];if(c==='\r'&&text[i+1]==='\n')i++;}
    } else if(c==='"' && !field && !afterQuote) quoted=true;
    else {if(afterQuote)throw new Error('Unexpected characters after a quoted CSV field.');field+=c;}
  }
  if(quoted) throw new Error('The CSV contains an unclosed quoted field.');
  if(field || row.length || afterQuote) {row.push(field);rows.push(row);}
  if(!rows.length) throw new Error('The CSV is empty.');
  rows[0][0]=rows[0][0].replace(/^\uFEFF/,'');
  const headers=rows.shift();
  if(headers.some(h=>!h) || new Set(headers).size!==headers.length) throw new Error('CSV headers must be nonempty and unique.');
  return rows.map((cells,index)=>{if(cells.length!==headers.length)throw new Error(`CSV row ${index+2} has a different number of columns.`);return Object.fromEntries(headers.map((h,i)=>[h,cells[i]]));});
}
export function toCsv(value) {
  if(!Array.isArray(value)||!value.length||value.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw new Error('Choose a nonempty JSON array of objects for CSV conversion.');
  const keys=[...new Set(value.flatMap(row=>Object.keys(row)))];
  if(!keys.length)throw new Error('The JSON objects have no columns.');
  const quote=v=>{if(v!==null&&typeof v==='object')throw new Error('Nested JSON values cannot be represented as a flat CSV.');let s=v==null?'':String(v);if(typeof v==='string'&&/^(?:\s*[=+\-@]|[\t\r])/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  return [keys.map(quote).join(','),...value.map(row=>keys.map(k=>quote(Object.hasOwn(row,k)?row[k]:null)).join(','))].join('\r\n');
}
