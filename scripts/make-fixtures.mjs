import {mkdir,writeFile} from 'node:fs/promises';
import {Document,Paragraph,Packer} from 'docx';
import {jsPDF} from 'jspdf';
await mkdir('tests/fixtures',{recursive:true});
await writeFile('tests/fixtures/sample.docx',await Packer.toBuffer(new Document({sections:[{children:[new Paragraph('JaiConvert browser test. A private document with useful text.')]}]})));
const pdf=new jsPDF();pdf.text('JaiConvert browser test. Page one.',20,20);pdf.addPage();pdf.text('Second page text.',20,20);await writeFile('tests/fixtures/sample.pdf',new Uint8Array(pdf.output('arraybuffer')));
await writeFile('tests/fixtures/sample.txt','A private document.\nUnicode: café, Ω, Ж.');
await writeFile('tests/fixtures/sample.csv','name,notes\r\nAda,"a, b"\r\n');
await writeFile('tests/fixtures/sample.json',JSON.stringify([{name:'Ada',notes:'a, b'}]));
