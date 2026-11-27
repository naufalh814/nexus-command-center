import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { addNotification, auditLog, db, getSetting } from './db.ts';

const execFileAsync = promisify(execFile);

interface CpuTimes {
  idle: number;
  total: number;
}

let prevCpu: CpuTimes | null = null;
let prevNet: { ts: number; rx: number; tx: number } | null = null;
const watchdogCooldown = new Map<string, number>();

export const gameState = {
  active: false,
  started_at: null as string | null,
  paused_containers: [] as string[],
  max_gpu_temp: 0,
  peak_ram_pct: 0,
};

function commandExists(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const checker = process.platform === 'win32' ? 'where' : 'which';
    execFile(checker, [cmd], { timeout: 1500 }, (err) => {
      resolve(!err);
    });
  });
}

let cachedCaps: Record<string, boolean> | null = null;
export async function detectCapabilities(): Promise<Record<string, boolean>> {
  if (cachedCaps) return cachedCaps;
  const cmds = ['docker', 'kubectl', 'ssh', 'nvidia-smi', 'rclone', 'git', 'ffmpeg', 'python3'];
  const entries = await Promise.all(cmds.map(async (c) => [c, await commandExists(c)] as const));
  cachedCaps = Object.fromEntries(entries);
  return cachedCaps;
}

function sampleCpuPercent(): number {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
  }
  const cur = { idle, total };
  if (!prevCpu) {
    prevCpu = cur;
    return 0;
  }
  const di = cur.idle - prevCpu.idle;
  const dt = cur.total - prevCpu.total;
  prevCpu = cur;
  if (dt <= 0) return 0;
  return Number(Math.max(0, Math.min(100, (1 - di / dt) * 100)).toFixed(1));
}

function readNetBytes(): { rx: number; tx: number } {
  if (process.platform === 'linux') {
    try {
      const content = fs.readFileSync('/proc/net/dev', 'utf8');
      let rx = 0;
      let tx = 0;
      for (const line of content.split('\n').slice(2)) {
        if (!line.includes(':')) continue;
        const [iface, data] = line.split(':', 2);
        if (iface.trim() === 'lo') continue;
        const cols = data.trim().split(/\s+/);
        if (cols.length >= 9) {
          rx += Number(cols[0]) || 0;
          tx += Number(cols[8]) || 0;
        }
      }
      return { rx, tx };
    } catch {
      return { rx: 0, tx: 0 };
    }
  }
  return { rx: 0, tx: 0 };
}

function sampleNetSpeed() {
  const { rx, tx } = readNetBytes();
  const now = Date.now();
  let rxBps = 0;
  let txBps = 0;
  if (prevNet && (rx > 0 || tx > 0)) {
    const dt = Math.max(0.1, (now - prevNet.ts) / 1000);
    rxBps = Math.max(0, (rx - prevNet.rx) / dt);
    txBps = Math.max(0, (tx - prevNet.tx) / dt);
  }
  prevNet = { ts: now, rx, tx };
  return {
    rx_bps: Number(rxBps.toFixed(1)),
    tx_bps: Number(txBps.toFixed(1)),
    rx_total: rx,
    tx_total: tx,
  };
}

export interface DiskInfo {
  mount: string;
  fstype: string;
  total: number;
  used: number;
  free: number;
  percent: number;
}

