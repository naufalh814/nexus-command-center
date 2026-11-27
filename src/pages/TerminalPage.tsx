import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Play, Plus, Terminal, Trash2 } from 'lucide-react';
import { api, postJson } from '../lib/api';
import type { Lang } from '../types';

interface MacroRow {
  id: number;
  name: string;
  command: string;
  description: string;
}

interface TerminalPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function TerminalPage({ lang, onToast }: TerminalPageProps) {
  const [macros, setMacros] = useState<MacroRow[]>([]);
  const [cwd, setCwd] = useState('~');
  const [cmd, setCmd] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [logs, setLogs] = useState<Array<{ cmd: string; cwd: string; output: string; code: number }>>([]);
  const [running, setRunning] = useState(false);

  const [mName, setMName] = useState('');
  const [mCmd, setMCmd] = useState('');
  const [mDesc, setMDesc] = useState('');

  async function loadMacros() {
    const d = await api<{ macros: MacroRow[]; cwd: string }>('/api/macros');
    setMacros(d.macros || []);
    if (d.cwd) setCwd(d.cwd);
  }

  useEffect(() => {
    void loadMacros();
  }, []);

  async function execCommand(rawCmd: string) {
    const command = rawCmd.trim();
    if (!command) return;
    setRunning(true);
    setHistory((prev) => [command, ...prev.slice(0, 49)]);
    setHistIdx(-1);
    try {
      const res = await postJson<{ stdout: string; stderr: string; code: number; cwd: string }>('/api/terminal/exec', {
        command,
      });
      setCwd(res.cwd || cwd);
      const output = [res.stdout, res.stderr].filter(Boolean).join('') || `(exit ${res.code})`;
      setLogs((prev) => [...prev.slice(-30), { cmd: command, cwd: res.cwd || cwd, output, code: res.code }]);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setRunning(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cur = cmd;
    setCmd('');
    void execCommand(cur);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault();
      const next = Math.min(history.length - 1, histIdx + 1);
      setHistIdx(next);
      setCmd(history[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx <= 0) {
        setHistIdx(-1);
        setCmd('');
      } else {
        const next = histIdx - 1;
        setHistIdx(next);
        setCmd(history[next]);
      }
    }
  }

  async function addMacro(e: FormEvent) {
    e.preventDefault();
    if (!mName.trim() || !mCmd.trim()) return;
    await postJson('/api/macros', { name: mName.trim(), command: mCmd.trim(), description: mDesc.trim() });
    setMName('');
    setMCmd('');
    setMDesc('');
    await loadMacros();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white">
          {lang === 'id' ? 'Terminal & Makro' : 'Terminal & Macros'}
        </h1>
        <p className="text-xs text-zinc-400 mt-0.5 font-mono">CWD: {cwd}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex flex-col h-[520px]">
          <div className="flex-1 overflow-y-auto bg-[#0b0b0d] border border-white/[0.06] rounded-lg p-3 font-mono text-xs space-y-3">
            {logs.map((entry, idx) => (
              <div key={idx} className="space-y-1">
                <div className="text-emerald-400">
                  <span className="text-zinc-500">{entry.cwd} $</span> {entry.cmd}
                </div>
                <pre className={`whitespace-pre-wrap ${entry.code !== 0 ? 'text-red-300' : 'text-zinc-200'}`}>
                  {entry.output}
                </pre>
              </div>
            ))}
            {logs.length === 0 && (
              <div className="text-zinc-500">
                Execute shell commands or click a saved macro. Supports persistent `cd` and Up/Down history.
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
            <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08]">
              <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <input
                value={cmd}
                onChange={(e) => setCmd(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type command (e.g. ls -la, git status, cd ~/Downloads)..."
                className="w-full bg-transparent font-mono text-xs text-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={running}
              className="px-4 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {running ? 'Running...' : 'Run'}
            </button>
          </form>
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 space-y-3 flex flex-col">
          <h2 className="text-sm font-semibold text-white">One-Click Command Macros</h2>
          <div className="flex-1 space-y-2 max-h-72 overflow-y-auto">
            {macros.map((m) => (
              <div key={m.id} className="p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.06] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{m.name}</div>
                  <div className="text-[11px] font-mono text-zinc-500 truncate">{m.command}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => execCommand(m.command)}
                    className="p-1.5 rounded bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await postJson('/api/macros/delete', { id: m.id });
                      await loadMacros();
                    }}
                    className="p-1.5 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={addMacro} className="space-y-2 pt-2 border-t border-white/[0.06]">
            <input
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              placeholder="Macro name..."
              className="w-full px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
            <input
              value={mCmd}
              onChange={(e) => setMCmd(e.target.value)}
              placeholder="Shell command..."
              className="w-full px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Save Macro
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
