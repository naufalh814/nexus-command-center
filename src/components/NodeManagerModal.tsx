import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Activity, Laptop, Plus, RefreshCw, Trash2, Wifi, X } from 'lucide-react';
import { api, postJson } from '../lib/api';
import { normalizeNodeUrl } from '../lib/nodeStore';
import type { Lang, PcNode } from '../types';

interface HubNodeHealth {
  id: number;
  name: string;
  base_url: string;
  last_status: string;
  last_latency_ms: number;
}

interface NodeManagerModalProps {
  open: boolean;
  lang: Lang;
  controllerMode: boolean;
  isNativeMobile: boolean;
  nodes: PcNode[];
  activeNode: PcNode | null;
  onClose: () => void;
  onSelectNode: (node: PcNode) => Promise<void>;
  onAddNode: (name: string, rawUrl: string) => Promise<PcNode>;
  onRemoveNode: (id: string) => Promise<void>;
  onUseLocalHost: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function NodeManagerModal({
  open,
  lang,
  controllerMode,
  isNativeMobile,
  nodes,
  activeNode,
  onClose,
  onSelectNode,
  onAddNode,
  onRemoveNode,
  onUseLocalHost,
  onToast,
}: NodeManagerModalProps) {
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [busy, setBusy] = useState(false);
  const [hubHealth, setHubHealth] = useState<Record<string, HubNodeHealth>>({});

  const refreshHubHealth = useCallback(async (pingAll = false) => {
    if (isNativeMobile || controllerMode) return;
    try {
      const data = pingAll
        ? await postJson<{ nodes: HubNodeHealth[] }>('/api/nodes/ping', {})
        : await api<{ nodes: HubNodeHealth[] }>('/api/nodes');
      const map: Record<string, HubNodeHealth> = {};
      for (const n of data.nodes || []) {
        map[n.base_url] = n;
      }
      setHubHealth(map);
    } catch {
      // silent when unauthenticated or remote
    }
  }, [isNativeMobile, controllerMode]);

  useEffect(() => {
    if (open) {
      void refreshHubHealth(false);
    }
  }, [open, refreshHubHealth]);

  if (!open) return null;

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!host.trim()) return;
    setBusy(true);
    try {
      const clean = normalizeNodeUrl(host.trim());
      const label = name.trim() || new URL(clean).hostname;
      if (!isNativeMobile && !controllerMode) {
        await postJson('/api/nodes', { name: label, base_url: clean }).catch(() => {});
      }
      const node = await onAddNode(label, clean);
      await onSelectNode(node);
      setName('');
      setHost('');
      onToast(`Connected to ${node.name}`);
      onClose();
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#161619] border border-white/[0.12] rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] bg-[#0e0e10]">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Wifi className="w-4 h-4 text-emerald-400" />
            {lang === 'id' ? 'Kelola Node PC Host & Agen' : 'Manage Host & Agent PCs'}
          </div>
          <div className="flex items-center gap-1.5">
            {!isNativeMobile && !controllerMode && nodes.length > 0 && (
              <button
                type="button"
                onClick={() => void refreshHubHealth(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono bg-[#161619] border border-white/[0.08] text-zinc-300 hover:text-white cursor-pointer"
                title="Ping registered nodes"
              >
                <Activity className="w-3 h-3 text-emerald-400" />
                Ping
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1e1e22] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {!isNativeMobile && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#0b0b0d] border border-white/[0.06]">
              <div>
                <div className="text-xs font-semibold text-white">Local Workstation Origin</div>
                <div className="text-[11px] font-mono text-zinc-500">{window.location.origin}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onUseLocalHost();
                  onClose();
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  !controllerMode
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-[#1e1e22] text-zinc-200 hover:bg-[#27272d]'
                }`}
              >
                {!controllerMode ? 'Active' : 'Use Local'}
              </button>
            </div>
          )}

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {nodes.map((n) => {
              const isSelected = controllerMode && activeNode?.id === n.id;
              const health = hubHealth[n.baseUrl];
              return (
                <div
                  key={n.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-emerald-500/10 border-emerald-500/40'
                      : 'bg-[#0b0b0d] border-white/[0.06]'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <Laptop className={`w-4 h-4 shrink-0 ${isSelected ? 'text-emerald-400' : 'text-zinc-400'}`} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-white truncate">{n.name}</span>
                        {health && (
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                              health.last_status === 'online'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            {health.last_status === 'online' ? `${health.last_latency_ms}ms` : health.last_status}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400 truncate">{n.baseUrl}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onSelectNode(n);
                          onClose();
                        } catch (err: unknown) {
                          onToast((err as Error).message, true);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" /> {isSelected ? 'Reconnect' : 'Connect'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (health && !isNativeMobile && !controllerMode) {
                          await postJson('/api/nodes/delete', { id: health.id }).catch(() => {});
                        }
                        await onRemoveNode(n.id);
                      }}
                      className="p-1.5 text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {nodes.length === 0 && (
              <p className="text-xs text-zinc-500 text-center py-3">
                No remote Host/Agent PCs saved yet. Add a LAN or Tailscale address below.
              </p>
            )}
          </div>

          <form onSubmit={handleAdd} className="space-y-2 pt-3 border-t border-white/[0.08]">
            <div className="text-xs font-semibold text-zinc-300">Add Remote Host / Agent PC</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Label (e.g. Desktop Agent)"
                className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <input
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="192.168.1.50:3000 or 100.x.y.z:3000"
                className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-full bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {busy ? 'Connecting...' : 'Add & Connect PC'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