async function readDisks(): Promise<DiskInfo[]> {
  if (process.platform !== 'win32') {
    try {
      const { stdout } = await execFileAsync('df', ['-kP'], { timeout: 2500 });
      const seen = new Set<string>();
      const out: DiskInfo[] = [];
      for (const line of stdout.split('\n').slice(1)) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 6) continue;
        const fsName = parts[0];
        const mount = parts[5];
        if (
          fsName.startsWith('tmpfs') ||
          fsName.startsWith('devtmpfs') ||
          fsName === 'udev' ||
          seen.has(mount)
        ) {
          continue;
        }
        const total = (Number(parts[1]) || 0) * 1024;
        const used = (Number(parts[2]) || 0) * 1024;
        const free = (Number(parts[3]) || 0) * 1024;
        if (total <= 0) continue;
        seen.add(mount);
        out.push({
          mount,
          fstype: fsName,
          total,
          used,
          free,
          percent: Number(((used / total) * 100).toFixed(1)),
        });
      }
      if (out.length > 0) return out.slice(0, 6);
    } catch {
      // Fallback below
    }
  }
  try {
    const st = fs.statfsSync('/');
    const total = st.blocks * st.bsize;
    const free = st.bfree * st.bsize;
    const used = Math.max(0, total - free);
    return [
      {
        mount: '/',
        fstype: 'local',
        total,
        used,
        free,
        percent: total > 0 ? Number(((used / total) * 100).toFixed(1)) : 0,
      },
    ];
  } catch {
    return [];
  }
}

export interface GpuInfo {
  index: string;
  name: string;
  util: number;
  vram_used_mb: number;
  vram_total_mb: number;
  temp_c: number;
  driver: string;
}

export async function getGpuStats(): Promise<GpuInfo[]> {
  const caps = await detectCapabilities();
  if (!caps['nvidia-smi']) return [];
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      [
        '--query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu,driver_version',
        '--format=csv,noheader,nounits',
      ],
      { timeout: 2500 },
    );
    return stdout
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const p = line.split(',').map((s) => s.trim());
        return {
          index: p[0] || '0',
          name: p[1] || 'NVIDIA GPU',
          util: Number(p[2]) || 0,
          vram_used_mb: Number(p[3]) || 0,
          vram_total_mb: Number(p[4]) || 1,
          temp_c: Number(p[5]) || 0,
          driver: p[6] || '',
        };
      });
  } catch {
    return [];
  }
}

