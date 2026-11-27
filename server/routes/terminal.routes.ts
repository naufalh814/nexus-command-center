import type express from 'express';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PLUGIN_DIR, addNotification, auditLog, db, getSetting, nowIso, setSetting } from '../db.ts';
import { resolveSafePath } from '../files.ts';
import { runPythonBridge } from '../pythonBridge.ts';
import { sendWebhookAlert } from '../telemetry.ts';
import { broadcastWs } from '../ws.ts';

const execFileAsync = promisify(execFile);

let termCwd = os.homedir();

export async function runScheduledJob(jobId: number) {
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as
    | { id: number; name: string; command: string }
    | undefined;
  if (!job) throw new Error('Job not found');

  const now = nowIso();
  const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
  const args = process.platform === 'win32' ? ['/c', job.command] : ['-c', job.command];

  let status = 'ok';
  let output = '';
  try {
    const { stdout, stderr } = await execFileAsync(shell, args, {
      cwd: os.homedir(),
      timeout: 60_000,
    });
    output = (stdout + stderr).slice(-2000);
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string; code?: number };
    status = e.code ? `exit:${e.code}` : 'error';
    output = ((e.stdout || '') + (e.stderr || e.message || '')).slice(-2000);
  }

  db.prepare('UPDATE jobs SET last_run = ?, last_status = ?, last_output = ? WHERE id = ?').run(
    now,
    status,
    output,
    jobId,
  );
  auditLog('automation', `job:${job.name}`, status, status === 'ok' ? 'ok' : 'err');
  if (status !== 'ok') {
    addNotification('warn', `Job Failed: ${job.name}`, output.slice(0, 200));
    void sendWebhookAlert(`Job Failed: ${job.name}`, output.slice(0, 200));
    broadcastWs('notification', { level: 'warn', title: `Job Failed: ${job.name}`, message: output.slice(0, 200) });
  }
  return { status, output, last_run: now };
}

export function runDueScheduledJobs(): void {
  const jobs = db.prepare('SELECT * FROM jobs WHERE enabled = 1').all() as Array<{
    id: number;
    interval_min: number;
    last_run: string;
  }>;
  const now = Date.now();
  for (const j of jobs) {
    let due = true;
    if (j.last_run) {
      const prev = Date.parse(j.last_run);
      if (!Number.isNaN(prev)) {
        due = (now - prev) / 1000 >= Math.max(1, j.interval_min) * 60;
      }
    }
    if (due) void runScheduledJob(j.id);
  }
}

export function registerTerminalRoutes(app: express.Express): void {
  // Terminal & Macros
  app.get('/api/macros', (_req, res) => {
    res.json({ macros: db.prepare('SELECT * FROM macros ORDER BY id ASC').all(), cwd: termCwd });
  });

  app.post('/api/macros', (req, res) => {
    const { name, command, description = '' } = req.body || {};
    db.prepare('INSERT INTO macros (name, command, description) VALUES (?, ?, ?)').run(
      String(name || 'Macro'),
      String(command || ''),
      String(description),
    );
    res.json({ ok: true });
  });

  app.post('/api/macros/delete', (req, res) => {
    db.prepare('DELETE FROM macros WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.post('/api/terminal/exec', async (req, res) => {
    const cmd = String(req.body?.command || '').trim();
    if (!cmd) {
      res.json({ stdout: '', stderr: '', code: 0, cwd: termCwd });
      return;
    }
    if (cmd === 'cd' || cmd.startsWith('cd ')) {
      const destRaw = cmd.length > 2 ? cmd.slice(2).trim().replace(/^["']|["']$/g, '') : '~';
      const target = destRaw === '~' ? os.homedir() : path.resolve(termCwd, destRaw);
      try {
        const safe = resolveSafePath(target);
        if (fs.existsSync(safe) && fs.statSync(safe).isDirectory()) {
          termCwd = safe;
          res.json({ stdout: `Changed directory to ${termCwd}\n`, stderr: '', code: 0, cwd: termCwd });
        } else {
          res.json({ stdout: '', stderr: `Directory not found: ${safe}\n`, code: 1, cwd: termCwd });
        }
      } catch (err: unknown) {
        res.json({ stdout: '', stderr: `${(err as Error).message}\n`, code: 1, cwd: termCwd });
      }
      return;
    }

    const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
    const args = process.platform === 'win32' ? ['/c', cmd] : ['-c', cmd];
    try {
      const { stdout, stderr } = await execFileAsync(shell, args, { cwd: termCwd, timeout: 30_000 });
      auditLog('terminal', 'exec', cmd, 'ok');
      res.json({ stdout, stderr, code: 0, cwd: termCwd });
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; message?: string; code?: number };
      auditLog('terminal', 'exec', cmd, 'err');
      res.json({
        stdout: e.stdout || '',
        stderr: e.stderr || e.message || '',
        code: e.code || 1,
        cwd: termCwd,
      });
    }
  });

  // Watchdog, Jobs & Python Plugins
  app.get('/api/settings/watchdog', (_req, res) => {
    res.json({
      webhook_url: getSetting('webhook_url', ''),
      ram_thresh: getSetting('ram_thresh', '90'),
      gpu_temp_thresh: getSetting('gpu_temp_thresh', '85'),
      disk_free_gb_thresh: getSetting('disk_free_gb_thresh', '5'),
    });
  });

  app.post('/api/settings/watchdog', async (req, res) => {
    const { webhook_url = '', ram_thresh = '90', gpu_temp_thresh = '85', disk_free_gb_thresh = '5', test_webhook } =
      req.body || {};
    setSetting('webhook_url', String(webhook_url));
    setSetting('ram_thresh', String(ram_thresh));
    setSetting('gpu_temp_thresh', String(gpu_temp_thresh));
    setSetting('disk_free_gb_thresh', String(disk_free_gb_thresh));
    if (test_webhook) {
      const sent = await sendWebhookAlert('NEXUS PC Test Alert', 'Watchdog webhook is connected and active!');
      res.json({ ok: true, webhook_sent: sent });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/jobs', (_req, res) => {
    res.json({ jobs: db.prepare('SELECT * FROM jobs ORDER BY id DESC').all() });
  });

  app.post('/api/jobs', (req, res) => {
    const { name, command, interval_min = 60 } = req.body || {};
    db.prepare('INSERT INTO jobs (name, command, interval_min, enabled) VALUES (?, ?, ?, 1)').run(
      String(name || 'Job'),
      String(command || ''),
      Math.max(1, Number(interval_min) || 60),
    );
    res.json({ ok: true });
  });

  app.post('/api/jobs/run', async (req, res) => {
    try {
      res.json(await runScheduledJob(Number(req.body?.id)));
    } catch (err: unknown) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/jobs/toggle', (req, res) => {
    db.prepare('UPDATE jobs SET enabled = CASE WHEN enabled = 1 THEN 0 ELSE 1 END WHERE id = ?').run(
      Number(req.body?.id),
    );
    res.json({ ok: true });
  });

  app.post('/api/jobs/delete', (req, res) => {
    db.prepare('DELETE FROM jobs WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.get('/api/plugins', async (_req, res) => {
    try {
      res.json(await runPythonBridge('plugins_list'));
    } catch (err: unknown) {
      res.json({ plugins: [], plugin_dir: PLUGIN_DIR, error: (err as Error).message });
    }
  });

  app.post('/api/plugins/run', async (req, res) => {
    try {
      res.json(
        await runPythonBridge('plugin_run', {
          name: String(req.body?.name || ''),
          args: req.body?.args || {},
        }),
      );
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
}
