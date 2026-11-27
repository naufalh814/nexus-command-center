import type express from 'express';
import os from 'node:os';
import {
  deleteRemoteNode,
  listRemoteNodes,
  pingAllRemoteNodes,
  pingRemoteNode,
  proxyToNode,
  upsertRemoteNode,
} from '../nodes.ts';

export function registerPublicNodeRoutes(app: express.Express): void {
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'NEXUS PC Command Center',
      hostname: os.hostname(),
      platform: process.platform,
      arch: process.arch,
      uptime_sec: Math.round(os.uptime()),
      ts: new Date().toISOString(),
    });
  });
}

export function registerNodeRoutes(app: express.Express): void {
  app.get('/api/nodes', (_req, res) => {
    res.json({ nodes: listRemoteNodes() });
  });

  app.post('/api/nodes', (req, res) => {
    try {
      const node = upsertRemoteNode({
        name: req.body?.name,
        base_url: String(req.body?.base_url || req.body?.baseUrl || ''),
        token: req.body?.token ? String(req.body.token) : undefined,
      });
      res.json({ ok: true, node });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/nodes/delete', (req, res) => {
    const id = Number(req.body?.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Valid node ID required' });
      return;
    }
    const deleted = deleteRemoteNode(id);
    res.json({ ok: deleted });
  });

  app.post('/api/nodes/ping', async (req, res) => {
    try {
      const id = req.body?.id !== undefined ? Number(req.body.id) : null;
      if (id !== null && Number.isInteger(id) && id > 0) {
        const node = await pingRemoteNode(id);
        res.json({ ok: true, node });
        return;
      }
      const nodes = await pingAllRemoteNodes();
      res.json({ ok: true, nodes });
    } catch (err: unknown) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.all('/api/nodes/:id/proxy/*', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid node ID' });
      return;
    }
    const subPath = String((req.params as Record<string, string>)[0] || '');
    await proxyToNode(id, subPath, req, res);
  });
}
