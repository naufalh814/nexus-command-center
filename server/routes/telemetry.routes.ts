import type express from 'express';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { auditLog, db } from '../db.ts';
import {
  dnsLookup,
  inspectSsl,
  measurePingJitter,
  runPing,
  runTraceroute,
  scanHostPorts,
  sendWakeOnLan,
} from '../network.ts';
import {
  cleanShaderCache,
  gameState,
  generateDiagnosticReport,
  getAdvancedDiagnostics,
  getDailyBriefing,
  getGpuStats,
  getProcesses,
  getSystemStats,
  killProcess,
  scanLocalPorts,
  toggleGameMode,
} from '../telemetry.ts';
import { broadcastWs } from '../ws.ts';

const execFileAsync = promisify(execFile);

export function registerTelemetryRoutes(app: express.Express): void {
  // Telemetry & Hub
  app.get('/api/stats', async (_req, res) => {
    try {
      res.json(await getSystemStats());
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/briefing', async (_req, res) => {
    try {
      res.json(await getDailyBriefing());
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/ports', async (_req, res) => {
    res.json({ ports: await scanLocalPorts() });
  });

  app.get('/api/notifications', (_req, res) => {
    const notifications = db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 40').all();
    res.json({ notifications });
  });

  app.post('/api/notifications/read', (_req, res) => {
    db.prepare('UPDATE notifications SET read = 1').run();
    res.json({ ok: true });
  });

  // Workspaces
  app.get('/api/workspaces', (_req, res) => {
    res.json({ workspaces: db.prepare('SELECT * FROM workspaces ORDER BY id ASC').all() });
  });

  app.post('/api/workspaces', (req, res) => {
    const { name, urls = '', command = '', game_mode = false } = req.body || {};
    if (!String(name || '').trim()) {
      res.status(400).json({ error: 'Workspace name required' });
      return;
    }
    db.prepare('INSERT INTO workspaces (name, urls, command, game_mode) VALUES (?, ?, ?, ?)').run(
      String(name),
      String(urls),
      String(command),
      game_mode ? 1 : 0,
    );
    res.json({ ok: true });
  });

  app.post('/api/workspaces/launch', async (req, res) => {
    const id = Number(req.body?.id);
    const ws = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id) as
      | { id: number; name: string; urls: string; command: string; game_mode: number }
      | undefined;
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const urls = ws.urls
      .split(',')
      .map((u) => u.trim())
      .filter((u) => u.startsWith('http://') || u.startsWith('https://'));
    if (ws.game_mode && !gameState.active) {
      await toggleGameMode(true);
    }
    let cmdOutput = '';
    if (ws.command.trim()) {
      const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
      const args = process.platform === 'win32' ? ['/c', ws.command] : ['-c', ws.command];
      try {
        const { stdout, stderr } = await execFileAsync(shell, args, {
          cwd: os.homedir(),
          timeout: 15_000,
        });
        cmdOutput = (stdout + stderr).slice(0, 1500);
      } catch (err: unknown) {
        cmdOutput = (err as Error).message;
      }
    }
    auditLog('workspace', `launch:${ws.name}`, `${urls.length} URLs`);
    res.json({ name: ws.name, opened_urls: urls, cmd_output: cmdOutput });
  });

  app.post('/api/workspaces/delete', (req, res) => {
    db.prepare('DELETE FROM workspaces WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  // Gaming Optimizer
  app.get('/api/gaming/overview', async (_req, res) => {
    res.json({
      state: { ...gameState },
      games: db.prepare('SELECT * FROM games ORDER BY id DESC').all(),
      gpus: await getGpuStats(),
    });
  });

  app.post('/api/gaming/mode', async (req, res) => {
    const result = await toggleGameMode(Boolean(req.body?.enable), req.body?.pause_docker !== false);
    broadcastWs('telemetry', await getSystemStats());
    res.json(result);
  });

  app.post('/api/gaming/games', (req, res) => {
    const { name, launch_target, notes = '' } = req.body || {};
    if (!String(name || '').trim() || !String(launch_target || '').trim()) {
      res.status(400).json({ error: 'Game name and target required' });
      return;
    }
    db.prepare('INSERT INTO games (name, launch_target, notes) VALUES (?, ?, ?)').run(
      String(name),
      String(launch_target),
      String(notes),
    );
    res.json({ ok: true });
  });

  app.post('/api/gaming/games/launch', async (req, res) => {
    const target = String(req.body?.launch_target || '').trim();
    if (!target) {
      res.status(400).json({ error: 'Launch target required' });
      return;
    }
    if (req.body?.auto_game_mode !== false && !gameState.active) {
      await toggleGameMode(true);
    }
    auditLog('gaming', 'launch_game', target);
    res.json({ ok: true, launched: target });
  });

  app.post('/api/gaming/games/delete', (req, res) => {
    db.prepare('DELETE FROM games WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.post('/api/gaming/ping_jitter', async (req, res) => {
    try {
      res.json(await measurePingJitter(String(req.body?.host || '1.1.1.1'), req.body?.count));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/gaming/clean_cache', async (_req, res) => {
    res.json(await cleanShaderCache());
  });

  // Diagnostics & Processes
  app.get('/api/diagnostics', async (_req, res) => {
    res.json(await getAdvancedDiagnostics());
  });

  app.get('/api/diagnostics/report', async (_req, res) => {
    const report = await generateDiagnosticReport();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nexus_diagnostic_report.txt"');
    res.send(report);
  });

  app.get('/api/processes', async (_req, res) => {
    res.json({ processes: await getProcesses() });
  });

  app.post('/api/process/kill', (req, res) => {
    try {
      killProcess(Number(req.body?.pid));
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Infrastructure: Servers, SSH, Docker, Kubernetes
  app.get('/api/infra/servers', async (_req, res) => {
    const rows = db.prepare('SELECT * FROM servers ORDER BY id DESC').all() as Array<{
      id: number;
      name: string;
      host: string;
      port: number;
      username: string;
      notes: string;
    }>;
    const checked = await Promise.all(
      rows.map(
        (srv) =>
          new Promise((resolve) => {
            const t0 = performance.now();
            const sock = new net.Socket();
            sock.setTimeout(1200);
            sock.once('connect', () => {
              sock.destroy();
              resolve({ ...srv, online: true, latency_ms: Number((performance.now() - t0).toFixed(1)) });
            });
            sock.once('timeout', () => {
              sock.destroy();
              resolve({ ...srv, online: false, latency_ms: 0 });
            });
            sock.once('error', () => {
              sock.destroy();
              resolve({ ...srv, online: false, latency_ms: 0 });
            });
            sock.connect(Number(srv.port) || 22, srv.host);
          }),
      ),
    );
    res.json({ servers: checked });
  });

  app.post('/api/infra/servers', (req, res) => {
    const { name, host, port = 22, username = 'root', notes = '' } = req.body || {};
    if (!String(name || '').trim() || !String(host || '').trim()) {
      res.status(400).json({ error: 'Name and host required' });
      return;
    }
    db.prepare('INSERT INTO servers (name, host, port, username, notes) VALUES (?, ?, ?, ?, ?)').run(
      String(name),
      String(host),
      Number(port) || 22,
      String(username),
      String(notes),
    );
    res.json({ ok: true });
  });

  app.post('/api/infra/servers/delete', (req, res) => {
    db.prepare('DELETE FROM servers WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.post('/api/infra/servers/import_ssh', (_req, res) => {
    const cfgPath = path.join(os.homedir(), '.ssh', 'config');
    if (!fs.existsSync(cfgPath)) {
      res.json({ ok: true, count: 0 });
      return;
    }
    const lines = fs.readFileSync(cfgPath, 'utf8').split('\n');
    const entries: Array<{ name: string; host: string; port: number; username: string }> = [];
    let cur: { name: string; host: string; port: number; username: string } | null = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const [kRaw, ...rest] = line.split(/\s+/);
      const k = kRaw.toLowerCase();
      const v = rest.join(' ').trim();
      if (k === 'host') {
        if (cur && !cur.name.includes('*')) entries.push(cur);
        const name = v.split(/\s+/)[0];
        cur = { name, host: name, port: 22, username: 'root' };
      } else if (cur && k === 'hostname') {
        cur.host = v;
      } else if (cur && k === 'user') {
        cur.username = v;
      } else if (cur && k === 'port' && /^\d+$/.test(v)) {
        cur.port = Number(v);
      }
    }
    if (cur && !cur.name.includes('*')) entries.push(cur);
    const ins = db.prepare('INSERT INTO servers (name, host, port, username, notes) VALUES (?, ?, ?, ?, ?)');
    for (const s of entries) {
      ins.run(s.name, s.host, s.port, s.username, 'Imported from ~/.ssh/config');
    }
    res.json({ ok: true, count: entries.length });
  });

  app.post('/api/infra/ssh', async (req, res) => {
    const { host, port = 22, username = 'root', command = '' } = req.body || {};
    if (!String(host || '').trim() || !String(command || '').trim()) {
      res.status(400).json({ error: 'Host and command required' });
      return;
    }
    try {
      const { stdout, stderr } = await execFileAsync(
        'ssh',
        ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', '-p', String(Number(port) || 22), `${username}@${host}`, command],
        { timeout: 25_000 },
      );
      auditLog('ssh', `${username}@${host}`, command);
      res.json({ stdout, stderr, code: 0 });
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; message?: string; code?: number };
      auditLog('ssh', `${username}@${host}`, command, 'err');
      res.json({ stdout: e.stdout || '', stderr: e.stderr || e.message || '', code: e.code || 1 });
    }
  });

  app.get('/api/infra/docker', async (_req, res) => {
    try {
      const { stdout: cOut } = await execFileAsync('docker', ['ps', '-a', '--format', '{{json .}}'], { timeout: 5000 });
      const { stdout: iOut } = await execFileAsync('docker', ['images', '--format', '{{json .}}'], { timeout: 5000 });
      const containers = cOut
        .split('\n')
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l));
      const images = iOut
        .split('\n')
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l));
      res.json({ installed: true, containers, images });
    } catch (err: unknown) {
      const msg = (err as Error).message || '';
      const notFound = msg.includes('ENOENT');
      res.json({ installed: !notFound, error: notFound ? undefined : msg, containers: [], images: [] });
    }
  });

  app.post('/api/infra/docker/action', async (req, res) => {
    const action = String(req.body?.action || '');
    const target = String(req.body?.target || '').trim();
    if (!['start', 'stop', 'restart', 'logs', 'inspect'].includes(action) || !/^[a-zA-Z0-9._\-:/]+$/.test(target)) {
      res.status(400).json({ error: 'Invalid Docker action or container ID' });
      return;
    }
    const args = action === 'logs' ? ['logs', '--tail', '120', target] : [action, target];
    try {
      const { stdout, stderr } = await execFileAsync('docker', args, { timeout: 20_000 });
      auditLog('docker', action, target);
      res.json({ output: stdout + stderr, code: 0 });
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; message?: string; code?: number };
      res.json({ output: (e.stdout || '') + (e.stderr || e.message || ''), code: e.code || 1 });
    }
  });

  app.get('/api/infra/k8s', async (req, res) => {
    const ns = String(req.query.ns || 'default').trim();
    const nsFlag = ns === 'ALL' ? ['--all-namespaces'] : ['-n', ns];
    try {
      const [podsOut, depsOut, nodesOut] = await Promise.all([
        execFileAsync('kubectl', ['get', 'pods', ...nsFlag, '-o', 'json'], { timeout: 6000 }),
        execFileAsync('kubectl', ['get', 'deployments', ...nsFlag, '-o', 'json'], { timeout: 6000 }),
        execFileAsync('kubectl', ['get', 'nodes', '-o', 'json'], { timeout: 6000 }),
      ]);
      const pods = (JSON.parse(podsOut.stdout).items || []) as Array<Record<string, any>>;
      const deps = (JSON.parse(depsOut.stdout).items || []) as Array<Record<string, any>>;
      const nodes = (JSON.parse(nodesOut.stdout).items || []) as Array<Record<string, any>>;
      res.json({
        installed: true,
        nodes: nodes.map((n) => ({
          name: n.metadata?.name,
          status: (n.status?.conditions || []).find((c: { type: string }) => c.type === 'Ready')?.status || '?',
        })),
        pods: pods.map((p) => ({
          name: p.metadata?.name,
          ns: p.metadata?.namespace,
          phase: p.status?.phase || '?',
        })),
        deployments: deps.map((d) => ({
          name: d.metadata?.name,
          ns: d.metadata?.namespace,
          ready: `${d.status?.readyReplicas || 0}/${d.spec?.replicas || 0}`,
        })),
      });
    } catch (err: unknown) {
      const msg = (err as Error).message || '';
      res.json({ installed: !msg.includes('ENOENT'), error: msg.includes('ENOENT') ? undefined : msg, pods: [], deployments: [], nodes: [] });
    }
  });

  app.post('/api/infra/k8s/action', async (req, res) => {
    const { action, name = '', namespace = 'default', yaml = '' } = req.body || {};
    try {
      if (action === 'logs') {
        const { stdout, stderr } = await execFileAsync('kubectl', ['logs', '--tail=120', '-n', namespace, name], { timeout: 15_000 });
        res.json({ output: stdout + stderr, code: 0 });
      } else if (action === 'restart') {
        const { stdout, stderr } = await execFileAsync('kubectl', ['rollout', 'restart', 'deployment', name, '-n', namespace], { timeout: 15_000 });
        res.json({ output: stdout + stderr, code: 0 });
      } else if (action === 'apply') {
        const result = await new Promise<{ output: string; code: number }>((resolve) => {
          const ch = spawn('kubectl', ['apply', '-f', '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
          let out = '';
          ch.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
          ch.stderr.on('data', (d: Buffer) => (out += d.toString('utf8')));
          ch.on('close', (code) => resolve({ output: out, code: code || 0 }));
          ch.stdin.write(String(yaml));
          ch.stdin.end();
        });
        res.json(result);
      } else {
        res.status(400).json({ error: 'Unsupported Kubernetes action' });
      }
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Network Lab & WoL
  app.post('/api/net/ping', async (req, res) => {
    try {
      res.json(await runPing(String(req.body?.host || ''), req.body?.count));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/net/traceroute', async (req, res) => {
    try {
      res.json(await runTraceroute(String(req.body?.host || '')));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/net/dns', async (req, res) => {
    try {
      res.json(await dnsLookup(String(req.body?.host || '')));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/net/ssl', async (req, res) => {
    try {
      res.json(await inspectSsl(String(req.body?.host || ''), req.body?.port));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/net/portscan', async (req, res) => {
    try {
      const ports: number[] = [];
      for (const part of String(req.body?.ports || '22,80,443,3000,5432,6379,8080').split(',')) {
        const s = part.trim();
        if (s.includes('-')) {
          const [a, b] = s.split('-', 2).map(Number);
          if (Number.isInteger(a) && Number.isInteger(b)) {
            const lo = Math.max(1, a);
            const hi = Math.min(65535, b, lo + 120);
            for (let p = lo; p <= hi; p++) ports.push(p);
          }
        } else if (/^\d+$/.test(s)) {
          const p = Number(s);
          if (p >= 1 && p <= 65535) ports.push(p);
        }
      }
      res.json({ open: await scanHostPorts(String(req.body?.host || '127.0.0.1'), ports) });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/wol', (_req, res) => {
    res.json({ devices: db.prepare('SELECT * FROM wol_devices ORDER BY id DESC').all() });
  });

  app.post('/api/wol', (req, res) => {
    const { name, mac, broadcast = '255.255.255.255' } = req.body || {};
    db.prepare('INSERT INTO wol_devices (name, mac, broadcast) VALUES (?, ?, ?)').run(
      String(name || 'Device'),
      String(mac || ''),
      String(broadcast),
    );
    res.json({ ok: true });
  });

  app.post('/api/wol/send', async (req, res) => {
    try {
      await sendWakeOnLan(String(req.body?.mac || ''), String(req.body?.broadcast || '255.255.255.255'));
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/wol/delete', (req, res) => {
    db.prepare('DELETE FROM wol_devices WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });
}
