import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/** Builds the in-browser demo API as one script for pages outside the web app (the phone app). */
export default defineConfig({
  build: {
    outDir: 'dist-demo-api',
    emptyOutDir: true,
    lib: { entry: fileURLToPath(new URL('./src/demo/standalone.ts', import.meta.url)), name: 'khattDemoApi', formats: ['iife'], fileName: () => 'demo-api.js' },
  },
});
