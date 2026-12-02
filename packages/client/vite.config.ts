import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const server = process.env.TABLETOP_SERVER ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves the site from /<repo>/; BASE_PATH is set by the deploy workflow.
  base: process.env.BASE_PATH ?? '/',
  server: {
    port: 5173,
    proxy: {
      '/api': server,
      '/ws': { target: server.replace(/^http/, 'ws'), ws: true },
    },
  },
});
