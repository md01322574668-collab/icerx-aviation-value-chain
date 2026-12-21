import { defineConfig } from 'vite';

// Compose/native keeps a same-origin Agent. Static project sites can set a base path and use replay only.
const proxy = {
  '^/api/archive(?:/diff)?(?:\\?|$)': {
    target: 'http://127.0.0.1:8000',
    rewrite: path => path.replace('/api/archive','/v1/snapshots'),
  },
  '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
};
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  server: { proxy },
  preview: { proxy },
});
