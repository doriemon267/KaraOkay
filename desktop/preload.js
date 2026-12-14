/**
 * Minimal preload. The app is same-origin HTTP, so the renderer needs
 * almost nothing from the main process — just the public (LAN) URL for
 * display/debug. Everything authoritative stays on the server.
 */
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('karaokeDesktop', {
  publicUrl: process.env.PUBLIC_CLIENT_URL || '',
  port: Number(process.env.PORT || 5000),
});
