import { useEffect, useState, type FormEvent } from 'react';
import { Activity, Eraser, Flame, Gamepad2, Play, Plus, Trash2 } from 'lucide-react';
import { api, fmtBytes, postJson } from '../lib/api';
import type { GameModeState, GpuInfo, Lang } from '../types';

interface GameRow {
  id: number;
  name: string;
  launch_target: string;
  notes: string;
}

interface PingJitterResult {
  host: string;
  samples: number[];
  avg_ms: number;
  min_ms: number;
  max_ms: number;
  jitter_ms: number;
  loss_pct: number;
}

interface GamingPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function GamingPage({ lang, onToast }: GamingPageProps) {
  const [state, setState] = useState<GameModeState>({
    active: false,
    started_at: null,
    paused_containers: [],
    max_gpu_temp: 0,
    peak_ram_pct: 0,
  });
  const [games, setGames] = useState<GameRow[]>([]);
  const [gpus, setGpus] = useState<GpuInfo[]>([]);
  const [pauseDocker, setPauseDocker] = useState(true);

  const [pingHost, setPingHost] = useState('1.1.1.1');
  const [pingRes, setPingRes] = useState<PingJitterResult | null>(null);
  const [pingBusy, setPingBusy] = useState(false);

  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [notes, setNotes] = useState('');

