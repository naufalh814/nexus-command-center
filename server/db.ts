import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

export interface SqliteStatement {
  reader?: boolean;
  columnNames?: string[];
  columns?: () => Array<{ name: string }>;
  all: (...params: unknown[]) => unknown[];
  get: (...params: unknown[]) => unknown;
  run: (...params: unknown[]) => { changes: number; lastInsertRowid: number | bigint };
}

export interface SqliteConnection {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatement;
  close: () => void;
  pragma?: (stmt: string) => unknown;
}

const nodeRequire = createRequire(import.meta.url);

export function openSqlite(filePath: string, options: { readonly?: boolean } = {}): SqliteConnection {
  const isBun = Boolean((process.versions as Record<string, string | undefined>).bun);
  if (isBun) {
    // Dynamically load Bun's built-in SQLite engine when running inside a compiled Bun executable
    const bunSqlite = nodeRequire('bun:sqlite') as {
      Database: new (p: string, opts?: { readonly?: boolean; create?: boolean }) => SqliteConnection;
    };
    const conn = new bunSqlite.Database(filePath, {
      readonly: Boolean(options.readonly),
      create: !options.readonly,
    });
    if (!options.readonly) {
      conn.exec('PRAGMA journal_mode = WAL;');
    }
    return conn;
  }

  // Node.js 22+ built-in native SQLite engine (no C++ compiler/node-gyp needed)
  try {
    const nodeSqlite = nodeRequire('node:sqlite') as {
      DatabaseSync: new (p: string, opts?: { readOnly?: boolean }) => {
        exec: (sql: string) => void;
        prepare: (sql: string) => SqliteStatement;
        close: () => void;
      };
    };
    if (nodeSqlite && nodeSqlite.DatabaseSync) {
      const conn = new nodeSqlite.DatabaseSync(filePath, {
        readOnly: Boolean(options.readonly),
      });
      if (!options.readonly) {
        conn.exec('PRAGMA journal_mode = WAL;');
      }
      return conn as unknown as SqliteConnection;
    }
  } catch {}

  const BetterSqlite3 = nodeRequire('better-sqlite3') as new (
    p: string,
    opts?: { readonly?: boolean },
  ) => SqliteConnection;
  const conn = new BetterSqlite3(filePath, options);
  if (!options.readonly && conn.pragma) {
    conn.pragma('journal_mode = WAL');
  }
  return conn;
}

function resolveDataDir(): string {
  const custom = (process.env.DATA_DIR || '').trim();
  if (custom) {
    const resolved = path.resolve(custom);
    fs.mkdirSync(resolved, { recursive: true });
    return resolved;
  }

  let preferred: string;
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    preferred = path.join(appData, 'nexus-pc-command-center');
  } else if (process.platform === 'darwin') {
    preferred = path.join(os.homedir(), 'Library', 'Application Support', 'nexus-pc-command-center');
  } else {
    const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    preferred = path.join(xdg, 'nexus-pc-command-center');
  }

  try {
    fs.mkdirSync(preferred, { recursive: true });
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), 'nexus-pc-command-center');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

export const DATA_DIR = resolveDataDir();
export const DB_PATH = path.join(DATA_DIR, 'nexus.db');
export const DROP_DIR = path.join(DATA_DIR, 'lan_drop');
export const PLUGIN_DIR = path.join(DATA_DIR, 'plugins');

fs.mkdirSync(DROP_DIR, { recursive: true });
fs.mkdirSync(PLUGIN_DIR, { recursive: true });

