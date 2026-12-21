import { defineConfig } from 'vite';

// The Node service validates browser Origin against the incoming host.
const proxy = { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } };
export default defineConfig({ server: { proxy }, preview: { proxy } });
