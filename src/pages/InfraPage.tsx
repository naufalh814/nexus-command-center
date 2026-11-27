import { useEffect, useState, type FormEvent } from 'react';
import { Boxes, Cloud, Plus, RefreshCw, Server, Terminal, Trash2 } from 'lucide-react';
import { api, postJson } from '../lib/api';
import type { Lang } from '../types';

interface ServerRow {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  notes: string;
  online: boolean;
  latency_ms: number;
}

interface InfraPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function InfraPage({ lang, onToast }: InfraPageProps) {
  const [tab, setTab] = useState<'servers' | 'docker' | 'k8s'>('servers');
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [sshHost, setSshHost] = useState('');
  const [sshUser, setSshUser] = useState('root');
  const [sshPort, setSshPort] = useState('22');
  const [sshCmd, setSshCmd] = useState('uptime && df -h');
  const [sshOut, setSshOut] = useState('');

  const [srvName, setSrvName] = useState('');
  const [srvHost, setSrvHost] = useState('');
  const [srvPort, setSrvPort] = useState('22');
  const [srvUser, setSrvUser] = useState('root');

  const [dockerData, setDockerData] = useState<{ installed: boolean; containers: any[]; images: any[]; error?: string }>({
    installed: true,
    containers: [],
    images: [],
  });
  const [dockerOut, setDockerOut] = useState('');

  const [k8sNs, setK8sNs] = useState('default');
  const [k8sData, setK8sData] = useState<{ installed: boolean; nodes: any[]; pods: any[]; deployments: any[]; error?: string }>({
    installed: true,
    nodes: [],
    pods: [],
    deployments: [],
  });
  const [k8sYaml, setK8sYaml] = useState('');
  const [k8sOut, setK8sOut] = useState('');

