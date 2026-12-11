import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backend = process.env.BACKEND_URL ?? 'http://localhost:8000';
const novnc = process.env.NOVNC_URL ?? 'http://localhost:6080';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    host: true,
    proxy: {
      '/ws': { target: backend.replace(/^http/, 'ws'), ws: true },
      '/api': backend,
      '/novnc': { target: novnc, ws: true, rewrite: (path) => path.replace(/^\/novnc/, '') },
    },
  },
});
