import type { Request, Response } from 'express';
import { decryptNodeSecret, encryptNodeSecret } from './auth.ts';
import { auditLog, db, nowIso } from './db.ts';

export interface RemoteNodeRow {
  id: number;
  name: string;
  base_url: string;
  token_enc: string;
  created_at: string;
  last_seen: string;
  last_status: string;
  last_latency_ms: number;
}

export interface RemoteNodePublic {
  id: number;
  name: string;
  base_url: string;
  has_token: boolean;
  created_at: string;
  last_seen: string;
  last_status: string;
  last_latency_ms: number;
}

function toPublicNode(row: RemoteNodeRow): RemoteNodePublic {
  return {
    id: row.id,
    name: row.name,
    base_url: row.base_url,
    has_token: Boolean(row.token_enc),
    created_at: row.created_at,
    last_seen: row.last_seen,
    last_status: row.last_status,
    last_latency_ms: row.last_latency_ms,
  };
}

function isMetadataHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === '169.254.169.254' ||
    h.startsWith('169.254.') ||
    h === 'metadata.google.internal' ||
    h === 'metadata.goog' ||
    h === 'fd00:ec2::254' ||
    h === '0.0.0.0'
  ) {
    return true;
  }
  return false;
}

export function validateNodeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new Error('Node URL is required');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    throw new Error('Invalid node URL format');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// protocols are supported');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in node URL are not allowed');
  }
  if (isMetadataHost(parsed.hostname)) {
    throw new Error('Blocked metadata host address');
  }
  return parsed.origin;
}

export function listRemoteNodes(): RemoteNodePublic[] {
  const rows = db.prepare('SELECT * FROM remote_nodes ORDER BY id DESC').all() as RemoteNodeRow[];
  return rows.map(toPublicNode);
}

