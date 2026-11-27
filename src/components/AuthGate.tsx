import { useState, type FormEvent } from 'react';
import { Laptop, Lock, Plus, QrCode, ShieldCheck, Smartphone, Trash2, Wifi } from 'lucide-react';
import { api, postJson, setApiBaseUrl } from '../lib/api';
import { tr } from '../lib/i18n';
import { normalizeNodeUrl } from '../lib/nodeStore';
import type { Lang, PcNode } from '../types';

interface AuthGateProps {
  needsSetup: boolean;
  lang: Lang;
  controllerMode: boolean;
  savedNodes: PcNode[];
  activeNode: PcNode | null;
  onLangChange: (l: Lang) => void;
  onSelectNode: (node: PcNode) => Promise<void>;
  onAddNode: (name: string, rawHost: string) => Promise<PcNode>;
  onRemoveNode: (id: string) => Promise<void>;
  onAuthenticated: (token: string, node?: PcNode | null) => void;
}

export function AuthGate({
  needsSetup,
  lang,
  controllerMode,
  savedNodes,
  activeNode,
  onLangChange,
  onSelectNode,
  onAddNode,
  onRemoveNode,
  onAuthenticated,
}: AuthGateProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [usePairing, setUsePairing] = useState(false);

  const [nodeName, setNodeName] = useState('');
  const [nodeHost, setNodeHost] = useState('');
  const [addingNode, setAddingNode] = useState(savedNodes.length === 0 && controllerMode && !activeNode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleConnectNewNode(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const rawInput = nodeHost.trim();
      // Support pasting full QR Pairing URL: http://192.168.x.x:3000/?pair=CODE
      if (rawInput.includes('pair=')) {
        const parsed = new URL(/^https?:\/\//i.test(rawInput) ? rawInput : `http://${rawInput}`);
        const code = parsed.searchParams.get('pair') || '';
        const node = await onAddNode(nodeName.trim() || parsed.hostname, parsed.origin);
        setApiBaseUrl(node.baseUrl);
        const res = await postJson<{ ok: boolean; token: string }>('/api/auth/pair-exchange', { code });
        onAuthenticated(res.token, node);
        return;
      }

      const cleanUrl = normalizeNodeUrl(rawInput);
      const node = await onAddNode(nodeName.trim() || new URL(cleanUrl).hostname, cleanUrl);
      await onSelectNode(node);
      setNodeName('');
      setNodeHost('');
      setAddingNode(false);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (controllerMode && activeNode) {
      setApiBaseUrl(activeNode.baseUrl);
    }

    if (usePairing) {
      if (!pairCode.trim()) {
        setError(lang === 'id' ? 'Masukkan kode pairing.' : 'Enter a pairing code.');
        return;
      }
      setBusy(true);
      try {
        const res = await postJson<{ ok: boolean; token: string }>('/api/auth/pair-exchange', {
          code: pairCode.trim(),
        });
        onAuthenticated(res.token, activeNode);
      } catch (err: unknown) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (needsSetup && passcode.trim().length < 4) {
      setError(lang === 'id' ? 'Passcode minimal 4 karakter.' : 'Passcode must be at least 4 characters.');
      return;
    }
    if (needsSetup && confirmPasscode && passcode !== confirmPasscode) {
      setError(lang === 'id' ? 'Konfirmasi passcode tidak cocok.' : 'Passcodes do not match.');
      return;
    }

    setBusy(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const res = await postJson<{ ok: boolean; token: string }>(endpoint, { passcode });
      onAuthenticated(res.token, activeNode);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-[#0e0e10] text-zinc-100 flex items-center justify-center p-4 safe-top safe-bottom">
      <div className="w-full max-w-md bg-[#161619] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0b0b0d] border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              {controllerMode ? (
                <Smartphone className="w-4 h-4" />
              ) : needsSetup ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
            </div>
            <div>
              <span className="font-bold text-base tracking-tight text-white block leading-none">NEXUS PC</span>
              {controllerMode && (
                <span className="text-[11px] font-mono text-emerald-400 mt-1 block">Controller Mode</span>
              )}
            </div>
          </div>

          <div className="inline-flex bg-[#0b0b0d] border border-white/[0.08] rounded-lg p-0.5 gap-0.5">
            {(['id', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onLangChange(l)}
                className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                  lang === l ? 'bg-[#25252b] text-white' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Remote PC Selector in Controller / APK Mode */}
        {controllerMode && (
          <div className="space-y-3 pb-3 border-b border-white/[0.08]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                {lang === 'id' ? 'Node PC Host / Agen' : 'Host / Agent PCs'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setAddingNode((v) => !v);
                  setError('');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {addingNode ? 'Cancel' : 'Add PC'}
              </button>
            </div>

            {savedNodes.length > 0 && (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {savedNodes.map((n) => {
                  const selected = activeNode?.id === n.id;
                  return (
                    <div
                      key={n.id}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                        selected
                          ? 'bg-emerald-500/10 border-emerald-500/40'
                          : 'bg-[#0b0b0d] border-white/[0.06] hover:border-white/[0.14]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={async () => {
                          setError('');
                          setBusy(true);
                          try {
                            await onSelectNode(n);
                          } catch (err: unknown) {
                            setError((err as Error).message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer"
                      >
                        <Laptop className={`w-4 h-4 shrink-0 ${selected ? 'text-emerald-400' : 'text-zinc-400'}`} />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{n.name}</div>
                          <div className="text-[11px] font-mono text-zinc-400 truncate">{n.baseUrl}</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveNode(n.id)}
                        className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {addingNode && (
              <form onSubmit={handleConnectNewNode} className="space-y-2 pt-1">
                <input
                  value={nodeName}
                  onChange={(e) => setNodeName(e.target.value)}
                  placeholder="PC Label (e.g. Gaming Rig, Office PC)"
                  className="w-full px-3 py-2 rounded-xl bg-[#0b0b0d] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-emerald-500"
                />
                <input
                  value={nodeHost}
                  onChange={(e) => setNodeHost(e.target.value)}
                  placeholder="LAN/Tailscale IP (192.168.1.50:3000) or Pairing URL"
                  className="w-full px-3 py-2 rounded-xl bg-[#0b0b0d] border border-white/[0.1] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 rounded-xl bg-[#1e1e22] hover:bg-[#27272d] border border-white/[0.08] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Probing PC...' : 'Connect to Host PC'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Auth Form (shown immediately on local host, or once a PC node is selected in controller mode) */}
        {(!controllerMode || activeNode) && (
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white mb-1 text-balance">
              {controllerMode && activeNode
                ? `${lang === 'id' ? 'Hubungkan ke' : 'Unlock'} ${activeNode.name}`
                : tr(lang, needsSetup ? 'auth_claim_title' : 'auth_unlock_title')}
            </h1>
            <p className="text-xs text-zinc-400 leading-relaxed mb-4">
              {controllerMode && activeNode
                ? `${activeNode.baseUrl} · ${needsSetup ? 'Claim first-run passcode on this PC.' : 'Authenticate with passcode or QR pairing code.'}`
                : tr(lang, needsSetup ? 'auth_claim_sub' : 'auth_unlock_sub')}
            </p>

            {controllerMode && !needsSetup && (
              <div className="inline-flex bg-[#0b0b0d] border border-white/[0.08] rounded-lg p-0.5 gap-1 mb-3 text-xs">
                <button
                  type="button"
                  onClick={() => setUsePairing(false)}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${!usePairing ? 'bg-[#25252b] text-white font-semibold' : 'text-zinc-500'}`}
                >
                  Passcode
                </button>
                <button
                  type="button"
                  onClick={() => setUsePairing(true)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${usePairing ? 'bg-[#25252b] text-white font-semibold' : 'text-zinc-500'}`}
                >
                  <QrCode className="w-3 h-3" /> Pairing Code
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              {usePairing ? (
                <input
                  type="text"
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value)}
                  placeholder="Enter single-use pairing code..."
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0b0d] border border-white/[0.1] text-white font-mono text-sm focus:outline-none focus:border-emerald-500"
                />
              ) : (
                <>
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={needsSetup ? 'Create workstation passcode (min 4 chars)...' : 'Enter passcode...'}
                    autoFocus
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0b0d] border border-white/[0.1] text-white font-mono text-sm focus:outline-none focus:border-emerald-500"
                  />
                  {needsSetup && (
                    <input
                      type="password"
                      value={confirmPasscode}
                      onChange={(e) => setConfirmPasscode(e.target.value)}
                      placeholder="Confirm passcode (optional)..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0b0d] border border-white/[0.1] text-white font-mono text-sm focus:outline-none focus:border-emerald-500"
                    />
                  )}
                </>
              )}

              {error && <p className="text-xs text-red-400">{error}</p>}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-full bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] font-bold text-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {busy
                  ? '...'
                  : usePairing
                    ? 'Pair & Connect'
                    : tr(lang, needsSetup ? 'auth_claim_btn' : 'auth_unlock_btn')}
              </button>
            </form>
          </div>
        )}

        {controllerMode && !activeNode && error && <p className="text-xs text-red-400">{error}</p>}
      </div>
    </div>
  );
}
