import {mkdir,cp,copyFile,readdir} from 'node:fs/promises';
import path from 'node:path';
const root=process.cwd(),assets=path.join(root,'web/public');
await mkdir(path.join(assets,'onnx'),{recursive:true});
for(const name of await readdir(path.join(root,'node_modules/onnxruntime-web/dist'))){if(/^ort-wasm.*\.(wasm|mjs)$/.test(name))await copyFile(path.join(root,'node_modules/onnxruntime-web/dist',name),path.join(assets,'onnx',name));}
for(const name of ['cmaps','standard_fonts','wasm'])await cp(path.join(root,'node_modules/pdfjs-dist',name),path.join(assets,'pdf',name),{recursive:true});
await mkdir(path.join(assets,'licenses'),{recursive:true});
for(const name of ['mediabunny','@mediabunny/mp3-encoder','@huggingface/transformers','onnxruntime-web','pdfjs-dist','jspdf','docx','mammoth','fflate']){
 const folder=path.join(root,'node_modules',name);for(const file of await readdir(folder)){if(/^licen[sc]e|^copying|^notice/i.test(file))try{await copyFile(path.join(folder,file),path.join(assets,'licenses',name.replaceAll('/','-')+'-'+file));}catch{}}
}
// Include the encoder's corresponding bridge source and rebuild instructions.
await cp(path.join(root,'node_modules/@mediabunny/mp3-encoder/src'),path.join(assets,'licenses/mp3-encoder-source/src'),{recursive:true});
await copyFile(path.join(root,'node_modules/@mediabunny/mp3-encoder/README.md'),path.join(assets,'licenses/mp3-encoder-source/README.md'));
// Preserve available notices for transitive packages as well as direct imports.
const {readFile,writeFile}=await import('node:fs/promises');
const lock=JSON.parse(await readFile(path.join(root,'package-lock.json'),'utf8'));
const inventory=[];
for(const [relative,metadata] of Object.entries(lock.packages||{})){
 if(!relative||!relative.startsWith('node_modules/'))continue;
 const directory=path.join(root,relative),label=relative.replaceAll('node_modules/','').replaceAll('/','-');
 let files;try{files=await readdir(directory);}catch{continue;}
 inventory.push(`${relative}: ${metadata.version||''} — ${metadata.license||'see package notice'}`);
 for(const file of files)if(/^(licen[sc]e|copying|notice)/i.test(file))try{await copyFile(path.join(directory,file),path.join(assets,'licenses',label+'-'+file));}catch{}
}
await writeFile(path.join(assets,'licenses/dependency-inventory.txt'),inventory.join('\n')+'\n');
