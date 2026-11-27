import { ZipArchive } from 'archiver';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DROP_DIR, auditLog, db, nowIso } from '../db.ts';
import {
  getTransferFeed,
  largestFiles,
  listDirectory,
  readOsClipboard,
  recordSharedTransfer,
  resolveSafePath,
  searchFiles,
  writeOsClipboard,
} from '../files.ts';
import { broadcastWs } from '../ws.ts';

let autoClipEnabled = false;
let lastAutoClipText = '';

// Short-lived single-use file download/preview tickets so media tags don't carry Bearer tokens in URLs
const fileTickets = new Map<string, { filePath: string; inline: boolean; expiresAt: number }>();

function issueFileTicket(filePath: string, inline: boolean): string {
  const now = Date.now();
  for (const [k, v] of fileTickets.entries()) {
    if (v.expiresAt <= now) fileTickets.delete(k);
  }
  const ticket = crypto.randomBytes(16).toString('base64url');
  fileTickets.set(ticket, { filePath, inline, expiresAt: now + 10 * 60 * 1000 });
  return ticket;
}

export async function pollAutoClip(): Promise<void> {
  if (!autoClipEnabled) return;
  const txt = await readOsClipboard();
  if (txt && txt.length > 1 && txt.length <= 4000 && txt !== lastAutoClipText) {
    if (!txt.includes('-----BEGIN')) {
      lastAutoClipText = txt;
      db.prepare('INSERT INTO clips (label, content, created_at) VALUES (?, ?, ?)').run(
        'Auto-Clip',
        txt,
        nowIso(),
      );
      broadcastWs('clips:update', { reason: 'auto' });
    }
  }
}

