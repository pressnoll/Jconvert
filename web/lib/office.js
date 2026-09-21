// The office runtime is a classic worker with its own restricted CSP.
// Terminate it after each job to release its WASM heap and all document data.
export async function wordPdf(file, progress) {
  if (!self.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
    throw new Error('Layout-preserving Word conversion needs shared-memory support and the site’s isolation headers. Try an updated browser.');
  }
  progress('Loading the local office engine (about 236 MiB on first use)', null);
  const base = new URL('/office/2.7.2/', self.location.origin).href;
  const inputData = new Uint8Array(await file.arrayBuffer());
  const worker = new Worker(base + 'browser.worker.global.js');
  let timer;
  let stage = 'loading the engine';
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`The office engine timed out while ${stage}. Try a smaller document or a more capable device.`)), 180000);
      worker.onerror = () => reject(new Error('The local office engine stopped. Your browser may not have enough memory for this document.'));
      worker.onmessage = ({ data }) => {
        if (data.type === 'loaded') worker.postMessage({ type: 'init', id: 1,
          sofficeJs: base + 'soffice.js', sofficeWasm: base + 'soffice.wasm',
          sofficeData: base + 'soffice.data', sofficeWorkerJs: base + 'soffice.worker.js',
        });
        else if (data.type === 'ready' && data.id === 1) {
          stage = 'rendering the document';
          progress('Rendering document styles, tables, and images', null);
          worker.postMessage({ type: 'convert', id: 2, inputData, inputExt: 'docx', outputFormat: 'pdf', filterOptions: JSON.stringify({UseLosslessCompression:{type:'boolean',value:'true'},ReduceImageResolution:{type:'boolean',value:'false'}}) }, [inputData.buffer]);
        } else if (data.type === 'progress' && data.id === 2 && data.progress?.message) {
          stage = data.progress.message.toLowerCase();
          progress(data.progress.message, null);
        } else if (data.type === 'result') resolve(new Blob([data.data], { type: 'application/pdf' }));
        else if (data.type === 'error') reject(new Error('The office engine could not render this document. It may be damaged, password-protected, or unsupported.'));
      };
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}
