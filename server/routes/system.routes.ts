import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  claimInitialPasscode,
  createPairingCode,
  exchangePairingCode,
  extractTokenFromRequest,
  hasConfiguredPasscode,
  issueBearerToken,
  verifyAdminCredential,
  verifyBearerToken,
} from '../auth.ts';
import {
  DATA_DIR,
  DB_PATH,
  DROP_DIR,
  auditLog,
  db,
  nowIso,
  openSqlite,
} from '../db.ts';
import { recordSharedTransfer, resolveSafePath } from '../files.ts';
import { runHttpTester, runLoadTest } from '../network.ts';
import { runPythonBridge } from '../pythonBridge.ts';
import { broadcastWs } from '../ws.ts';

const execFileAsync = promisify(execFile);

function formatDiffLines(aText: string, bText: string): string {
  const a = aText.split(/\r?\n/);
  const b = bText.split(/\r?\n/);
  const out: string[] = [];
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const la = a[i];
    const lb = b[i];
    if (la === lb) {
      if (la !== undefined) out.push(`  ${la}`);
    } else {
      if (la !== undefined) out.push(`- ${la}`);
      if (lb !== undefined) out.push(`+ ${lb}`);
    }
  }
  return out.join('\n') || 'No differences.';
}

export function registerPublicAuthRoutes(app: express.Express): void {
  app.get('/api/auth/status', (req, res) => {
    const token = extractTokenFromRequest(req);
    res.json({
      needsSetup: !hasConfiguredPasscode(),
      authenticated: verifyBearerToken(token),
      envControlled: Boolean((process.env.NEXUS_ACCESS_TOKEN || '').trim()),
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    try {
      const token = claimInitialPasscode(String(req.body?.passcode || ''));
      res.json({ ok: true, token });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const passcode = String(req.body?.passcode || '');
    if (verifyAdminCredential(passcode)) {
      auditLog('security', 'login', 'Authenticated workstation session');
      res.json({ ok: true, token: issueBearerToken() });
    } else {
      auditLog('security', 'login_failed', 'Invalid passcode attempt', 'err');
      res.status(401).json({ error: 'Invalid passcode' });
    }
  });

  app.post('/api/auth/pair-exchange', (req, res) => {
    const code = String(req.body?.code || '').trim();
    const token = exchangePairingCode(code);
    if (!token) {
      res.status(401).json({ error: 'Pairing code expired or invalid' });
      return;
    }
    res.json({ ok: true, token });
  });
}

export function registerSystemRoutes(app: express.Express): void {
  app.post('/api/auth/pair-code', (_req, res) => {
    res.json(createPairingCode());
  });

  // Multi-Database Center
  app.get('/api/db/tables', async (req, res) => {
    const dbParam = String(req.query.db || '').trim();
    try {
      if (dbParam.includes('://')) {
        const data = await runPythonBridge<{ tables: string[] }>('external_db', {
          action: 'tables',
          uri: dbParam,
        });
        res.json({ db_path: dbParam, tables: data.tables || [] });
        return;
      }
      const target = dbParam ? resolveSafePath(dbParam) : DB_PATH;
      const conn = target === DB_PATH ? db : openSqlite(target, { readonly: true });
      const rows = conn
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as Array<{ name: string }>;
      if (conn !== db) conn.close();
      res.json({ db_path: target, tables: rows.map((r) => r.name) });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/db/history', (_req, res) => {
    res.json({ history: db.prepare('SELECT * FROM query_history ORDER BY id DESC LIMIT 30').all() });
  });

  app.post('/api/db/query', async (req, res) => {
    const dbParam = String(req.body?.db_path || '').trim();
    const sqlText = String(req.body?.sql || '').trim();
    if (!sqlText) {
      res.status(400).json({ error: 'SQL query is required' });
      return;
    }
    const t0 = performance.now();
    try {
      let columns: string[] = [];
      let rows: unknown[][] = [];

      if (dbParam.includes('://')) {
        const data = await runPythonBridge<{ columns: string[]; rows: unknown[][] }>('external_db', {
          action: 'query',
          uri: dbParam,
          sql: sqlText,
        });
        columns = data.columns || [];
        rows = data.rows || [];
      } else {
        const target = dbParam ? resolveSafePath(dbParam) : DB_PATH;
        const conn = target === DB_PATH ? db : openSqlite(target);
        const stmt = conn.prepare(sqlText);
        const isReader = Boolean(
          stmt.reader ?? (Array.isArray(stmt.columnNames) ? stmt.columnNames.length > 0 : /^\s*(SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(sqlText)),
        );
        if (isReader) {
          const rawRows = stmt.all() as Array<Record<string, unknown>>;
          columns = stmt.columns
            ? stmt.columns().map((c) => c.name)
            : stmt.columnNames || (rawRows[0] ? Object.keys(rawRows[0]) : []);
          rows = rawRows.slice(0, 500).map((r) => columns.map((c) => r[c]));
        } else {
          const info = stmt.run();
          columns = ['changes', 'lastInsertRowid'];
          rows = [[info.changes, Number(info.lastInsertRowid)]];
        }
        if (conn !== db) conn.close();
      }

      const ms = Number((performance.now() - t0).toFixed(2));
      db.prepare('INSERT INTO query_history (ts, db_path, sql_text, ms) VALUES (?, ?, ?, ?)').run(
        nowIso(),
        (dbParam || DB_PATH).slice(0, 200),
        sqlText.slice(0, 500),
        ms,
      );
      res.json({ columns, rows, ms });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // QA & Load Lab
  app.get('/api/qa/collections', (_req, res) => {
    res.json({
      collections: db.prepare('SELECT * FROM api_collections ORDER BY id DESC').all(),
      envs: db.prepare('SELECT * FROM api_envs ORDER BY id ASC').all(),
      tests: db.prepare('SELECT * FROM test_cases ORDER BY id DESC').all(),
    });
  });

  app.post('/api/qa/collections', (req, res) => {
    const { name, method = 'GET', url, headers = '{}', body = '' } = req.body || {};
    db.prepare('INSERT INTO api_collections (name, method, url, headers, body) VALUES (?, ?, ?, ?, ?)').run(
      String(name || 'Request'),
      String(method),
      String(url || ''),
      String(headers),
      String(body),
    );
    res.json({ ok: true });
  });

  app.post('/api/qa/collections/delete', (req, res) => {
    db.prepare('DELETE FROM api_collections WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.post('/api/qa/tests', (req, res) => {
    const { id, title = '', steps = '', expected = '', status = 'pending' } = req.body || {};
    if (id) {
      db.prepare('UPDATE test_cases SET status = ?, updated_at = ? WHERE id = ?').run(
        String(status),
        nowIso(),
        Number(id),
      );
    } else {
      db.prepare('INSERT INTO test_cases (title, steps, expected, status, updated_at) VALUES (?, ?, ?, ?, ?)').run(
        String(title),
        String(steps),
        String(expected),
        'pending',
        nowIso(),
      );
    }
    res.json({ ok: true });
  });

  app.post('/api/qa/tests/delete', (req, res) => {
    db.prepare('DELETE FROM test_cases WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.post('/api/net/http', async (req, res) => {
    try {
      res.json(await runHttpTester(req.body || {}));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/qa/load', async (req, res) => {
    try {
      res.json(await runLoadTest(req.body || {}));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/qa/diff', (req, res) => {
    res.json({ diff: formatDiffLines(String(req.body?.a || ''), String(req.body?.b || '')) });
  });

  // Notes, Bookmarks, Kanban
  app.get('/api/notes', (_req, res) => {
    res.json({ notes: db.prepare('SELECT * FROM notes ORDER BY updated_at DESC').all() });
  });

  app.post('/api/notes', (req, res) => {
    const { id, title = 'Untitled', content = '' } = req.body || {};
    const now = nowIso();
    if (id) {
      db.prepare('UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?').run(
        String(title),
        String(content),
        now,
        Number(id),
      );
      res.json({ ok: true, id: Number(id) });
    } else {
      const info = db
        .prepare('INSERT INTO notes (title, content, updated_at) VALUES (?, ?, ?)')
        .run(String(title), String(content), now);
      res.json({ ok: true, id: Number(info.lastInsertRowid) });
    }
  });

  app.post('/api/notes/delete', (req, res) => {
    db.prepare('DELETE FROM notes WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.get('/api/bookmarks', (_req, res) => {
    res.json({ bookmarks: db.prepare('SELECT * FROM bookmarks ORDER BY id DESC').all() });
  });

  app.post('/api/bookmarks', (req, res) => {
    const { name, url, category = 'General' } = req.body || {};
    db.prepare('INSERT INTO bookmarks (name, url, category) VALUES (?, ?, ?)').run(
      String(name || ''),
      String(url || ''),
      String(category),
    );
    res.json({ ok: true });
  });

  app.post('/api/bookmarks/delete', (req, res) => {
    db.prepare('DELETE FROM bookmarks WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.get('/api/tasks', (_req, res) => {
    res.json({ tasks: db.prepare('SELECT * FROM tasks ORDER BY id DESC').all() });
  });

  app.post('/api/tasks', (req, res) => {
    const { id, title = '', status = 'todo', priority = 'normal' } = req.body || {};
    if (id) {
      db.prepare('UPDATE tasks SET status = ?, title = ?, priority = ? WHERE id = ?').run(
        String(status),
        String(title),
        String(priority),
        Number(id),
      );
    } else {
      db.prepare('INSERT INTO tasks (title, status, priority, created_at) VALUES (?, ?, ?, ?)').run(
        String(title),
        String(status),
        String(priority),
        nowIso(),
      );
    }
    res.json({ ok: true });
  });

  app.post('/api/tasks/delete', (req, res) => {
    db.prepare('DELETE FROM tasks WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  // Studio Media, Speedtest, Burn Note & Remote Control
  app.post('/api/tools/ytdlp', async (req, res) => {
    try {
      const dlDir = path.resolve(os.homedir(), 'Downloads');
      const data = await runPythonBridge<Record<string, unknown>>(
        'ytdlp',
        {
          url: String(req.body?.url || ''),
          mode: String(req.body?.mode || 'mp4'),
          downloads_dir: fs.existsSync(dlDir) ? dlDir : DROP_DIR,
        },
        240_000,
      );
      if (typeof data.filepath === 'string') {
        recordSharedTransfer(data.filepath, 'yt-dlp');
        broadcastWs('transfer:update', { name: data.filename });
      }
      auditLog('tools', 'ytdlp', String(req.body?.url || ''));
      res.json(data);
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/tools/ffmpeg', async (req, res) => {
    try {
      const src = resolveSafePath(String(req.body?.path || ''));
      const mode = String(req.body?.mode || 'compress');
      const parsed = path.parse(src);
      let dest = '';
      let args: string[] = [];
      if (mode === 'mp3') {
        dest = path.join(parsed.dir, `${parsed.name}_audio.mp3`);
        args = ['-y', '-i', src, '-vn', '-ab', '192k', dest];
      } else if (mode === 'trim') {
        dest = path.join(parsed.dir, `${parsed.name}_trimmed${parsed.ext}`);
        args = ['-y'];
        if (String(req.body?.start || '').trim()) args.push('-ss', String(req.body.start).trim());
        args.push('-i', src);
        if (String(req.body?.end || '').trim()) args.push('-to', String(req.body.end).trim());
        args.push('-c', 'copy', dest);
      } else {
        dest = path.join(parsed.dir, `${parsed.name}_compressed.mp4`);
        args = ['-y', '-i', src, '-vcodec', 'libx264', '-crf', '28', '-preset', 'fast', '-acodec', 'aac', dest];
      }
      await execFileAsync('ffmpeg', args, { timeout: 240_000 });
      recordSharedTransfer(dest, 'ffmpeg');
      broadcastWs('transfer:update', { name: path.basename(dest) });
      res.json({
        ok: true,
        output_path: dest,
        filename: path.basename(dest),
        ext: path.extname(dest).toLowerCase(),
        size: fs.existsSync(dest) ? fs.statSync(dest).size : 0,
      });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/tools/speedtest/down', (req, res) => {
    const mb = Math.max(1, Math.min(16, Number(req.query.mb) || 4));
    res.setHeader('Content-Type', 'application/octet-stream');
    res.send(Buffer.alloc(mb * 1024 * 1024));
  });

  app.post('/api/tools/speedtest/up', express.raw({ type: '*/*', limit: '32mb' }), (req, res) => {
    const len = Buffer.isBuffer(req.body) ? req.body.length : 0;
    res.json({ ok: true, received_bytes: len });
  });

  app.post('/api/tools/burn/create', (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (!content) {
      res.status(400).json({ error: 'Secret note cannot be empty' });
      return;
    }
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    const createdAt = nowIso();
    db.prepare('INSERT INTO burn_notes (code, content, created_at) VALUES (?, ?, ?)').run(code, content, createdAt);
    auditLog('security', 'burn_note_create', code);
    res.json({ ok: true, code, created_at: createdAt });
  });

  app.post('/api/tools/burn/open', (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const row = db.prepare('SELECT id, content, created_at FROM burn_notes WHERE code = ?').get(code) as
      | { id: number; content: string; created_at: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Note not found or already destroyed after reading' });
      return;
    }
    db.prepare('DELETE FROM burn_notes WHERE id = ?').run(row.id);
    auditLog('security', 'burn_note_open', `${code} (destroyed)`);
    res.json({ ok: true, content: row.content, created_at: row.created_at, burned: true });
  });

function resolveToolBinary(toolName: string): string {
  const isWin = process.platform === 'win32';
  const baseName = isWin && !toolName.endsWith('.exe') ? `${toolName}.exe` : toolName;

  const currentDir = typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : path.dirname(fileURLToPath(import.meta.url));

  const candidates: string[] = [];
  const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    candidates.push(path.join(resourcesPath, 'bin', baseName));
    candidates.push(path.join(resourcesPath, baseName));
  }
  candidates.push(path.resolve(process.cwd(), 'dist-bin', baseName));
  candidates.push(path.resolve(process.cwd(), 'bin', baseName));
  candidates.push(path.resolve(process.cwd(), 'tools', 'shims', 'bin', baseName));
  candidates.push(path.resolve(currentDir, '..', 'dist-bin', baseName));
  candidates.push(path.resolve(currentDir, '..', 'bin', baseName));
  candidates.push(path.resolve(currentDir, '..', '..', 'dist-bin', baseName));
  candidates.push(path.resolve(currentDir, '..', '..', 'tools', 'shims', 'bin', baseName));

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  return toolName;
}

  app.post('/api/tools/remote_key', async (req, res) => {
    const action = String(req.body?.action || '');
    const map: Record<string, string> = {
      prev: 'Left',
      next: 'Right',
      f5: 'F5',
      esc: 'Escape',
      blank: 'b',
      play_pause: 'XF86AudioPlay',
      next_track: 'XF86AudioNext',
      prev_track: 'XF86AudioPrev',
      mute: 'XF86AudioMute',
      vol_up: 'XF86AudioRaiseVolume',
      vol_down: 'XF86AudioLowerVolume',
    };
    const key = map[action];
    if (!key) {
      res.status(400).json({ error: `Unsupported remote action: ${action}` });
      return;
    }

    const xdotoolBin = resolveToolBinary('xdotool');
    try {
      await execFileAsync(xdotoolBin, ['key', key], { timeout: 3000 });
      auditLog('remote', 'key', action);
      res.json({ ok: true, action });
      return;
    } catch {
      if (process.platform === 'win32') {
        const winKeyMap: Record<string, number> = {
          prev: 0x25,
          next: 0x27,
          f5: 0x74,
          esc: 0x1B,
          blank: 0x42,
          play_pause: 0xB3,
          next_track: 0xB0,
          prev_track: 0xB1,
          mute: 0xAD,
          vol_down: 0xAE,
          vol_up: 0xAF,
        };
        const vk = winKeyMap[action];
        if (vk) {
          try {
            const psScript = `
              Add-Type -TypeDefinition @"
              using System;
              using System.Runtime.InteropServices;
              public class WinKey {
                [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
                [DllImport("user32.dll")] public static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);
                [DllImport("user32.dll")] public static extern bool SetThreadDesktop(IntPtr hDesktop);
                [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr hDesktop);
                public static void Send(byte vk) {
                  IntPtr h = IntPtr.Zero;
                  try { h = OpenInputDesktop(0, false, 0x01FF); if (h != IntPtr.Zero) SetThreadDesktop(h); } catch {}
                  uint flagsDown = 0; uint flagsUp = 2;
                  if ((vk >= 0x21 && vk <= 0x28) || (vk >= 0xAD && vk <= 0xB3)) { flagsDown |= 1; flagsUp |= 1; }
                  keybd_event(vk, 0, flagsDown, UIntPtr.Zero);
                  System.Threading.Thread.Sleep(50);
                  keybd_event(vk, 0, flagsUp, UIntPtr.Zero);
                  if (h != IntPtr.Zero) { try { CloseDesktop(h); } catch {} }
                }
              }
"@
              [WinKey]::Send(${vk})
            `;
            await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 4000 });
            auditLog('remote', 'key', action);
            res.json({ ok: true, action });
            return;
          } catch (winErr) {
            const msg = winErr instanceof Error ? winErr.message : String(winErr);
            res.status(500).json({ error: `Windows key dispatch error: ${msg}` });
            return;
          }
        }
      }
      res.status(400).json({ error: 'Desktop key dispatch requires xdotool on Linux or Windows host' });
    }
  });

  app.get('/api/tools/screenshot', async (_req, res) => {
    const outFile = path.join(DATA_DIR, 'remote_screen.png');
    const scrotBin = resolveToolBinary('scrot');
    try {
      await execFileAsync(scrotBin, [outFile], { timeout: 5000 });
      if (fs.existsSync(outFile)) {
        res.sendFile(outFile);
        return;
      }
      res.status(500).json({ error: 'Screenshot unavailable' });
    } catch {
      if (process.platform === 'win32') {
        try {
          const psScript = `
            Add-Type -TypeDefinition @"
            using System;
            using System.Drawing;
            using System.Drawing.Imaging;
            using System.Runtime.InteropServices;
            using System.Windows.Forms;
            public class WinScreen {
              [DllImport("user32.dll")] public static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);
              [DllImport("user32.dll")] public static extern bool SetThreadDesktop(IntPtr hDesktop);
              [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr hDesktop);
              public static void Capture(string outFile) {
                IntPtr h = IntPtr.Zero;
                try { h = OpenInputDesktop(0, false, 0x01FF); if (h != IntPtr.Zero) SetThreadDesktop(h); } catch {}
                Rectangle b = SystemInformation.VirtualScreen;
                if (b.Width <= 0 || b.Height <= 0) b = Screen.PrimaryScreen.Bounds;
                using (Bitmap bmp = new Bitmap(b.Width, b.Height, PixelFormat.Format32bppArgb)) {
                  using (Graphics g = Graphics.FromImage(bmp)) {
                    g.CopyFromScreen(b.Location, Point.Empty, b.Size, CopyPixelOperation.SourceCopy);
                  }
                  bmp.Save(outFile, ImageFormat.Png);
                }
                if (h != IntPtr.Zero) { try { CloseDesktop(h); } catch {} }
              }
            }
"@
            [WinScreen]::Capture('${outFile.replace(/\\/g, '\\\\')}')
          `;
          await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 6000 });
          if (fs.existsSync(outFile)) {
            res.sendFile(outFile);
            return;
          }
        } catch {}
      }
      res.status(400).json({ error: 'Host screen capture requires an active display session (scrot on Linux or Windows display)' });
    }
  });

  // Expenses & Snippets
  app.get('/api/expenses', (_req, res) => {
    const expenses = db.prepare('SELECT * FROM expenses ORDER BY id DESC LIMIT 200').all() as Array<{ amount: number }>;
    const total = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    res.json({ expenses, total });
  });

  app.post('/api/expenses', (req, res) => {
    const { title, category = 'General', amount = 0 } = req.body || {};
    const info = db
      .prepare('INSERT INTO expenses (title, category, amount, created_at) VALUES (?, ?, ?, ?)')
      .run(String(title || ''), String(category), Number(amount) || 0, nowIso());
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  });

  app.post('/api/expenses/delete', (req, res) => {
    db.prepare('DELETE FROM expenses WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  app.get('/api/snippets', (_req, res) => {
    res.json({ snippets: db.prepare('SELECT * FROM snippets ORDER BY id DESC').all() });
  });

  app.post('/api/snippets/save', (req, res) => {
    const { title = 'Snippet', category = 'General', code = '' } = req.body || {};
    const info = db
      .prepare('INSERT INTO snippets (title, category, code, created_at) VALUES (?, ?, ?, ?)')
      .run(String(title), String(category), String(code), nowIso());
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  });

  app.post('/api/snippets/delete', (req, res) => {
    db.prepare('DELETE FROM snippets WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });

  // Security Vault (AES-256-GCM + PBKDF2) & Audit Log
  app.get('/api/security/overview', (_req, res) => {
    const sshDir = path.join(os.homedir(), '.ssh');
    const sshKeys: Array<{ name: string; path: string; content: string }> = [];
    if (fs.existsSync(sshDir)) {
      for (const fn of fs.readdirSync(sshDir)) {
        if (fn.endsWith('.pub')) {
          const full = path.join(sshDir, fn);
          sshKeys.push({ name: fn, path: full, content: fs.readFileSync(full, 'utf8').trim() });
        }
      }
    }
    res.json({
      has_crypto: true,
      vault: db.prepare('SELECT id, name, username, updated_at FROM vault_items ORDER BY id DESC').all(),
      ssh_keys: sshKeys,
      audit: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 80').all(),
    });
  });

  app.post('/api/security/vault', (req, res) => {
    const { name, username = '', secret = '', passphrase = '' } = req.body || {};
    if (!String(name || '').trim() || !String(secret) || !String(passphrase)) {
      res.status(400).json({ error: 'Name, secret, and master passphrase required' });
      return;
    }
    const salt = crypto.randomBytes(16);
    const key = crypto.pbkdf2Sync(String(passphrase), salt, 210_000, 32, 'sha256');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const packed = Buffer.concat([iv, tag, enc]).toString('base64');

    db.prepare(
      'INSERT INTO vault_items (name, username, salt_b64, token_b64, updated_at) VALUES (?, ?, ?, ?, ?)',
    ).run(String(name), String(username), salt.toString('base64'), packed, nowIso());
    auditLog('security', 'vault_add', String(name));
    res.json({ ok: true });
  });

  app.post('/api/security/vault/decrypt', (req, res) => {
    const id = Number(req.body?.id);
    const passphrase = String(req.body?.passphrase || '');
    const row = db.prepare('SELECT * FROM vault_items WHERE id = ?').get(id) as
      | { id: number; name: string; salt_b64: string; token_b64: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Vault item not found' });
      return;
    }
    try {
      const salt = Buffer.from(row.salt_b64, 'base64');
      const packed = Buffer.from(row.token_b64, 'base64');
      const iv = packed.subarray(0, 12);
      const tag = packed.subarray(12, 28);
      const ciphertext = packed.subarray(28);
      const key = crypto.pbkdf2Sync(passphrase, salt, 210_000, 32, 'sha256');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      auditLog('security', 'vault_decrypt', row.name);
      res.json({ secret: plain });
    } catch {
      res.status(403).json({ error: 'Incorrect master passphrase' });
    }
  });

  app.post('/api/security/vault/delete', (req, res) => {
    db.prepare('DELETE FROM vault_items WHERE id = ?').run(Number(req.body?.id));
    res.json({ ok: true });
  });
}
