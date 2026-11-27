import { execFile } from 'node:child_process';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { promisify } from 'node:util';
import { auditLog } from './db.ts';

const execFileAsync = promisify(execFile);

function validateHost(raw: string): string {
  const host = raw.trim();
  if (!/^[a-zA-Z0-9.\-:]+$/.test(host) || host.length > 253) {
    throw new Error('Invalid hostname or IP address');
  }
  return host;
}

function isBlockedPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === '169.254.169.254' || h === 'metadata.google.internal') return true;
  return false;
}

export function validateExternalHttpUrl(rawUrl: string, allowLoopback = false): URL {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported');
  }
  if (isBlockedPrivateHost(parsed.hostname)) {
    throw new Error('Cloud metadata endpoints are blocked');
  }
  if (!allowLoopback) {
    const h = parsed.hostname.toLowerCase();
    if (h === '127.0.0.1' || h === 'localhost' || h === '::1') {
      throw new Error('Loopback host requires explicit local target toggle');
    }
  }
  return parsed;
}

export async function runPing(rawHost: string, count = 4) {
  const host = validateHost(rawHost);
  const c = Math.max(1, Math.min(10, Number(count) || 4));
  const args = process.platform === 'win32' ? ['-n', String(c), host] : ['-c', String(c), host];
  try {
    const { stdout, stderr } = await execFileAsync('ping', args, { timeout: 15000 });
    return { output: stdout + stderr, code: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string; code?: number };
    return { output: (e.stdout || '') + (e.stderr || e.message || ''), code: e.code || 1 };
  }
}

export async function measurePingJitter(rawHost: string, count = 6) {
  const host = validateHost(rawHost);
  const c = Math.max(3, Math.min(15, Number(count) || 6));
  const samples: number[] = [];
  let lost = 0;

  for (let i = 0; i < c; i++) {
    const args = process.platform === 'win32' ? ['-n', '1', '-w', '1000', host] : ['-c', '1', '-W', '1', host];
    try {
      const { stdout } = await execFileAsync('ping', args, { timeout: 2500 });
      const m = stdout.match(/(?:time|waktu|temps|zeit)\s*[=<]\s*([\d.]+)\s*ms/i) || stdout.match(/[=<]\s*([\d.]+)\s*ms/i);
      if (m) samples.push(Number(m[1]));
      else lost++;
    } catch {
      lost++;
    }
  }

  if (!samples.length) {
    return { host, samples: [], avg_ms: 0, min_ms: 0, max_ms: 0, jitter_ms: 0, loss_pct: 100 };
  }
  let diffSum = 0;
  for (let i = 1; i < samples.length; i++) diffSum += Math.abs(samples[i] - samples[i - 1]);
  const jitter = samples.length > 1 ? Number((diffSum / (samples.length - 1)).toFixed(2)) : 0;
  return {
    host,
    samples,
    avg_ms: Number((samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(2)),
    min_ms: Number(Math.min(...samples).toFixed(2)),
    max_ms: Number(Math.max(...samples).toFixed(2)),
    jitter_ms: jitter,
    loss_pct: Number(((lost / c) * 100).toFixed(1)),
  };
}

export async function runTraceroute(rawHost: string) {
  const host = validateHost(rawHost);
  const cmd = process.platform === 'win32' ? 'tracert' : 'traceroute';
  const args = process.platform === 'win32' ? ['-d', '-h', '15', host] : ['-n', '-m', '15', host];
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { timeout: 25000 });
    return { output: stdout + stderr };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { output: (e.stdout || '') + (e.stderr || e.message || 'traceroute unavailable') };
  }
}

export async function dnsLookup(rawHost: string) {
  const host = validateHost(rawHost);
  let ips: string[] = [];
  let reverse: string | null = null;
  let error: string | undefined;
  try {
    const records = await dns.lookup(host, { all: true });
    ips = Array.from(new Set(records.map((r) => r.address))).sort();
    if (ips.length) {
      try {
        const rev = await dns.reverse(ips[0]);
        reverse = rev[0] || null;
      } catch {
        reverse = null;
      }
    }
  } catch (err: unknown) {
    error = (err as Error).message;
  }
  return { host, ips, reverse, error };
}

export function inspectSsl(rawHost: string, port = 443): Promise<Record<string, unknown>> {
  const host = validateHost(rawHost);
  const portNum = Math.max(1, Math.min(65535, Number(port) || 443));
  return new Promise((resolve, reject) => {
    const sock = tls.connect(
      { host, port: portNum, servername: host, rejectUnauthorized: false },
      () => {
        const cert = sock.getPeerCertificate();
        const cipher = sock.getCipher();
        sock.end();
        let daysLeft: number | null = null;
        if (cert.valid_to) {
          const exp = new Date(cert.valid_to).getTime();
          daysLeft = Math.floor((exp - Date.now()) / (1000 * 60 * 60 * 24));
        }
        resolve({
          host,
          port: portNum,
          cipher: cipher?.name || '',
          subject: cert.subject || {},
          issuer: cert.issuer || {},
          notBefore: cert.valid_from || '',
          notAfter: cert.valid_to || '',
          days_left: daysLeft,
          san: cert.subjectaltname || '',
        });
      },
    );
    sock.setTimeout(5000, () => {
      sock.destroy();
      reject(new Error('TLS inspection timed out'));
    });
    sock.on('error', reject);
  });
}

