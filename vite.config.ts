import type { Server as HttpServer } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { attachMultiplayerWebSocket } from './server/wsBridge';

function splendorMultiplayerPlugin(): Plugin {
  return {
    name: 'splendor-multiplayer-ws',
    configureServer(server) {
      attachMultiplayerWebSocket(server.httpServer as HttpServer | null, '/ws');
    },
    configurePreviewServer(server) {
      attachMultiplayerWebSocket(server.httpServer as HttpServer | null, '/ws');
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), splendorMultiplayerPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});
