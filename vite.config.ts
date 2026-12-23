import { defineConfig } from 'vite';

// Relative base: the same build works at /WorldForge/ on Pages and at / locally.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0 },
  worker: { format: 'es' },
});
