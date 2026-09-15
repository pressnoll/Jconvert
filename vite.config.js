import { defineConfig } from 'vite';
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
export default defineConfig({ root: 'web', server:{headers}, preview:{headers}, build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' }, worker: { format: 'es' } });
