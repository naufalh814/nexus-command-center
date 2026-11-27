import { useEffect, useState } from 'react';
import { Cpu, Download, RefreshCw, Skull } from 'lucide-react';
import { api, downloadTextBlob, getMemoryToken, postJson, resolveApiUrl } from '../lib/api';
import type { GpuInfo, Lang } from '../types';

interface ProcessRow {
  pid: number;
  cpu: number;
  mem: number;
  mem_unit: string;
  status: string;
  name: string;
}

interface DiagnosticsResp {
  port_map: string[];
  services: Array<{ Name: string; Status: string; DisplayName: string }>;
  events: string;
  gpus: GpuInfo[];
}

interface DiagnosticsPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function DiagnosticsPage({ lang, onToast }: DiagnosticsPageProps) {
  const [diag, setDiag] = useState<DiagnosticsResp | null>(null);
  const [procs, setProcs] = useState<ProcessRow[]>([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(false);

  async function refreshAll() {
    setLoading(true);
    try {
      const [d, p] = await Promise.all([
        api<DiagnosticsResp>('/api/diagnostics'),
        api<{ processes: ProcessRow[] }>('/api/processes'),
      ]);
      setDiag(d);
      setProcs(p.processes || []);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshAll();
  }, []);

  async function exportReport() {
    try {
      const res = await fetch(resolveApiUrl('/api/diagnostics/report'), {
        headers: { Authorization: `Bearer ${getMemoryToken()}` },
      });
      if (!res.ok) throw new Error('Failed to generate report');
      const txt = await res.text();
      downloadTextBlob(txt, 'nexus_diagnostic_report.txt', 'text/plain');
      onToast('Diagnostic report downloaded');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function terminatePid(pid: number, name: string) {
    try {
      await postJson('/api/process/kill', { pid });
      onToast(`Sent SIGTERM to ${name} (${pid})`);
      await refreshAll();
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  const q = filter.trim().toLowerCase();
  const visibleProcs = procs.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || String(p.pid).includes(q),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Diagnostik & GPU' : 'Diagnostics & GPU'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            {lang === 'id'
              ? 'Daftar proses langsung, peta soket aktif, layanan OS, dan laporan diagnostik.'
              : 'Live OS process inspector, active socket map, systemd units, and GPU telemetry.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refreshAll}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161619] hover:bg-[#1e1e22] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Report
          </button>
        </div>
      </div>

      {diag && diag.gpus.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {diag.gpus.map((g) => (
            <div key={g.index} className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-white flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-emerald-400" />
                  {g.name}
                </div>
                <div className="text-xs font-mono text-zinc-500 mt-1">
                  Driver {g.driver} · VRAM {g.vram_used_mb}/{g.vram_total_mb} MB
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-lg font-bold text-white">{g.util}%</div>
                <div className="text-xs text-emerald-400">{g.temp_c}°C</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Process Explorer */}
      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">Running Processes ({visibleProcs.length})</h2>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter process name or PID..."
            className="w-64 px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="text-zinc-500 border-b border-white/[0.08] sticky top-0 bg-[#161619]">
              <tr>
                <th className="py-2 pr-3">PID</th>
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">CPU %</th>
                <th className="py-2 pr-3">MEM %</th>
                <th className="py-2 pr-3">State</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {visibleProcs.map((p) => (
                <tr key={p.pid} className="hover:bg-[#1e1e22]/60">
                  <td className="py-1.5 pr-3 text-zinc-400">{p.pid}</td>
                  <td className="py-1.5 pr-3 text-zinc-100 font-sans">{p.name}</td>
                  <td className="py-1.5 pr-3 text-emerald-400">{p.cpu.toFixed(1)}%</td>
                  <td className="py-1.5 pr-3 text-zinc-300">{p.mem.toFixed(1)}%</td>
                  <td className="py-1.5 pr-3 text-zinc-500">{p.status}</td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      onClick={() => terminatePid(p.pid, p.name)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/10 hover:bg-red-500/20 text-red-400 cursor-pointer"
                    >
                      <Skull className="w-3 h-3" /> Kill
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Socket Map, Services & Errors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-white">Active Socket Listeners</h2>
          <pre className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] font-mono text-[11px] text-zinc-300 max-h-64 overflow-auto whitespace-pre-wrap">
            {diag?.port_map?.length ? diag.port_map.join('\n') : 'No socket entries captured.'}
          </pre>
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-white">System Error Logs & Services</h2>
          <pre className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] font-mono text-[11px] text-zinc-300 max-h-40 overflow-auto whitespace-pre-wrap">
            {diag?.events || 'No errors logged.'}
          </pre>
          {diag?.services && diag.services.length > 0 && (
            <div className="max-h-24 overflow-y-auto text-xs font-mono divide-y divide-white/[0.05]">
              {diag.services.slice(0, 20).map((s) => (
                <div key={s.Name} className="py-1 flex justify-between text-zinc-400">
                  <span className="truncate">{s.Name}</span>
                  <span className={s.Status === 'active' ? 'text-emerald-400' : 'text-zinc-500'}>{s.Status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