function getBattery(): { percent: number; plugged: boolean } | null {
  if (process.platform === 'linux') {
    for (const name of ['BAT0', 'BAT1']) {
      const capPath = `/sys/class/power_supply/${name}/capacity`;
      const staPath = `/sys/class/power_supply/${name}/status`;
      if (fs.existsSync(capPath)) {
        try {
          const percent = Number(fs.readFileSync(capPath, 'utf8').trim());
          const sta = fs.existsSync(staPath) ? fs.readFileSync(staPath, 'utf8').trim().toLowerCase() : '';
          return { percent, plugged: sta === 'charging' || sta === 'full' };
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function getLanIp(): string {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const addr of entries) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return addr.address;
      }
    }
  }
  return '127.0.0.1';
}

export async function getSystemStats() {
  const cpuPercent = sampleCpuPercent();
  const memTotal = os.totalmem();
  const memFree = os.freemem();
  const memUsed = Math.max(0, memTotal - memFree);
  const memPercent = memTotal > 0 ? Number(((memUsed / memTotal) * 100).toFixed(1)) : 0;
  const [disks, gpus, capabilities] = await Promise.all([
    readDisks(),
    getGpuStats(),
    detectCapabilities(),
  ]);

  if (gameState.active) {
    gameState.peak_ram_pct = Math.max(gameState.peak_ram_pct, memPercent);
    for (const g of gpus) {
      gameState.max_gpu_temp = Math.max(gameState.max_gpu_temp, g.temp_c);
    }
  }

  return {
    hostname: os.hostname(),
    os: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    node: process.version,
    cpu_count: os.cpus().length || 1,
    cpu_percent: cpuPercent,
    mem_total: memTotal,
    mem_used: memUsed,
    mem_percent: memPercent,
    uptime_sec: Math.floor(os.uptime()),
    battery: getBattery(),
    net: sampleNetSpeed(),
    disks,
    gpus,
    lan_ip: getLanIp(),
    game_mode: {
      active: gameState.active,
      started_at: gameState.started_at,
      paused_containers: [...gameState.paused_containers],
      max_gpu_temp: gameState.max_gpu_temp,
      peak_ram_pct: gameState.peak_ram_pct,
    },
    capabilities,
  };
}

export async function getDailyBriefing() {
  const st = await getSystemStats();
  const todo = (db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status='todo'").get() as { c: number }).c;
  const doing = (db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status='doing'").get() as { c: number }).c;
  const failed = (
    db.prepare("SELECT COUNT(*) as c FROM jobs WHERE last_status != '' AND last_status != 'ok'").get() as {
      c: number;
    }
  ).c;
  const unread = (db.prepare('SELECT COUNT(*) as c FROM notifications WHERE read=0').get() as { c: number }).c;
  const lowDisks = st.disks.filter((d) => d.free < 10 * 1024 ** 3).map((d) => d.mount);
  return {
    todo_count: todo,
    doing_count: doing,
    failed_jobs: failed,
    unread_notifs: unread,
    low_disks: lowDisks,
    uptime_sec: st.uptime_sec,
    game_mode_active: gameState.active,
  };
}

export async function scanLocalPorts() {
  const common: Array<[number, string]> = [
    [22, 'SSH'],
    [80, 'HTTP'],
    [443, 'HTTPS'],
    [3000, 'NEXUS PC'],
    [3306, 'MySQL'],
    [5000, 'Flask'],
    [5173, 'Vite'],
    [5432, 'PostgreSQL'],
    [6379, 'Redis'],
    [8000, 'FastAPI/Django'],
    [8080, 'HTTP Alt'],
    [11434, 'Ollama AI'],
    [1234, 'LM Studio'],
    [27017, 'MongoDB'],
  ];
  const results = await Promise.all(
    common.map(
      ([port, label]) =>
        new Promise<{ port: number; label: string; url: string } | null>((resolve) => {
          const sock = new net.Socket();
          sock.setTimeout(80);
          sock.once('connect', () => {
            sock.destroy();
            resolve({ port, label, url: `http://127.0.0.1:${port}` });
          });
          sock.once('timeout', () => {
            sock.destroy();
            resolve(null);
          });
          sock.once('error', () => {
            sock.destroy();
            resolve(null);
          });
          sock.connect(port, '127.0.0.1');
        }),
    ),
  );
  return results.filter((x): x is { port: number; label: string; url: string } => x !== null);
}

export async function getProcesses() {
  try {
    const { stdout } = await execFileAsync('ps', ['-eo', 'pid,pcpu,pmem,stat,comm'], { timeout: 3000 });
    const procs = stdout
      .split('\n')
      .slice(1)
      .map((line) => line.trim().split(/\s+/))
      .filter((p) => p.length >= 5 && /^\d+$/.test(p[0]))
      .map((p) => ({
        pid: Number(p[0]),
        cpu: Number(p[1]) || 0,
        mem: Number(p[2]) || 0,
        mem_unit: '%',
        status: p[3] || 'running',
        name: p.slice(4).join(' '),
      }));
    procs.sort((a, b) => b.cpu - a.cpu || b.mem - a.mem);
    return procs.slice(0, 150);
  } catch {
    return [];
  }
}

export function killProcess(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) {
    throw new Error('Cannot terminate protected or self process');
  }
  process.kill(pid, 'SIGTERM');
  auditLog('diagnostics', 'kill_process', `PID ${pid}`);
}

export async function getAdvancedDiagnostics() {
  const gpus = await getGpuStats();
  let portMap: string[] = [];
  const services: Array<{ Name: string; Status: string; DisplayName: string }> = [];
  let events = '';

  try {
    const { stdout } = await execFileAsync('sh', ['-c', 'ss -tulnp 2>/dev/null || netstat -tuln 2>/dev/null'], {
      timeout: 3000,
    });
    portMap = stdout.split('\n').filter(Boolean).slice(0, 60);
  } catch {
    portMap = [];
  }

  try {
    if (await commandExists('systemctl')) {
      const { stdout } = await execFileAsync(
        'systemctl',
        ['list-units', '--type=service', '--no-pager', '--plain'],
        { timeout: 3000 },
      );
      for (const line of stdout.split('\n').slice(0, 40)) {
        const p = line.trim().split(/\s+/);
        if (p.length >= 4) {
          services.push({ Name: p[0], Status: p[2], DisplayName: p.slice(4).join(' ') });
        }
      }
    }
  } catch {
    // ignore
  }

  try {
    if (await commandExists('journalctl')) {
      const { stdout } = await execFileAsync('journalctl', ['-p', 'err', '-n', '15', '--no-pager'], {
        timeout: 3000,
      });
      events = stdout;
    }
  } catch {
    events = '';
  }

  return { port_map: portMap, services, events: events || 'No system error logs captured.', gpus };
}

export async function generateDiagnosticReport(): Promise<string> {
  const [st, diag, ports] = await Promise.all([getSystemStats(), getAdvancedDiagnostics(), scanLocalPorts()]);
  const lines = [
    'NEXUS PC — SYSTEM DIAGNOSTIC REPORT',
    `Generated : ${new Date().toISOString()}`,
    `Hostname  : ${st.hostname} | OS: ${st.os} (${st.arch})`,
    `CPU       : ${st.cpu_percent}% (${st.cpu_count} cores)`,
    `Memory    : ${st.mem_percent}% (${st.mem_used} / ${st.mem_total} bytes)`,
    `LAN IP    : ${st.lan_ip} | Uptime: ${st.uptime_sec}s`,
    '',
    '--- STORAGE DRIVES ---',
    ...st.disks.map((d) => `${d.mount} (${d.fstype}): ${d.percent}% used (${d.free} bytes free)`),
  ];
  if (diag.gpus.length) {
    lines.push('', '--- NVIDIA GPUs ---');
    for (const g of diag.gpus) {
      lines.push(`GPU ${g.index} ${g.name}: ${g.util}% | VRAM ${g.vram_used_mb}/${g.vram_total_mb} MB | ${g.temp_c} C`);
    }
  }
  lines.push('', '--- ACTIVE LOCAL PORTS ---');
  for (const p of ports) lines.push(`:${p.port} -> ${p.label}`);
  lines.push('', '--- SOCKET CONNECTIONS ---', ...diag.port_map.slice(0, 30));
  lines.push('', '--- RECENT SYSTEM ERRORS ---', diag.events);
  return lines.join('\n');
}

export async function toggleGameMode(enable: boolean, pauseDocker = true) {
  const actions: string[] = [];
  const caps = await detectCapabilities();
  if (enable) {
    gameState.active = true;
    gameState.started_at = new Date().toISOString();
    gameState.max_gpu_temp = 0;
    gameState.peak_ram_pct = 0;
    if (pauseDocker && caps.docker) {
      try {
        const { stdout } = await execFileAsync('docker', ['ps', '-q'], { timeout: 4000 });
        const ids = stdout.trim().split(/\s+/).filter(Boolean);
        if (ids.length) {
          await execFileAsync('docker', ['stop', ...ids], { timeout: 15000 });
          gameState.paused_containers = ids;
          actions.push(`Paused ${ids.length} Docker container(s)`);
        }
      } catch {
        // ignore
      }
    }
    if (!actions.length) actions.push('High-focus performance telemetry tracking enabled');
    auditLog('gaming', 'game_mode_on', actions.join('; '));
  } else {
    if (gameState.paused_containers.length && caps.docker) {
      try {
        await execFileAsync('docker', ['start', ...gameState.paused_containers], { timeout: 15000 });
        actions.push(`Resumed ${gameState.paused_containers.length} Docker container(s)`);
      } catch {
        // ignore
      }
    }
    actions.push(`Session Peak: ${gameState.max_gpu_temp}°C GPU / ${gameState.peak_ram_pct}% RAM`);
    gameState.paused_containers = [];
    gameState.active = false;
    gameState.started_at = null;
    auditLog('gaming', 'game_mode_off', actions.join('; '));
  }
  return { active: gameState.active, actions, state: { ...gameState } };
}

export async function cleanShaderCache() {
  const cacheHome = path.join(os.homedir(), '.cache');
  const targets = [
    path.join(cacheHome, 'mesa_shader_cache'),
    path.join(cacheHome, 'nvidia'),
    path.join(cacheHome, 'radv_builtin_shaders'),
    path.join(cacheHome, 'shader-cache'),
  ];
  let freedBytes = 0;
  let removedItems = 0;
  for (const dir of targets) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        const st = fs.statSync(full);
        freedBytes += st.size;
        fs.rmSync(full, { recursive: true, force: true });
        removedItems++;
      }
    } catch {
      // ignore permission errors
    }
  }
  auditLog('gaming', 'clean_cache', `Freed ${freedBytes} bytes (${removedItems} items)`);
  return { freed_bytes: freedBytes, removed_items: removedItems };
}