export function upsertRemoteNode(input: {
  name?: string;
  base_url: string;
  token?: string;
}): RemoteNodePublic {
  const baseUrl = validateNodeBaseUrl(input.base_url);
  const label = (input.name || '').trim() || new URL(baseUrl).hostname;
  const rawToken = (input.token || '').trim();
  const existing = db.prepare('SELECT * FROM remote_nodes WHERE base_url = ?').get(baseUrl) as
    | RemoteNodeRow
    | undefined;

  if (existing) {
    const nextEnc = rawToken ? encryptNodeSecret(rawToken) : existing.token_enc;
    db.prepare('UPDATE remote_nodes SET name = ?, token_enc = ? WHERE id = ?').run(
      label,
      nextEnc,
      existing.id,
    );
    const updated = db.prepare('SELECT * FROM remote_nodes WHERE id = ?').get(existing.id) as RemoteNodeRow;
    auditLog('nodes', 'update_node', `${label} (${baseUrl})`);
    return toPublicNode(updated);
  }

  const enc = rawToken ? encryptNodeSecret(rawToken) : '';
  const createdAt = nowIso();
  const info = db
    .prepare(
      'INSERT INTO remote_nodes (name, base_url, token_enc, created_at, last_seen, last_status, last_latency_ms) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(label, baseUrl, enc, createdAt, '', 'unknown', 0);
  const inserted = db
    .prepare('SELECT * FROM remote_nodes WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as RemoteNodeRow;
  auditLog('nodes', 'register_node', `${label} (${baseUrl})`);
  return toPublicNode(inserted);
}

export function deleteRemoteNode(id: number): boolean {
  const res = db.prepare('DELETE FROM remote_nodes WHERE id = ?').run(id);
  if (res.changes > 0) {
    auditLog('nodes', 'delete_node', `id=${id}`);
  }
  return res.changes > 0;
}

export async function pingRemoteNode(id: number): Promise<RemoteNodePublic> {
  const row = db.prepare('SELECT * FROM remote_nodes WHERE id = ?').get(id) as RemoteNodeRow | undefined;
  if (!row) {
    throw new Error('Node not found');
  }
  const t0 = performance.now();
  let status = 'offline';
  let latencyMs = 0;

  try {
    const base = validateNodeBaseUrl(row.base_url);
    const res = await fetch(`${base}/api/health`, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      status = 'online';
      latencyMs = Math.max(1, Math.round(performance.now() - t0));
    }
  } catch {
    status = 'offline';
    latencyMs = 0;
  }

  const seen = status === 'online' ? nowIso() : row.last_seen;
  db.prepare('UPDATE remote_nodes SET last_seen = ?, last_status = ?, last_latency_ms = ? WHERE id = ?').run(
    seen,
    status,
    latencyMs,
    id,
  );

  const updated = db.prepare('SELECT * FROM remote_nodes WHERE id = ?').get(id) as RemoteNodeRow;
  return toPublicNode(updated);
}

export async function pingAllRemoteNodes(): Promise<RemoteNodePublic[]> {
  const rows = db.prepare('SELECT id FROM remote_nodes ORDER BY id DESC').all() as Array<{ id: number }>;
  return Promise.all(rows.map((r) => pingRemoteNode(r.id)));
}

let monitorTimer: ReturnType<typeof setInterval> | null = null;

export function startNodeHealthMonitor(): void {
  if (monitorTimer) return;
  monitorTimer = setInterval(() => {
    void pingAllRemoteNodes().catch(() => {});
  }, 30_000);
}

export async function proxyToNode(
  nodeId: number,
  subPathRaw: string,
  req: Request,
  res: Response,
): Promise<void> {
  const row = db.prepare('SELECT * FROM remote_nodes WHERE id = ?').get(nodeId) as RemoteNodeRow | undefined;
  if (!row) {
    res.status(404).json({ error: 'Remote node not found' });
    return;
  }

  const cleanedSub = String(subPathRaw || '').replace(/^\/+/, '');
  if (!cleanedSub || cleanedSub.includes('..') || cleanedSub.includes('\\')) {
    res.status(400).json({ error: 'Invalid proxy target path' });
    return;
  }

  const normalizedApiPath = cleanedSub.startsWith('api/') ? `/${cleanedSub}` : `/api/${cleanedSub}`;
  if (normalizedApiPath.startsWith('/api/nodes') || normalizedApiPath === '/api/auth/setup') {
    res.status(403).json({ error: 'Path cannot be proxied through node relay' });
    return;
  }

  let targetOrigin: string;
  try {
    targetOrigin = validateNodeBaseUrl(row.base_url);
  } catch (err: unknown) {
    res.status(400).json({ error: (err as Error).message });
    return;
  }

  const qsIndex = req.originalUrl.indexOf('?');
  const querySuffix = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : '';
  const targetUrl = `${targetOrigin}${normalizedApiPath}${querySuffix}`;

  const headers: Record<string, string> = {};
  const overrideAuth = String(req.headers['x-node-authorization'] || '').trim();
  const storedToken = decryptNodeSecret(row.token_enc);
  if (overrideAuth) {
    headers.Authorization = overrideAuth.startsWith('Bearer ') ? overrideAuth : `Bearer ${overrideAuth}`;
  } else if (storedToken) {
    headers.Authorization = `Bearer ${storedToken}`;
  }

  const reqCt = String(req.headers['content-type'] || '');
  let body: BodyInit | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (Buffer.isBuffer(req.body)) {
      body = Uint8Array.from(req.body).buffer;
      if (reqCt) headers['Content-Type'] = reqCt;
    } else if (req.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(req.body);
    }
  }

  for (const passHeader of ['x-target-dir', 'x-filename', 'x-source']) {
    const v = req.headers[passHeader];
    if (typeof v === 'string' && v) headers[passHeader] = v;
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });

    const contentType = upstream.headers.get('content-type') || 'application/json';
    res.status(upstream.status);
    res.setHeader('Content-Type', contentType);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err: unknown) {
    res.status(502).json({ error: `Node relay error (${row.name}): ${(err as Error).message}` });
  }
}