export function registerPublicFileRoutes(app: express.Express): void {
  // Ticket-authenticated file download/stream (no Bearer token in URL)
  app.get('/api/files/stream/:ticket', (req, res) => {
    const entry = fileTickets.get(req.params.ticket);
    if (!entry || entry.expiresAt <= Date.now()) {
      fileTickets.delete(req.params.ticket);
      res.status(401).json({ error: 'Download ticket expired' });
      return;
    }
    try {
      const target = resolveSafePath(entry.filePath);
      if (!fs.existsSync(target)) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const stat = fs.statSync(target);
      if (stat.isDirectory()) {
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${path.basename(target)}.zip"`);
        const archive = new ZipArchive({ zlib: { level: 6 } });
        archive.on('error', () => res.end());
        archive.pipe(res);
        archive.directory(target, false);
        void archive.finalize();
        return;
      }
      if (!entry.inline) {
        res.setHeader('Content-Disposition', `attachment; filename="${path.basename(target)}"`);
      }
      res.sendFile(target);
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
}

export function registerFileRoutes(app: express.Express): void {
  // Filesystem Explorer & Transfer Inbox
  app.get('/api/files', (req, res) => {
    try {
      res.json(listDirectory(String(req.query.path || '')));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/files/search', (req, res) => {
    try {
      res.json(searchFiles(String(req.query.path || ''), String(req.query.q || '')));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/files/largest', (req, res) => {
    try {
      res.json(largestFiles(String(req.query.path || '')));
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/file/read', (req, res) => {
    try {
      const target = resolveSafePath(String(req.query.path || ''));
      const st = fs.statSync(target);
      if (!st.isFile()) {
        res.status(404).json({ error: 'Not a file' });
        return;
      }
      if (st.size > 2 * 1024 * 1024) {
        res.status(400).json({ error: 'File exceeds 2MB preview limit' });
        return;
      }
      const content = fs.readFileSync(target, 'utf8');
      res.json({ path: target, name: path.basename(target), content });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/files/ticket', (req, res) => {
    try {
      const safe = resolveSafePath(String(req.body?.path || ''));
      const ticket = issueFileTicket(safe, Boolean(req.body?.inline));
      res.json({ ticket, url: `/api/files/stream/${ticket}` });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/file/upload', express.raw({ type: '*/*', limit: '250mb' }), (req, res) => {
    try {
      const rawDir = decodeURIComponent(String(req.headers['x-target-dir'] || '')) || DROP_DIR;
      const targetDir = resolveSafePath(rawDir);
      const rawName = decodeURIComponent(String(req.headers['x-filename'] || 'upload.bin'));
      const safeName = path.basename(rawName) || `upload_${Date.now()}.bin`;
      const sourceTag = decodeURIComponent(String(req.headers['x-source'] || 'upload')).slice(0, 24);
      fs.mkdirSync(targetDir, { recursive: true });
      const dest = resolveSafePath(path.join(targetDir, safeName));
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
      fs.writeFileSync(dest, buf);
      recordSharedTransfer(dest, sourceTag);
      auditLog('files', 'upload', dest);
      broadcastWs('transfer:update', { name: safeName });
      res.json({
        ok: true,
        path: dest,
        filename: safeName,
        size: buf.length,
        ext: path.extname(safeName).toLowerCase(),
      });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/file/save', (req, res) => {
    try {
      const target = resolveSafePath(String(req.body?.path || ''));
      fs.writeFileSync(target, String(req.body?.content || ''), 'utf8');
      auditLog('files', 'save', target);
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/file/rename', (req, res) => {
    try {
      const src = resolveSafePath(String(req.body?.path || ''));
      const newName = String(req.body?.new_name || '').trim();
      if (!newName || newName.includes('/') || newName.includes('\\')) {
        res.status(400).json({ error: 'Invalid filename' });
        return;
      }
      const dest = resolveSafePath(path.join(path.dirname(src), newName));
      if (fs.existsSync(dest)) {
        res.status(409).json({ error: 'Target already exists' });
        return;
      }
      fs.renameSync(src, dest);
      auditLog('files', 'rename', `${path.basename(src)} -> ${newName}`);
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/file/mkdir', (req, res) => {
    try {
      const parent = resolveSafePath(String(req.body?.parent || ''));
      const name = String(req.body?.name || '').trim();
      if (!name || name.includes('/') || name.includes('\\')) {
        res.status(400).json({ error: 'Invalid folder name' });
        return;
      }
      fs.mkdirSync(resolveSafePath(path.join(parent, name)), { recursive: true });
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/file/delete', (req, res) => {
    try {
      const target = resolveSafePath(String(req.body?.path || ''));
      fs.rmSync(target, { recursive: true, force: true });
      auditLog('files', 'delete', target);
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/tools/hashfile', (req, res) => {
    try {
      const target = resolveSafePath(String(req.body?.path || ''));
      const buf = fs.readFileSync(target);
      res.json({
        path: target,
        size: buf.length,
        md5: crypto.createHash('md5').update(buf).digest('hex'),
        sha1: crypto.createHash('sha1').update(buf).digest('hex'),
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        sha512: crypto.createHash('sha512').update(buf).digest('hex'),
      });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Transfer Inbox & Shared Clips
  app.get('/api/transfer/feed', (_req, res) => {
    const downloads = path.resolve(os.homedir(), 'Downloads');
    res.json({
      transfers: getTransferFeed(),
      drop_dir: DROP_DIR,
      downloads_dir: fs.existsSync(downloads) ? downloads : DROP_DIR,
    });
  });

  app.post('/api/transfer/pin', (req, res) => {
    try {
      const safe = resolveSafePath(String(req.body?.path || ''));
      if (!fs.statSync(safe).isFile()) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      recordSharedTransfer(safe, String(req.body?.source || 'pc-explorer'));
      broadcastWs('transfer:update', { name: path.basename(safe) });
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/transfer/delete', (req, res) => {
    const { id, path: fpath } = req.body || {};
    if (id) db.prepare('DELETE FROM shared_transfers WHERE id = ?').run(Number(id));
    else if (fpath) db.prepare('DELETE FROM shared_transfers WHERE path = ?').run(path.resolve(String(fpath)));
    broadcastWs('transfer:update', { deleted: true });
    res.json({ ok: true });
  });

  app.get('/api/clips', (_req, res) => {
    res.json({
      clips: db.prepare('SELECT * FROM clips ORDER BY id DESC LIMIT 50').all(),
      auto_sync: autoClipEnabled,
      drop_dir: DROP_DIR,
    });
  });

  app.post('/api/clips', async (req, res) => {
    const { label = '', content = '', push_pc = false } = req.body || {};
    if (!String(content).trim()) {
      res.status(400).json({ error: 'Content required' });
      return;
    }
    db.prepare('INSERT INTO clips (label, content, created_at) VALUES (?, ?, ?)').run(
      String(label),
      String(content),
      nowIso(),
    );
    if (push_pc) await writeOsClipboard(String(content));
    broadcastWs('clips:update', { reason: 'added' });
    res.json({ ok: true });
  });

  app.post('/api/clips/pc_copy', async (req, res) => {
    const ok = await writeOsClipboard(String(req.body?.content || ''));
    res.json({ ok });
  });

  app.post('/api/clips/pull_pc', async (_req, res) => {
    const content = await readOsClipboard();
    if (content) {
      lastAutoClipText = content;
      db.prepare('INSERT INTO clips (label, content, created_at) VALUES (?, ?, ?)').run(
        'PC Clipboard',
        content,
        nowIso(),
      );
      broadcastWs('clips:update', { reason: 'pulled' });
    }
    res.json({ ok: Boolean(content), content });
  });

  app.post('/api/clips/autosync', (req, res) => {
    autoClipEnabled = Boolean(req.body?.enable);
    res.json({ ok: true, auto_sync: autoClipEnabled });
  });

  app.post('/api/clips/delete', (req, res) => {
    db.prepare('DELETE FROM clips WHERE id = ?').run(Number(req.body?.id));
    broadcastWs('clips:update', { reason: 'deleted' });
    res.json({ ok: true });
  });
}