export async function scanHostPorts(rawHost: string, ports: number[]) {
  const host = validateHost(rawHost);
  const limited = ports.filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535).slice(0, 180);
  const commonServices: Record<number, string> = {
    22: 'ssh',
    80: 'http',
    443: 'https',
    3000: 'node',
    3306: 'mysql',
    5432: 'postgres',
    6379: 'redis',
    8000: 'http-alt',
    8080: 'http-proxy',
    11434: 'ollama',
    27017: 'mongodb',
  };
  const results = await Promise.all(
    limited.map(
      (p) =>
        new Promise<{ port: number; service: string } | null>((resolve) => {
          const sock = new net.Socket();
          sock.setTimeout(220);
          sock.once('connect', () => {
            sock.destroy();
            resolve({ port: p, service: commonServices[p] || 'open' });
          });
          sock.once('timeout', () => {
            sock.destroy();
            resolve(null);
          });
          sock.once('error', () => {
            sock.destroy();
            resolve(null);
          });
          sock.connect(p, host);
        }),
    ),
  );
  return results.filter((x): x is { port: number; service: string } => x !== null);
}

export function sendWakeOnLan(macAddr: string, broadcast = '255.255.255.255'): Promise<void> {
  const clean = macAddr.replace(/[^0-9a-fA-F]/g, '');
  if (clean.length !== 12) {
    throw new Error('MAC address must contain 12 hex characters');
  }
  const macBuf = Buffer.from(clean, 'hex');
  const pkt = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i++) {
    macBuf.copy(pkt, 6 + i * 6);
  }
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket('udp4');
    sock.bind(() => {
      sock.setBroadcast(true);
      sock.send(pkt, 0, pkt.length, 9, broadcast || '255.255.255.255', (err) => {
        sock.close();
        if (err) reject(err);
        else {
          auditLog('network', 'wake_on_lan', macAddr);
          resolve();
        }
      });
    });
  });
}

export async function runHttpTester(params: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}) {
  const parsed = validateExternalHttpUrl(params.url, true);
  const method = (params.method || 'GET').toUpperCase();
  const hasBody = Boolean(params.body && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method));
  const t0 = performance.now();
  const res = await fetch(parsed.toString(), {
    method,
    headers: params.headers || {},
    body: hasBody ? params.body : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = (await res.text()).slice(0, 524_288);
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    headers[k] = v;
  });
  return {
    status: res.status,
    ms: Number((performance.now() - t0).toFixed(1)),
    headers,
    body: text,
  };
}

export async function runLoadTest(params: {
  url: string;
  total?: number;
  concurrency?: number;
  method?: string;
}) {
  const parsed = validateExternalHttpUrl(params.url, true);
  const total = Math.max(1, Math.min(200, Number(params.total) || 20));
  const concurrency = Math.max(1, Math.min(30, Number(params.concurrency) || 5));
  const method = (params.method || 'GET').toUpperCase();

  let cursor = 0;
  const results: Array<{ status: number; ms: number }> = [];
  const tStart = performance.now();

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= total) break;
      const t0 = performance.now();
      try {
        const res = await fetch(parsed.toString(), {
          method,
          signal: AbortSignal.timeout(8000),
        });
        await res.arrayBuffer();
        results.push({ status: res.status, ms: performance.now() - t0 });
      } catch {
        results.push({ status: 0, ms: performance.now() - t0 });
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsed = Math.max(0.001, (performance.now() - tStart) / 1000);
  const lats = results.map((r) => r.ms).sort((a, b) => a - b);
  const codes: Record<string, number> = {};
  let errors = 0;
  for (const r of results) {
    codes[String(r.status)] = (codes[String(r.status)] || 0) + 1;
    if (r.status === 0 || r.status >= 500) errors++;
  }
  const p95 = lats[Math.min(lats.length - 1, Math.floor(lats.length * 0.95))] || 0;
  auditLog('qa', 'load_test', `${total} reqs (${concurrency}c) -> ${parsed.toString()}`);

  return {
    total,
    concurrency,
    elapsed_sec: Number(elapsed.toFixed(2)),
    rps: Number((total / elapsed).toFixed(1)),
    avg_ms: Number((lats.reduce((a, b) => a + b, 0) / Math.max(1, lats.length)).toFixed(1)),
    min_ms: Number((lats[0] || 0).toFixed(1)),
    max_ms: Number((lats[lats.length - 1] || 0).toFixed(1)),
    p95_ms: Number(p95.toFixed(1)),
    error_rate_pct: Number(((errors / total) * 100).toFixed(1)),
    status_codes: codes,
  };
}
