import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The dev server proxies /api and /socket.io to the Express backend so a phone
 * on the same Wi-Fi talks to one origin — which is what makes the QR code work
 * without a per-device configuration step.
 */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true, // listen on 0.0.0.0 so the LAN IP is reachable from phones
    proxy: {
      '/api': {
        target: 'http://172.16.11.93:5000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://172.16.11.93:5000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://172.16.11.93:5000',
        ws: true,
        changeOrigin: true,
        // rewriteWsOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        // The MIDI synth and the YouTube player are both heavy and rarely used
        // together, so they stay in their own chunks.
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          mui: ['@mui/material', '@mui/icons-material'],
          midi: ['spessasynth_lib'],
          player: ['react-youtube'],
        },
      },
    },
  },
});
