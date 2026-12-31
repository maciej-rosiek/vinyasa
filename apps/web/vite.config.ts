import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

const API_SERVER = 'http://127.0.0.1:4800';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 4810,
    proxy: {
      '/api': { target: API_SERVER, ws: true },
      '/oauth': API_SERVER,
      '/mcp': API_SERVER,
      '/.well-known': API_SERVER,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 700,
  },
});
