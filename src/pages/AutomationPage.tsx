import { useEffect, useState, type FormEvent } from 'react';
import { BellRing, Clock, Play, Plus, Puzzle, Trash2 } from 'lucide-react';
import { api, postJson } from '../lib/api';
import type { Lang } from '../types';

interface JobRow {
  id: number;
  name: string;
  command: string;
  interval_min: number;
  enabled: number;
  last_run: string;
  last_status: string;
  last_output: string;
}

interface AutomationPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function AutomationPage({ lang, onToast }: AutomationPageProps) {
  const [webhookUrl, setWebhookUrl] = useState('');
  const [ramThresh, setRamThresh] = useState('90');
  const [gpuThresh, setGpuThresh] = useState('85');
  const [diskThresh, setDiskThresh] = useState('5');

  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [jobName, setJobName] = useState('');
  const [jobCmd, setJobCmd] = useState('');
  const [jobInt, setJobInt] = useState('60');

  const [plugins, setPlugins] = useState<Array<{ name: string; description?: string }>>([]);
  const [pluginDir, setPluginDir] = useState('');
  const [pluginOut, setPluginOut] = useState('');

  async function loadAll() {
    const [w, j, p] = await Promise.all([
      api<{ webhook_url: string; ram_thresh: string; gpu_temp_thresh: string; disk_free_gb_thresh: string }>('/api/settings/watchdog'),
      api<{ jobs: JobRow[] }>('/api/jobs'),
      api<{ plugins: Array<{ name: string; description?: string }>; plugin_dir: string }>('/api/plugins'),
    ]);
    setWebhookUrl(w.webhook_url || '');
    setRamThresh(w.ram_thresh || '90');
    setGpuThresh(w.gpu_temp_thresh || '85');
    setDiskThresh(w.disk_free_gb_thresh || '5');
    setJobs(j.jobs || []);
    setPlugins(p.plugins || []);
    setPluginDir(p.plugin_dir || '');
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function saveWatchdog(testWebhook = false) {
    try {
      const res = await postJson<{ webhook_sent?: boolean }>('/api/settings/watchdog', {
        webhook_url: webhookUrl.trim(),
        ram_thresh: ramThresh,
        gpu_temp_thresh: gpuThresh,
        disk_free_gb_thresh: diskThresh,
        test_webhook: testWebhook,
      });
      onToast(testWebhook ? (res.webhook_sent ? 'Test alert delivered' : 'Webhook request failed') : 'Watchdog thresholds saved');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function addJob(e: FormEvent) {
    e.preventDefault();
    if (!jobName.trim() || !jobCmd.trim()) return;
    await postJson('/api/jobs', {
      name: jobName.trim(),
      command: jobCmd.trim(),
      interval_min: Number(jobInt) || 60,
    });
    setJobName('');
    setJobCmd('');
    await loadAll();
  }

  async function runPlugin(name: string) {
    try {
      const res = await postJson<any>('/api/plugins/run', { name, args: {} });
      setPluginOut(JSON.stringify(res, null, 2));
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white">
          {lang === 'id' ? 'Penjadwal & Watchdog' : 'Scheduler & Watchdog'}
        </h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          Configure automated thermal/RAM/disk alerts with Discord/Telegram webhooks, recurring shell jobs, and Python plugins.
        </p>
      </div>

      {/* Watchdog */}
      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <BellRing className="w-4 h-4 text-emerald-400" />
          Watchdog Alert Thresholds & Webhook
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="text-[11px] text-zinc-400 block mb-1">Discord or Telegram Bot Webhook URL</label>
            <input
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://discord.com/api/webhooks/..."
              className="w-full px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="text-[11px] text-zinc-400 block mb-1">RAM % / GPU °C</label>
            <div className="flex gap-2">
              <input
                value={ramThresh}
                onChange={(e) => setRamThresh(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <input
                value={gpuThresh}
                onChange={(e) => setGpuThresh(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
            </div>
          </div>
          <div>
            <label className="text-[11px] text-zinc-400 block mb-1">Min Free Disk (GB)</label>
            <input
              value={diskThresh}
              onChange={(e) => setDiskThresh(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => saveWatchdog(false)}
            className="px-4 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
          >
            Save Rules
          </button>
          <button
            type="button"
            onClick={() => saveWatchdog(true)}
            className="px-4 py-2 rounded-lg bg-[#1e1e22] text-xs text-white cursor-pointer"
          >
            Save & Test Webhook
          </button>
        </div>
      </div>

      {/* Job Scheduler + Python Plugins */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-emerald-400" />
            Recurring Job Scheduler
          </h2>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {jobs.map((j) => (
              <div key={j.id} className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="font-semibold text-white">
                    {j.name} <span className="font-mono text-zinc-500">· every {j.interval_min}m</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await postJson('/api/jobs/toggle', { id: j.id });
                        await loadAll();
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                        j.enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {j.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await postJson('/api/jobs/run', { id: j.id });
                        await loadAll();
                        onToast(`Job ${j.name} finished`);
                      }}
                      className="p-1 rounded bg-[#1e1e22] text-emerald-400 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await postJson('/api/jobs/delete', { id: j.id });
                        await loadAll();
                      }}
                      className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="text-[11px] font-mono text-zinc-400 truncate">{j.command}</div>
                {j.last_status && (
                  <div className="text-[11px] font-mono text-zinc-500 truncate">
                    Last: {j.last_status} · {j.last_output?.slice(0, 80)}
                  </div>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={addJob} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-white/[0.06]">
            <input
              value={jobName}
              onChange={(e) => setJobName(e.target.value)}
              placeholder="Job name"
              className="px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
            <input
              value={jobCmd}
              onChange={(e) => setJobCmd(e.target.value)}
              placeholder="Command"
              className="sm:col-span-2 px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                value={jobInt}
                onChange={(e) => setJobInt(e.target.value)}
                className="w-16 px-2 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <button type="submit" className="flex-1 inline-flex items-center justify-center rounded-lg bg-[#1e1e22] text-white cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Puzzle className="w-4 h-4 text-emerald-400" />
            Python Bridge Plugins
          </h2>
          <div className="text-[11px] font-mono text-zinc-500">Directory: {pluginDir || '~/.nexus_pc/plugins'}</div>
          <div className="space-y-2">
            {plugins.map((p) => (
              <div key={p.name} className="p-2.5 rounded-lg bg-[#0b0b0d] flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono text-white">{p.name}</span>
                  {p.description && <span className="text-zinc-500 ml-2">{p.description}</span>}
                </div>
                <button
                  type="button"
                  onClick={() => runPlugin(p.name)}
                  className="px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-400 font-semibold cursor-pointer"
                >
                  Run
                </button>
              </div>
            ))}
            {plugins.length === 0 && (
              <div className="text-xs text-zinc-500 py-3">Drop `.py` scripts exposing `run(args)` into your plugins folder.</div>
            )}
          </div>
          {pluginOut && (
            <pre className="p-3 rounded-lg bg-[#0b0b0d] font-mono text-xs text-zinc-300 max-h-40 overflow-auto whitespace-pre-wrap">
              {pluginOut}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
