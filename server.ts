import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { isTrustedClientOrigin } from './server/auth.ts';
import { initDatabase } from './server/db.ts';
import { startNodeHealthMonitor } from './server/nodes.ts';
import { registerApiRoutes } from './server/routes.ts';
import { setupWebSocketHub } from './server/ws.ts';

function resolveStaticDistDir(): string | null {
  const execDir = path.dirname(process.execPath);
  const candidates = [
    path.resolve(process.cwd(), 'dist'),
    path.join(execDir, 'dist'),
    path.join(execDir, '..', 'dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

async function startServer() {
  initDatabase();

  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Origin-checked CORS for Capacitor mobile controller & Electron desktop wrapper (never wildcard '*')
  app.use((req, res, next) => {
    const origin = String(req.headers.origin || '');
    if (origin && isTrustedClientOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Node-Authorization, X-Target-Dir, X-Filename, X-Source',
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  registerApiRoutes(app);
  startNodeHealthMonitor();

  const server = http.createServer(app);
  setupWebSocketHub(server);

  const isHeadless = process.argv.includes('--headless') || process.env.NEXUS_HEADLESS === '1';
  const isBunCompiled = Boolean(
    (process.versions as Record<string, string | undefined>).bun &&
      (import.meta.url.includes('$bunfs') || process.execPath.toLowerCase().endsWith('.exe')),
  );
  const isProd = process.env.NODE_ENV === 'production' || isBunCompiled || isHeadless;

  if (!isProd) {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = (await import(vitePkg)) as typeof import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = isHeadless ? null : resolveStaticDistDir();
    if (distDir) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({
          service: 'NEXUS PC Headless Agent',
          status: 'online',
          api: '/api/auth/status',
          ws: '/ws',
        });
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  const host = process.env.NEXUS_HOST || '0.0.0.0';
  server.listen(port, host, () => {
    console.log(`NEXUS PC Command Center listening on http://${host}:${port}`);
  });
}

void startServer();