  async function loadOverview() {
    try {
      const d = await api<{ state: GameModeState; games: GameRow[]; gpus: GpuInfo[] }>('/api/gaming/overview');
      setState(d.state);
      setGames(d.games || []);
      setGpus(d.gpus || []);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function toggleMode() {
    try {
      const res = await postJson<{ active: boolean; actions: string[]; state: GameModeState }>('/api/gaming/mode', {
        enable: !state.active,
        pause_docker: pauseDocker,
      });
      setState(res.state);
      onToast(res.actions.join(' · '));
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function cleanCache() {
    try {
      const res = await postJson<{ freed_bytes: number; removed_items: number }>('/api/gaming/clean_cache', {});
      onToast(`Cleaned ${res.removed_items} shader items (${fmtBytes(res.freed_bytes)} freed)`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function runPingJitter(e: FormEvent) {
    e.preventDefault();
    setPingBusy(true);
    try {
      const res = await postJson<PingJitterResult>('/api/gaming/ping_jitter', { host: pingHost, count: 8 });
      setPingRes(res);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setPingBusy(false);
    }
  }

  async function addGame(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !target.trim()) return;
    try {
      await postJson('/api/gaming/games', { name: name.trim(), launch_target: target.trim(), notes: notes.trim() });
      setName('');
      setTarget('');
      setNotes('');
      await loadOverview();
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function launchGame(launchTarget: string) {
    try {
      await postJson('/api/gaming/games/launch', { launch_target: launchTarget, auto_game_mode: true });
      await loadOverview();
      onToast(`Prepared launch target: ${launchTarget}`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function deleteGame(id: number) {
    await postJson('/api/gaming/games/delete', { id });
    await loadOverview();
  }

  const samples = pingRes?.samples || [];
  const maxPing = Math.max(20, ...samples);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Pengoptimal Gaming' : 'Gaming Optimizer'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            {lang === 'id'
              ? 'Kontrol Game Mode, pembersihan cache shader, dan uji ping/jitter real-time.'
              : 'Toggle Game Mode, inspect thermal peaks, clear shader caches, and measure route jitter.'}
          </p>
        </div>

        <button
          type="button"
          onClick={cleanCache}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#161619] hover:bg-[#1e1e22] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer"
        >
          <Eraser className="w-3.5 h-3.5 text-emerald-400" />
          Clean Shader Cache
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white flex items-center gap-2">
                <Flame className={`w-4 h-4 ${state.active ? 'text-emerald-400' : 'text-zinc-500'}`} />
                Game Mode Engine
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                  state.active ? 'bg-emerald-500/15 text-emerald-400' : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {state.active ? 'ACTIVE' : 'STANDBY'}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 font-mono tabular-nums text-xs">
              <div className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06]">
                <div className="text-zinc-500">Peak GPU Temp</div>
                <div className="text-lg font-bold text-white mt-0.5">{state.max_gpu_temp}°C</div>
              </div>
              <div className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06]">
                <div className="text-zinc-500">Peak RAM</div>
                <div className="text-lg font-bold text-white mt-0.5">{state.peak_ram_pct}%</div>
              </div>
            </div>

            <label className="mt-4 flex items-center gap-2 text-xs text-zinc-400">
              <input
                type="checkbox"
                checked={pauseDocker}
                onChange={(e) => setPauseDocker(e.target.checked)}
                className="accent-emerald-500"
              />
              Pause Docker containers while active
            </label>
          </div>

          <button
            type="button"
            onClick={toggleMode}
            className={`mt-5 w-full py-2.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
              state.active
                ? 'bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500/30'
                : 'bg-[#1db954] hover:bg-[#1ed760] text-[#06140a]'
            }`}
          >
            {state.active ? 'Disable Game Mode & Resume' : 'Activate Game Mode'}
          </button>
        </div>

        <div className="lg:col-span-2 bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              Game Server Ping & Jitter Analyzer
            </h2>
            <form onSubmit={runPingJitter} className="flex gap-2">
              <input
                value={pingHost}
                onChange={(e) => setPingHost(e.target.value)}
                placeholder="1.1.1.1 or server IP"
                className="px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={pingBusy}
                className="px-3.5 py-1.5 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {pingBusy ? 'Probing...' : 'Test Jitter'}
              </button>
            </form>
          </div>

          {pingRes ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                <div className="p-2.5 rounded-lg bg-[#0b0b0d]">
                  <span className="text-zinc-500 block">Avg Ping</span>
                  <span className="text-base font-bold text-white">{pingRes.avg_ms} ms</span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0b0b0d]">
                  <span className="text-zinc-500 block">Jitter</span>
                  <span className="text-base font-bold text-emerald-400">{pingRes.jitter_ms} ms</span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0b0b0d]">
                  <span className="text-zinc-500 block">Min / Max</span>
                  <span className="text-base font-bold text-white">
                    {pingRes.min_ms} / {pingRes.max_ms} ms
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0b0b0d]">
                  <span className="text-zinc-500 block">Packet Loss</span>
                  <span className={`text-base font-bold ${pingRes.loss_pct > 0 ? 'text-red-400' : 'text-white'}`}>
                    {pingRes.loss_pct}%
                  </span>
                </div>
              </div>

              <svg viewBox="0 0 400 90" className="w-full h-24 bg-[#0b0b0d] rounded-lg p-2">
                {samples.map((ms, idx) => {
                  const bw = 380 / Math.max(1, samples.length) - 6;
                  const x = 10 + idx * (380 / Math.max(1, samples.length));
                  const h = Math.max(6, (ms / maxPing) * 66);
                  return (
                    <g key={idx}>
                      <rect x={x} y={76 - h} width={Math.max(8, bw)} height={h} rx="3" fill="#1db954" />
                      <text x={x + Math.max(8, bw) / 2} y="87" fontSize="8" fill="#71717a" textAnchor="middle">
                        {ms}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-zinc-500">
              Run a jitter test against your game region IP (e.g. 1.1.1.1, 8.8.8.8, or Singapore server).
            </div>
          )}

          {gpus.length > 0 && (
            <div className="pt-2 border-t border-white/[0.06] grid sm:grid-cols-2 gap-3 text-xs font-mono">
              {gpus.map((g) => (
                <div key={g.index} className="p-2.5 rounded-lg bg-[#0b0b0d] flex justify-between">
                  <span className="text-zinc-200">{g.name}</span>
                  <span className="text-emerald-400 tabular-nums">
                    {g.util}% · {g.temp_c}°C · {g.vram_used_mb}/{g.vram_total_mb}MB
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Game Library */}
      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <Gamepad2 className="w-4 h-4 text-emerald-400" />
          Game & Launcher Library
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {games.map((g) => (
            <div key={g.id} className="p-3.5 rounded-lg bg-[#0b0b0d] border border-white/[0.06] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{g.name}</div>
                <div className="text-xs font-mono text-zinc-500 truncate">{g.launch_target}</div>
                {g.notes && <div className="text-xs text-zinc-400 mt-0.5 truncate">{g.notes}</div>}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => launchGame(g.launch_target)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 text-xs font-semibold cursor-pointer"
                >
                  <Play className="w-3 h-3" /> Play
                </button>
                <button
                  type="button"
                  onClick={() => deleteGame(g.id)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={addGame} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-white/[0.06]">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Game title..."
            className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-emerald-500"
          />
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="URI or executable (steam://...)"
            className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
          />
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes..."
            className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Game
          </button>
        </form>
      </div>
    </div>
  );
}