export async function sendWebhookAlert(title: string, message: string): Promise<boolean> {
  const url = getSetting('webhook_url', '').trim();
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const isTelegram = parsed.hostname.includes('api.telegram.org');
    const body = isTelegram
      ? JSON.stringify({ text: `[ALERT] *${title}*\n${message}`, parse_mode: 'Markdown' })
      : JSON.stringify({ content: `[ALERT] **${title}** — ${message}` });
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'NEXUS-PC' },
      body,
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function runWatchdogTick(onNotify?: (notif: { level: string; title: string; message: string }) => void) {
  try {
    const st = await getSystemStats();
    const now = Date.now();
    const ramThresh = Number(getSetting('ram_thresh', '90')) || 90;
    const gpuThresh = Number(getSetting('gpu_temp_thresh', '85')) || 85;
    const diskGbThresh = Number(getSetting('disk_free_gb_thresh', '5')) || 5;

    if (st.mem_percent >= ramThresh && now - (watchdogCooldown.get('ram') || 0) > 300_000) {
      watchdogCooldown.set('ram', now);
      const msg = `RAM usage reached ${st.mem_percent}% (threshold ${ramThresh}%)`;
      addNotification('warn', 'High Memory Alert', msg);
      void sendWebhookAlert('High Memory Alert', msg);
      onNotify?.({ level: 'warn', title: 'High Memory Alert', message: msg });
    }

    for (const g of st.gpus) {
      if (g.temp_c >= gpuThresh && now - (watchdogCooldown.get(`gpu:${g.index}`) || 0) > 180_000) {
        watchdogCooldown.set(`gpu:${g.index}`, now);
        const msg = `${g.name} reached ${g.temp_c}°C (threshold ${gpuThresh}°C)`;
        addNotification('warn', 'GPU Thermal Alert', msg);
        void sendWebhookAlert('GPU Thermal Alert', msg);
        onNotify?.({ level: 'warn', title: 'GPU Thermal Alert', message: msg });
      }
    }

    for (const d of st.disks) {
      const freeGb = d.free / 1024 ** 3;
      if (freeGb < diskGbThresh && now - (watchdogCooldown.get(`disk:${d.mount}`) || 0) > 600_000) {
        watchdogCooldown.set(`disk:${d.mount}`, now);
        const msg = `Drive ${d.mount} has only ${freeGb.toFixed(1)} GB free`;
        addNotification('warn', 'Low Disk Space', msg);
        void sendWebhookAlert('Low Disk Space', msg);
        onNotify?.({ level: 'warn', title: 'Low Disk Space', message: msg });
      }
    }
  } catch {
    // Non-fatal
  }
}
