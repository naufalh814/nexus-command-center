import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR, DROP_DIR, db, nowIso } from './db.ts';

const execFileAsync = promisify(execFile);

export function getAllowedRoots(): string[] {
  const roots = [os.homedir(), DATA_DIR];
  const cwd = path.resolve(process.cwd());
  const lowerCwd = cwd.toLowerCase();
  if (!lowerCwd.includes('\\program files') && !lowerCwd.includes('/usr/')) {
    roots.push(cwd);
  }
  return Array.from(new Set(roots.map((r) => path.resolve(r))));
}

export function resolveSafePath(rawPath: string): string {
  const input = (rawPath || '').trim();
  const target = input ? path.resolve(input) : path.resolve(os.homedir());
  const roots = getAllowedRoots();
  const isInsideAllowed = roots.some(
    (base) => target === base || target.startsWith(base + path.sep),
  );
  if (!isInsideAllowed) {
    throw new Error('Access restricted to workstation home, workspace, or data directories');
  }
  return target;
}

export function listDirectory(rawPath: string) {
  const dirPath = resolveSafePath(rawPath);
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(`Directory not found: ${dirPath}`);
  }
  const items: Array<{
    name: string;
    path: string;
    is_dir: boolean;
    size: number;
    mtime: string;
    ext: string;
  }> = [];

  for (const name of fs.readdirSync(dirPath)) {
    const full = path.join(dirPath, name);
    try {
      const st = fs.statSync(full);
      const isDir = st.isDirectory();
      items.push({
        name,
        path: full,
        is_dir: isDir,
        size: isDir ? 0 : st.size,
        mtime: st.mtime.toISOString().slice(0, 19),
        ext: isDir ? '' : path.extname(name).toLowerCase(),
      });
    } catch {
      // Skip unreadable entries
    }
  }
  items.sort((a, b) => Number(b.is_dir) - Number(a.is_dir) || a.name.localeCompare(b.name));

  const parent = path.dirname(dirPath);
  let safeParent: string | null = null;
  try {
    if (parent !== dirPath) {
      resolveSafePath(parent);
      safeParent = parent;
    }
  } catch {
    safeParent = null;
  }

  const downloads = path.resolve(os.homedir(), 'Downloads');
  return {
    cwd: dirPath,
    parent: safeParent,
    roots: getAllowedRoots(),
    home: path.resolve(os.homedir()),
    downloads: fs.existsSync(downloads) ? downloads : DROP_DIR,
    drop_dir: DROP_DIR,
    items,
  };
}

export function searchFiles(baseDirRaw: string, query: string, limit = 150) {
  const baseDir = resolveSafePath(baseDirRaw);
  const q = query.trim().toLowerCase();
  const matches: Array<{
    name: string;
    path: string;
    is_dir: boolean;
    size: number;
    ext: string;
    mtime: string;
  }> = [];
  let scanned = 0;

  function walk(dir: string) {
    if (matches.length >= limit || scanned >= 20_000) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (matches.length >= limit || scanned >= 20_000) break;
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === '__pycache__') continue;
      scanned++;
      const full = path.join(dir, ent.name);
      if (ent.name.toLowerCase().includes(q)) {
        try {
          const st = fs.statSync(full);
          matches.push({
            name: ent.name,
            path: full,
            is_dir: ent.isDirectory(),
            size: ent.isDirectory() ? 0 : st.size,
            ext: ent.isDirectory() ? '' : path.extname(ent.name).toLowerCase(),
            mtime: st.mtime.toISOString().slice(0, 19),
          });
        } catch {
          // ignore
        }
      }
      if (ent.isDirectory()) walk(full);
    }
  }

  walk(baseDir);
  return { items: matches, scanned };
}