  async function loadServers() {
    try {
      const d = await api<{ servers: ServerRow[] }>('/api/infra/servers');
      setServers(d.servers || []);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function loadDocker() {
    try {
      const d = await api<{ installed: boolean; containers: any[]; images: any[]; error?: string }>('/api/infra/docker');
      setDockerData(d);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function loadK8s() {
    try {
      const d = await api<{ installed: boolean; nodes: any[]; pods: any[]; deployments: any[]; error?: string }>(
        `/api/infra/k8s?ns=${encodeURIComponent(k8sNs)}`,
      );
      setK8sData(d);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  useEffect(() => {
    void loadServers();
  }, []);

  useEffect(() => {
    if (tab === 'docker') void loadDocker();
    if (tab === 'k8s') void loadK8s();
  }, [tab]);

  async function addServer(e: FormEvent) {
    e.preventDefault();
    if (!srvName.trim() || !srvHost.trim()) return;
    await postJson('/api/infra/servers', {
      name: srvName.trim(),
      host: srvHost.trim(),
      port: Number(srvPort) || 22,
      username: srvUser.trim() || 'root',
    });
    setSrvName('');
    setSrvHost('');
    await loadServers();
    onToast('Server saved');
  }

  async function importSshConfig() {
    const res = await postJson<{ count: number }>('/api/infra/servers/import_ssh', {});
    await loadServers();
    onToast(`Imported ${res.count} host(s) from ~/.ssh/config`);
  }

  async function runSsh(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await postJson<{ stdout: string; stderr: string; code: number }>('/api/infra/ssh', {
        host: sshHost,
        port: Number(sshPort) || 22,
        username: sshUser,
        command: sshCmd,
      });
      setSshOut([res.stdout, res.stderr].filter(Boolean).join('\n') || `(exit ${res.code})`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function dockerAction(action: string, target: string) {
    const res = await postJson<{ output: string }>('/api/infra/docker/action', { action, target });
    setDockerOut(res.output || `${action} completed.`);
    if (action !== 'logs' && action !== 'inspect') await loadDocker();
  }

  async function k8sAction(action: string, name = '', namespace = 'default', yaml = '') {
    const res = await postJson<{ output: string }>('/api/infra/k8s/action', { action, name, namespace, yaml });
    setK8sOut(res.output || `${action} completed.`);
    if (action !== 'logs') await loadK8s();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Server, SSH & Docker/K8s' : 'Servers, SSH & Docker/K8s'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Monitor remote nodes, execute batch SSH diagnostics, and control local containers or Kubernetes clusters.
          </p>
        </div>

        <div className="inline-flex bg-[#161619] border border-white/[0.08] rounded-xl p-1 gap-1">
          {[
            { id: 'servers', label: 'Servers & SSH', icon: Server },
            { id: 'docker', label: 'Docker', icon: Boxes },
            { id: 'k8s', label: 'Kubernetes', icon: Cloud },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  tab === item.id ? 'bg-[#1db954] text-[#06140a] font-bold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'servers' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Server Inventory</h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={importSshConfig}
                  className="px-2.5 py-1 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs text-zinc-200 cursor-pointer"
                >
                  Import ~/.ssh/config
                </button>
                <button
                  type="button"
                  onClick={loadServers}
                  className="p-1.5 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-zinc-300 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {servers.map((s) => (
                <div key={s.id} className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium text-white">
                      <span>{s.name}</span>
                      <span className={`text-[11px] font-mono ${s.online ? 'text-emerald-400' : 'text-red-400'}`}>
                        {s.online ? `ONLINE (${s.latency_ms}ms)` : 'OFFLINE'}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-zinc-500">
                      {s.username}@{s.host}:{s.port}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSshHost(s.host);
                        setSshUser(s.username);
                        setSshPort(String(s.port));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-semibold cursor-pointer"
                    >
                      Select
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await postJson('/api/infra/servers/delete', { id: s.id });
                        await loadServers();
                      }}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {servers.length === 0 && <div className="text-xs text-zinc-500 py-4">No servers added yet.</div>}
            </div>

            <form onSubmit={addServer} className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.06]">
              <input
                value={srvName}
                onChange={(e) => setSrvName(e.target.value)}
                placeholder="Label (e.g. Prod API)"
                className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <input
                value={srvHost}
                onChange={(e) => setSrvHost(e.target.value)}
                placeholder="Host / IP"
                className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
              />
              <input
                value={srvUser}
                onChange={(e) => setSrvUser(e.target.value)}
                placeholder="Username"
                className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
              />
              <div className="flex gap-2">
                <input
                  value={srvPort}
                  onChange={(e) => setSrvPort(e.target.value)}
                  placeholder="Port"
                  className="w-20 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
            </form>
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-400" />
              Batch SSH Command Runner
            </h2>
            <form onSubmit={runSsh} className="space-y-2">
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={sshHost}
                  onChange={(e) => setSshHost(e.target.value)}
                  placeholder="Host / IP"
                  className="col-span-2 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                />
                <div className="flex gap-1.5">
                  <input
                    value={sshUser}
                    onChange={(e) => setSshUser(e.target.value)}
                    placeholder="User"
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
                  />
                  <input
                    value={sshPort}
                    onChange={(e) => setSshPort(e.target.value)}
                    placeholder="22"
                    className="w-16 px-2 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  value={sshCmd}
                  onChange={(e) => setSshCmd(e.target.value)}
                  placeholder="Remote command..."
                  className="flex-1 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
                >
                  Run SSH
                </button>
              </div>
            </form>
            <pre className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] font-mono text-xs text-zinc-300 h-64 overflow-auto whitespace-pre-wrap">
              {sshOut || 'Select a server and run a BatchMode SSH command.'}
            </pre>
          </div>
        </div>
      )}

      {tab === 'docker' && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Docker Containers & Images</h2>
            <button
              type="button"
              onClick={loadDocker}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-zinc-200 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
          {!dockerData.installed ? (
            <p className="text-xs text-zinc-400">Docker CLI is not installed on this host.</p>
          ) : (
            <>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {dockerData.containers.map((c: any) => (
                  <div key={c.ID} className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-white">{c.Names}</span>
                      <span className="text-zinc-500 font-mono ml-2">
                        {c.Image} · {c.Status}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      {['start', 'stop', 'restart', 'logs'].map((act) => (
                        <button
                          key={act}
                          type="button"
                          onClick={() => dockerAction(act, c.ID)}
                          className="px-2.5 py-1 rounded bg-[#1e1e22] hover:bg-[#27272d] text-zinc-200 capitalize cursor-pointer"
                        >
                          {act}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {dockerData.containers.length === 0 && (
                  <div className="text-xs text-zinc-500 py-3">{dockerData.error || 'No Docker containers found.'}</div>
                )}
              </div>
              {dockerOut && (
                <pre className="p-3 rounded-lg bg-[#0b0b0d] font-mono text-xs text-zinc-300 max-h-56 overflow-auto whitespace-pre-wrap">
                  {dockerOut}
                </pre>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'k8s' && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Kubernetes Cluster</h2>
            <div className="flex gap-2">
              <input
                value={k8sNs}
                onChange={(e) => setK8sNs(e.target.value)}
                placeholder="namespace or ALL"
                className="px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <button
                type="button"
                onClick={loadK8s}
                className="px-3 py-1.5 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
              >
                Load
              </button>
            </div>
          </div>

          {!k8sData.installed ? (
            <p className="text-xs text-zinc-400">kubectl is not installed on this host.</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {k8sData.pods.map((p: any) => (
                  <div key={`${p.ns}-${p.name}`} className="p-2.5 rounded-lg bg-[#0b0b0d] flex items-center justify-between text-xs font-mono">
                    <span className="text-zinc-200 truncate">{p.ns}/{p.name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-emerald-400">{p.phase}</span>
                      <button
                        type="button"
                        onClick={() => k8sAction('logs', p.name, p.ns)}
                        className="px-2 py-0.5 rounded bg-[#1e1e22] text-zinc-200 cursor-pointer"
                      >
                        Logs
                      </button>
                    </div>
                  </div>
                ))}
                {k8sData.pods.length === 0 && (
                  <div className="text-xs text-zinc-500">{k8sData.error || 'No pods in namespace.'}</div>
                )}
              </div>

              <div className="space-y-2">
                <textarea
                  value={k8sYaml}
                  onChange={(e) => setK8sYaml(e.target.value)}
                  placeholder="Paste Kubernetes YAML manifest to apply..."
                  className="w-full h-32 p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
                />
                <button
                  type="button"
                  onClick={() => k8sAction('apply', '', k8sNs, k8sYaml)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs font-semibold text-white cursor-pointer"
                >
                  Apply YAML
                </button>
                {k8sOut && (
                  <pre className="p-3 rounded-lg bg-[#0b0b0d] font-mono text-xs text-zinc-300 max-h-40 overflow-auto whitespace-pre-wrap">
                    {k8sOut}
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
