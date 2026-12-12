import { defineConfig } from 'vite';
import { handleRoomRequest } from './server/handler.js';
import { createMemoryStore } from './server/store.js';

/**
 * Serves `/api/room` during `npm run dev` / `npm run preview` with an in-memory
 * store, so the shared wheel works locally exactly like on Vercel.
 */
function roomApiDevPlugin() {
  const store = createMemoryStore();

  const middleware = async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/api/room')) return next();
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const request = new Request(`http://${req.headers.host || 'localhost'}${req.url}`, {
        method: req.method,
        headers: { 'Content-Type': req.headers['content-type'] || 'application/json' },
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
      });
      const response = await handleRoomRequest(request, store);
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      next(error);
    }
  };

  return {
    name: 'room-api-dev',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  plugins: [roomApiDevPlugin()],
  server: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
  },
  preview: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
