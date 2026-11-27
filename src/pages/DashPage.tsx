import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Check, Flame, Play, Plus, RefreshCw, Timer, Trash2 } from 'lucide-react';
import { api, fmtBytes, fmtUptime, postJson } from '../lib/api';
import type { BriefingData, Lang, NotificationItem, PageId, SystemStats } from '../types';

interface WorkspaceRow {
  id: number;
  name: string;
  urls: string;
  command: string;
  game_mode: number;
}

interface PortItem {
  port: number;
  label: string;
  url: string;
}

interface DashPageProps {
  stats: SystemStats | null;
  cpuHist: number[];
  lang: Lang;
  onNavigate: (p: PageId) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function DashPage({ stats, cpuHist, lang, onNavigate, onToast }: DashPageProps) {
  const [briefing, setBriefing] = useState<BriefingData | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([]);
  const [ports, setPorts] = useState<PortItem[]>([]);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);

  const [wsName, setWsName] = useState('');
  const [wsUrls, setWsUrls] = useState('');
  const [wsCmd, setWsCmd] = useState('');
  const [wsGame, setWsGame] = useState(false);

  const [pomSec, setPomSec] = useState(25 * 60);
  const [pomRunning, setPomRunning] = useState(false);

  async function refreshHub() {
    try {
      const [b, w, p, n] = await Promise.all([
        api<BriefingData>('/api/briefing'),
        api<{ workspaces: WorkspaceRow[] }>('/api/workspaces'),
        api<{ ports: PortItem[] }>('/api/ports'),
        api<{ notifications: NotificationItem[] }>('/api/notifications'),
      ]);
      setBriefing(b);
      setWorkspaces(w.workspaces || []);
      setPorts(p.ports || []);
      setNotifs(n.notifications || []);
    } catch {
      // silent during initial mount
    }
  }

  useEffect(() => {
    void refreshHub();
  }, []);