export function largestFiles(baseDirRaw: string, topN = 30) {
  const baseDir = resolveSafePath(baseDirRaw);
  const found: Array<{ name: string; path: string; size: number }> = [];
  let scanned = 0;

  function walk(dir: string) {
    if (scanned >= 25_000) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (scanned >= 25_000) break;
      if (ent.name === 'node_modules' || ent.name === '.git') continue;
      scanned++;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else {
        try {
          found.push({ name: ent.name, path: full, size: fs.statSync(full).size });
        } catch {
          // ignore
        }
      }
    }
  }

  walk(baseDir);
  found.sort((a, b) => b.size - a.size);
  return { items: found.slice(0, topN), scanned };
}

export function recordSharedTransfer(filePath: string, source = 'transfer'): void {
  try {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return;
    const st = fs.statSync(resolved);
    db.prepare(
      `INSERT INTO shared_transfers (name, path, size, ext, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         name = excluded.name,
         size = excluded.size,
         ext = excluded.ext,
         source = excluded.source,
         created_at = excluded.created_at`,
    ).run(
      path.basename(resolved),
      resolved,
      st.size,
      path.extname(resolved).toLowerCase(),
      source,
      nowIso(),
    );
  } catch {
    // Non-fatal
  }
}

export function getTransferFeed(limit = 24) {
  const rows = db.prepare('SELECT * FROM shared_transfers ORDER BY id DESC LIMIT 40').all() as Array<{
    id: number;
    name: string;
    path: string;
    size: number;
    ext: string;
    source: string;
    created_at: string;
  }>;

  const seen = new Set<string>();
  const feed: Array<{
    id: number | null;
    name: string;
    path: string;
    size: number;
    ext: string;
    source: string;
    created_at: string;
  }> = [];

  for (const r of rows) {
    if (fs.existsSync(r.path) && fs.statSync(r.path).isFile()) {
      const rp = path.resolve(r.path);
      seen.add(rp);
      feed.push({
        id: r.id,
        name: path.basename(rp),
        path: rp,
        size: fs.statSync(rp).size,
        ext: path.extname(rp).toLowerCase(),
        source: r.source,
        created_at: r.created_at,
      });
    } else {
      db.prepare('DELETE FROM shared_transfers WHERE id = ?').run(r.id);
    }
  }

  if (fs.existsSync(DROP_DIR)) {
    for (const fn of fs.readdirSync(DROP_DIR)) {
      const full = path.resolve(DROP_DIR, fn);
      try {
        const st = fs.statSync(full);
        if (st.isFile() && !seen.has(full)) {
          seen.add(full);
          feed.push({
            id: null,
            name: fn,
            path: full,
            size: st.size,
            ext: path.extname(fn).toLowerCase(),
            source: 'lan_drop',
            created_at: st.mtime.toISOString().slice(0, 19),
          });
        }
      } catch {
        // ignore
      }
    }
  }

  feed.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return feed.slice(0, limit);
}

export async function readOsClipboard(): Promise<string> {
  try {
    if (process.platform === 'darwin') {
      const { stdout } = await execFileAsync('pbpaste', [], { timeout: 1500 });
      return stdout.trim();
    }
    if (process.platform === 'linux') {
      for (const [cmd, args] of [
        ['wl-paste', ['-n']],
        ['xclip', ['-o', '-selection', 'clipboard']],
      ] as const) {
        try {
          const { stdout } = await execFileAsync(cmd, [...args], { timeout: 1500 });
          return stdout.trim();
        } catch {
          // try next
        }
      }
    }
  } catch {
    return '';
  }
  return '';
}

export async function writeOsClipboard(text: string): Promise<boolean> {
  const txt = String(text || '');
  const tryPipe = (cmd: string, args: string[]) =>
    new Promise<boolean>((resolve) => {
      import('node:child_process').then(({ spawn }) => {
        const ch = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'] });
        ch.on('error', () => resolve(false));
        ch.on('close', (code) => resolve(code === 0));
        ch.stdin.write(txt);
        ch.stdin.end();
      });
    });

  if (process.platform === 'darwin') return tryPipe('pbcopy', []);
  if (process.platform === 'linux') {
    if (await tryPipe('wl-copy', [])) return true;
    if (await tryPipe('xclip', ['-selection', 'clipboard'])) return true;
  }
  return false;
}
