import { defineConfig } from 'vite';

// Servidor PartyKit local (`npm run dev:party`).
const PARTYKIT_DEV_TARGET = 'http://localhost:1999';

// Reenvía `/ws/*` al servidor PartyKit para que la sincronización viaje por el
// mismo origen (y por el mismo túnel) que la app. Así, dentro de Discord,
// `/.proxy/ws/parties/main/<sala>` → túnel → Vite → PartyKit funciona con un
// solo URL Mapping (`/`).
const partyProxy = {
  '^/ws/': {
    target: PARTYKIT_DEV_TARGET,
    ws: true,
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/ws/, ''),
  },
};

export default defineConfig({
  server: {
    allowedHosts: true,
    proxy: partyProxy,
  },
  preview: {
    allowedHosts: true,
    proxy: partyProxy,
  },
});