  useEffect(() => {
    if (!pomRunning) return;
    const id = setInterval(() => {
      setPomSec((prev) => {
        if (prev <= 1) {
          setPomRunning(false);
          onToast(lang === 'id' ? 'Sesi fokus selesai!' : 'Focus session complete!');
          return 25 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [pomRunning, lang, onToast]);

  async function addWorkspace(e: FormEvent) {
    e.preventDefault();
    if (!wsName.trim()) return;
    try {
      await postJson('/api/workspaces', {
        name: wsName.trim(),
        urls: wsUrls.trim(),
        command: wsCmd.trim(),
        game_mode: wsGame,
      });
      setWsName('');
      setWsUrls('');
      setWsCmd('');
      setWsGame(false);
      await refreshHub();
      onToast('Workspace saved');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function launchWorkspace(id: number) {
    try {
      const res = await postJson<{ name: string; opened_urls: string[]; cmd_output: string }>('/api/workspaces/launch', {
        id,
      });
      onToast(`Launched ${res.name}${res.cmd_output ? ` — ${res.cmd_output.slice(0, 60)}` : ''}`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function deleteWorkspace(id: number) {
    await postJson('/api/workspaces/delete', { id });
    await refreshHub();
  }

  async function markAllRead() {
    await postJson('/api/notifications/read', {});
    await refreshHub();
  }

  const pts = cpuHist.length > 1 ? cpuHist : [0, 0];
  const sparkPath = pts
    .map((v, idx) => {
      const x = (idx / Math.max(1, pts.length - 1)) * 300;
      const y = 64 - (Math.max(0, Math.min(100, v)) / 100) * 56;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const gpu0 = stats?.gpus?.[0];
  const mm = String(Math.floor(pomSec / 60)).padStart(2, '0');
  const ss = String(pomSec % 60).padStart(2, '0');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Hub Sistem & Harian' : 'System & Daily Hub'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5 font-mono tabular-nums">
            {stats ? `${stats.hostname} · ${stats.os} · ${stats.lan_ip} · Up ${fmtUptime(stats.uptime_sec)}` : 'Connecting telemetry...'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => refreshHub()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161619] hover:bg-[#1e1e22] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {lang === 'id' ? 'Muat Ulang' : 'Refresh'}
        </button>
      </div>

      {/* Live 4 KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4">
          <div className="text-xs font-medium text-zinc-400">CPU Load</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono tabular-nums text-white">
              {stats ? `${stats.cpu_percent}%` : '--'}
            </span>
            <span className="text-xs font-mono text-zinc-500">{stats?.cpu_count || 0} cores</span>
          </div>
          <svg viewBox="0 0 300 68" className="w-full h-12 mt-2 overflow-visible">
            <path d={sparkPath} fill="none" stroke="#1db954" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-zinc-400">Memory Usage</div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="text-2xl font-bold font-mono tabular-nums text-white">
                {stats ? `${stats.mem_percent}%` : '--'}
              </span>
              <span className="text-xs font-mono text-zinc-500 tabular-nums">
                {stats ? `${fmtBytes(stats.mem_used)} / ${fmtBytes(stats.mem_total)}` : '--'}
              </span>
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-[#0b0b0d] overflow-hidden mt-4">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${Math.min(100, stats?.mem_percent || 0)}%` }}
            />
          </div>
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-zinc-400">Network Throughput</div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-white">
              {stats ? `${fmtBytes(stats.net.rx_bps)}/s` : '--'}
            </div>
          </div>
          <div className="text-xs font-mono text-zinc-400 tabular-nums mt-4">
            TX {stats ? `${fmtBytes(stats.net.tx_bps)}/s` : '--'} · Total {stats ? fmtBytes(stats.net.rx_total + stats.net.tx_total) : '--'}
          </div>
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-zinc-400">{gpu0 ? gpu0.name : 'Power & Mode'}</div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-white">
              {gpu0 ? `${gpu0.util}% · ${gpu0.temp_c}°C` : stats?.battery ? `${stats.battery.percent}%` : stats?.game_mode.active ? 'GAME MODE' : 'NORMAL'}
            </div>
          </div>
          <div className="flex items-center justify-between mt-4 text-xs text-zinc-400 font-mono">
            <span>{gpu0 ? `VRAM ${gpu0.vram_used_mb}/${gpu0.vram_total_mb} MB` : stats?.battery ? (stats.battery.plugged ? 'AC Plugged' : 'On Battery') : 'Workstation AC'}</span>
            <button type="button" onClick={() => onNavigate('gaming')} className="text-emerald-400 hover:underline cursor-pointer">
              Optimizer →
            </button>
          </div>
        </div>
      </div>

      {/* Briefing + Pomodoro */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-[#161619] border border-white/[0.08] rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white">{lang === 'id' ? 'Ringkasan Harian' : 'Daily Operational Briefing'}</h2>
            {briefing?.game_mode_active && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 text-[11px] font-semibold">
                <Flame className="w-3 h-3" /> Game Mode Active
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <button type="button" onClick={() => onNavigate('notes')} className="text-left p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] hover:border-white/[0.14] cursor-pointer">
              <div className="text-xs text-zinc-500">To-Do Tasks</div>
              <div className="text-xl font-bold font-mono tabular-nums text-white mt-0.5">{briefing?.todo_count ?? 0}</div>
            </button>
            <button type="button" onClick={() => onNavigate('notes')} className="text-left p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] hover:border-white/[0.14] cursor-pointer">
              <div className="text-xs text-zinc-500">In Progress</div>
              <div className="text-xl font-bold font-mono tabular-nums text-emerald-400 mt-0.5">{briefing?.doing_count ?? 0}</div>
            </button>
            <button type="button" onClick={() => onNavigate('auto')} className="text-left p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] hover:border-white/[0.14] cursor-pointer">
              <div className="text-xs text-zinc-500">Failed Jobs</div>
              <div className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${(briefing?.failed_jobs || 0) > 0 ? 'text-red-400' : 'text-white'}`}>
                {briefing?.failed_jobs ?? 0}
              </div>
            </button>
            <div className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06]">
              <div className="text-xs text-zinc-500">Unread Alerts</div>
              <div className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${(briefing?.unread_notifs || 0) > 0 ? 'text-amber-400' : 'text-white'}`}>
                {briefing?.unread_notifs ?? 0}
              </div>
            </div>
          </div>
          {briefing && briefing.low_disks.length > 0 && (
            <p className="mt-3 text-xs text-amber-400 font-mono">
              Low disk free (&lt;10 GB): {briefing.low_disks.join(', ')}
            </p>
          )}
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Timer className="w-4 h-4 text-emerald-400" />
              Focus Pomodoro
            </h2>
            <div className="flex gap-1 text-[11px] font-mono">
              {[25, 50, 5].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setPomRunning(false);
                    setPomSec(m * 60);
                  }}
                  className="px-2 py-0.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-zinc-300 hover:text-white cursor-pointer"
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>
          <div className="my-3 text-4xl font-bold font-mono tabular-nums text-white tracking-tight text-center">
            {mm}:{ss}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPomRunning((r) => !r)}
              className="flex-1 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              {pomRunning ? 'Pause' : 'Start Focus'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPomRunning(false);
                setPomSec(25 * 60);
              }}
              className="px-3 py-2 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs text-zinc-200 cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* Workspaces & Storage */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">One-Click Workspaces</h2>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {workspaces.map((ws) => (
              <div key={ws.id} className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06]">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-white truncate">
                    {ws.name}
                    {ws.game_mode ? <span className="ml-2 text-xs font-mono text-emerald-400">· Game Mode</span> : null}
                  </div>
                  <div className="text-xs font-mono text-zinc-500 truncate">
                    {[ws.command, ws.urls].filter(Boolean).join(' · ') || 'Empty profile'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => launchWorkspace(ws.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3 h-3" /> Launch
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteWorkspace(ws.id)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-[#1e1e22] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={addWorkspace} className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-white/[0.06]">
            <input
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              placeholder="Workspace name..."
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-emerald-500"
            />
            <input
              value={wsCmd}
              onChange={(e) => setWsCmd(e.target.value)}
              placeholder="Command (optional)..."
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
            />
            <input
              value={wsUrls}
              onChange={(e) => setWsUrls(e.target.value)}
              placeholder="Comma-separated URLs..."
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
            />
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              <input type="checkbox" checked={wsGame} onChange={(e) => setWsGame(e.target.checked)} className="accent-emerald-500" />
              Auto-enable Game Mode
            </label>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Workspace
            </button>
          </form>
        </div>

        <div className="space-y-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5">
            <h2 className="text-sm font-semibold text-white mb-3">Storage Drives</h2>
            <div className="space-y-3">
              {(stats?.disks || []).map((d) => (
                <div key={d.mount} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-zinc-200">{d.mount} <span className="text-zinc-500">· {d.fstype}</span></span>
                    <span className="text-zinc-400">{fmtBytes(d.free)} free · {d.percent}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#0b0b0d] overflow-hidden">
                    <div
                      className={`h-full ${d.percent > 88 ? 'bg-red-500' : 'bg-emerald-500'}`}
                      style={{ width: `${Math.min(100, d.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-white">Local Ports & Capabilities</h2>
              <span className="text-xs font-mono text-zinc-500">{ports.length} active</span>
            </div>
            <div className="text-xs font-mono text-zinc-300 space-y-1.5">
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {ports.map((p) => (
                  <a key={p.port} href={p.url} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline tabular-nums">
                    :{p.port} {p.label}
                  </a>
                ))}
                {ports.length === 0 && <span className="text-zinc-500">No common local service ports open.</span>}
              </div>
              <div className="pt-2 border-t border-white/[0.06] text-zinc-400">
                Tools:{' '}
                {Object.entries(stats?.capabilities || {})
                  .map(([k, ok]) => `${k}:${ok ? 'yes' : 'no'}`)
                  .join(' · ')}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Watchdog Feed */}
      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-400" />
            Watchdog & System Alerts
          </h2>
          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Mark all read
          </button>
        </div>
        <div className="divide-y divide-white/[0.06] max-h-56 overflow-y-auto">
          {notifs.map((n) => (
            <div key={n.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
              <div>
                <span className={`font-semibold ${n.level === 'warn' || n.level === 'err' ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {n.title}
                </span>
                <span className="text-zinc-400 ml-2">{n.message}</span>
              </div>
              <span className="text-zinc-500 font-mono tabular-nums shrink-0">{n.ts.slice(0, 19).replace('T', ' ')}</span>
            </div>
          ))}
          {notifs.length === 0 && <div className="py-4 text-xs text-zinc-500">No system alerts recorded.</div>}
        </div>
      </div>
    </div>
  );
}