export const db = openSqlite(DB_PATH);

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      val TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS workspaces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      urls TEXT NOT NULL DEFAULT '',
      command TEXT NOT NULL DEFAULT '',
      game_mode INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      launch_target TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'todo',
      priority TEXT NOT NULL DEFAULT 'normal',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS macros (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      command TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General'
    );
    CREATE TABLE IF NOT EXISTS wol_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mac TEXT NOT NULL,
      broadcast TEXT NOT NULL DEFAULT '255.255.255.255'
    );
    CREATE TABLE IF NOT EXISTS servers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 22,
      username TEXT NOT NULL DEFAULT 'root',
      notes TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS api_collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT 'GET',
      url TEXT NOT NULL,
      headers TEXT NOT NULL DEFAULT '{}',
      body TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS api_envs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      vars_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS test_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      steps TEXT NOT NULL DEFAULT '',
      expected TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      command TEXT NOT NULL,
      interval_min INTEGER NOT NULL DEFAULT 60,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_run TEXT DEFAULT '',
      last_status TEXT DEFAULT '',
      last_output TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS query_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      db_path TEXT NOT NULL,
      sql_text TEXT NOT NULL,
      ms REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS vault_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      salt_b64 TEXT NOT NULL,
      token_b64 TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS snippets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      code TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS burn_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shared_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      path TEXT UNIQUE NOT NULL,
      size INTEGER NOT NULL DEFAULT 0,
      ext TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'transfer',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      category TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ok'
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS remote_nodes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      base_url TEXT UNIQUE NOT NULL,
      token_enc TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_seen TEXT NOT NULL DEFAULT '',
      last_status TEXT NOT NULL DEFAULT 'unknown',
      last_latency_ms INTEGER NOT NULL DEFAULT 0
    );
  `);

  const countSettings = (db.prepare('SELECT COUNT(*) as c FROM settings').get() as { c: number }).c;
  if (countSettings === 0) {
    const insertSetting = db.prepare('INSERT INTO settings (key, val) VALUES (?, ?)');
    insertSetting.run('webhook_url', '');
    insertSetting.run('ram_thresh', '90');
    insertSetting.run('gpu_temp_thresh', '85');
    insertSetting.run('disk_free_gb_thresh', '5');
  }

  const countWorkspaces = (db.prepare('SELECT COUNT(*) as c FROM workspaces').get() as { c: number }).c;
  if (countWorkspaces === 0) {
    const ins = db.prepare('INSERT INTO workspaces (name, urls, command, game_mode) VALUES (?, ?, ?, ?)');
    ins.run('Dev & Coding Mode', 'http://127.0.0.1:3000, https://github.com', 'git status', 0);
    ins.run('Gaming & Focus Mode', 'https://discord.com/app', '', 1);
  }

  const countGames = (db.prepare('SELECT COUNT(*) as c FROM games').get() as { c: number }).c;
  if (countGames === 0) {
    db.prepare('INSERT INTO games (name, launch_target, notes) VALUES (?, ?, ?)').run(
      'Steam Big Picture',
      'steam://open/bigpicture',
      'Launches Steam overlay',
    );
  }

  const countMacros = (db.prepare('SELECT COUNT(*) as c FROM macros').get() as { c: number }).c;
  if (countMacros === 0) {
    const ins = db.prepare('INSERT INTO macros (name, command, description) VALUES (?, ?, ?)');
    const isWin = process.platform === 'win32';
    ins.run('System Info', isWin ? 'systeminfo' : 'uname -a', 'Show OS details');
    ins.run('Open Ports', isWin ? 'netstat -ano | findstr LISTENING' : 'ss -tuln || netstat -tuln', 'Listening ports');
    ins.run('IP Config', isWin ? 'ipconfig' : 'ip addr || ifconfig', 'Network adapters');
    ins.run('Docker PS', 'docker ps -a', 'List containers');
    ins.run('Git Status', 'git status', 'Check repo status');
  }

  const countNotes = (db.prepare('SELECT COUNT(*) as c FROM notes').get() as { c: number }).c;
  if (countNotes === 0) {
    db.prepare('INSERT INTO notes (title, content, updated_at) VALUES (?, ?, ?)').run(
      'NEXUS PC Command Center',
      'Press Ctrl+K on Laptop or tap Search on Mobile to jump anywhere.\n\n- Real-time WebSocket hardware & transfer telemetry.\n- Node.js + Express control plane with Python ML/media bridge.\n- Gemini AI for log triage, SQL synthesis, and OCR vision.',
      nowIso(),
    );
  }

  const countEnvs = (db.prepare('SELECT COUNT(*) as c FROM api_envs').get() as { c: number }).c;
  if (countEnvs === 0) {
    db.prepare('INSERT INTO api_envs (name, vars_json) VALUES (?, ?)').run(
      'Local',
      JSON.stringify({ base_url: 'http://127.0.0.1:3000' }),
    );
  }

  const countBm = (db.prepare('SELECT COUNT(*) as c FROM bookmarks').get() as { c: number }).c;
  if (countBm === 0) {
    const ins = db.prepare('INSERT INTO bookmarks (name, url, category) VALUES (?, ?, ?)');
    ins.run('Localhost 3000', 'http://127.0.0.1:3000', 'Dev');
    ins.run('Ollama API', 'http://127.0.0.1:11434', 'AI');
  }
}

export function nowIso(): string {
  return new Date().toISOString().slice(0, 19);
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT val FROM settings WHERE key = ?').get(key) as { val: string } | undefined;
  return row ? row.val : fallback;
}

export function setSetting(key: string, val: string): void {
  db.prepare(
    'INSERT INTO settings (key, val) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET val = excluded.val',
  ).run(key, String(val));
}

export function auditLog(category: string, action: string, detail = '', status = 'ok'): void {
  try {
    db.prepare('INSERT INTO audit_logs (ts, category, action, detail, status) VALUES (?, ?, ?, ?, ?)').run(
      nowIso(),
      category,
      action,
      String(detail).slice(0, 500),
      status,
    );
  } catch {
    // Non-fatal
  }
}

export function addNotification(level: string, title: string, message: string): void {
  try {
    db.prepare('INSERT INTO notifications (ts, level, title, message, read) VALUES (?, ?, ?, ?, 0)').run(
      nowIso(),
      level,
      title,
      String(message).slice(0, 400),
    );
  } catch {
    // Non-fatal
  }
}
