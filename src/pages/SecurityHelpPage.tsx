import { useEffect, useState, type FormEvent } from 'react';
import { HelpCircle, Key, Lock, ShieldCheck, Trash2, Unlock } from 'lucide-react';
import { api, copyToClipboard, postJson } from '../lib/api';
import type { Lang } from '../types';

interface SecurityHelpPageProps {
  mode: 'sec' | 'help';
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function SecurityHelpPage({ mode, lang, onToast }: SecurityHelpPageProps) {
  const [vault, setVault] = useState<Array<{ id: number; name: string; username: string; updated_at: string }>>([]);
  const [sshKeys, setSshKeys] = useState<Array<{ name: string; path: string; content: string }>>([]);
  const [audit, setAudit] = useState<Array<{ id: number; ts: string; category: string; action: string; target: string; status: string }>>([]);

  const [vName, setVName] = useState('');
  const [vUser, setVUser] = useState('');
  const [vSecret, setVSecret] = useState('');
  const [vMaster, setVMaster] = useState('');
  const [unlockPass, setUnlockPass] = useState('');
  const [revealed, setRevealed] = useState<Record<number, string>>({});

  async function loadSec() {
    const d = await api<{ vault: any[]; ssh_keys: any[]; audit: any[] }>('/api/security/overview');
    setVault(d.vault || []);
    setSshKeys(d.ssh_keys || []);
    setAudit(d.audit || []);
  }

  useEffect(() => {
    if (mode === 'sec') void loadSec();
  }, [mode]);

  if (mode === 'help') {
    const sections =
      lang === 'id'
        ? [
            {
              title: 'Arsitektur Full-Stack & Real-Time',
              body: 'NEXUS PC berjalan di atas Node.js Express + WebSocket untuk streaming telemetri CPU/RAM/GPU/Disk setiap 1,5 detik, dipadukan dengan Python Bridge untuk ML Ops, yt-dlp, dan konektor database eksternal.',
            },
            {
              title: 'Gemini AI Automation & OCR',
              body: 'Semua panggilan Gemini AI diproses aman di sisi server menggunakan streaming SSE, sintesis SQL terstruktur dari bahasa natural, dan ekstraksi teks OCR multimodal dari gambar atau tangkapan layar.',
            },
            {
              title: 'Transfer LAN, Clipboard & Pairing QR',
              body: 'Gunakan tab Transfer, Klip & QR untuk membuat kode QR sekali pakai (berlaku 5 menit) sehingga ponsel dapat terhubung ke sesi workstation tanpa mengetik ulang passcode.',
            },
            {
              title: 'Brankas AES-256-GCM & Audit',
              body: 'Rahasia pada halaman Keamanan dienkripsi memakai PBKDF2-SHA256 (210.000 iterasi) + AES-256-GCM sebelum disimpan ke SQLite lokal.',
            },
          ]
        : [
            {
              title: 'Full-Stack Architecture & Live Telemetry',
              body: 'NEXUS PC combines a Node.js Express + WebSocket server pushing live CPU, memory, network, disk, and GPU stats every 1.5s with an on-demand Python worker bridge for ML Ops, yt-dlp, and external database URIs.',
            },
            {
              title: 'Server-Side Gemini AI & Vision OCR',
              body: 'Gemini AI handles real-time SSE log triage, approval-guarded terminal command proposals, natural-language SQL generation, and multimodal OCR extraction inside Studio without exposing API keys in the browser.',
            },
            {
              title: 'LAN Transfer, Clipboard & QR Pairing',
              body: 'Generate single-use 5-minute QR pairing links under Transfer, Clips & QR to authenticate mobile devices safely on your LAN, push/pull the OS clipboard, and exchange files bidirectionally.',
            },
            {
              title: 'Zero-Trust AES-256-GCM Vault & Shortcuts',
              body: 'Press Ctrl+K / Cmd+K anywhere to jump across all 18 modules or fire saved macros. Vault entries are encrypted with PBKDF2-SHA256 (210k rounds) and AES-256-GCM.',
            },
          ];

    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-emerald-400" />
            {lang === 'id' ? 'Panduan & Bantuan NEXUS PC' : 'NEXUS PC Help & Guide'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            {lang === 'id' ? 'Dokumentasi cepat fitur dan pintasan keyboard.' : 'Quick reference for modules, shortcuts, and security.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sections.map((s) => (
            <div key={s.title} className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-2">
              <h2 className="text-sm font-semibold text-emerald-400">{s.title}</h2>
              <p className="text-xs text-zinc-300 leading-relaxed">{s.body}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  async function addVaultItem(e: FormEvent) {
    e.preventDefault();
    try {
      await postJson('/api/security/vault', { name: vName, username: vUser, secret: vSecret, passphrase: vMaster });
      setVName('');
      setVUser('');
      setVSecret('');
      await loadSec();
      onToast('Encrypted with AES-256-GCM');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function decryptItem(id: number) {
    try {
      const r = await postJson<{ secret: string }>('/api/security/vault/decrypt', { id, passphrase: unlockPass });
      setRevealed((prev) => ({ ...prev, [id]: r.secret }));
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
          {lang === 'id' ? 'Keamanan & Audit' : 'Security & Audit'}
        </h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          PBKDF2 + AES-256-GCM Secret Vault, host SSH public keys, and persistent action audit log.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" /> Encrypted Secret Vault
            </h2>
            <input
              type="password"
              value={unlockPass}
              onChange={(e) => setUnlockPass(e.target.value)}
              placeholder="Master passphrase to unlock..."
              className="w-52 px-2.5 py-1 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {vault.map((v) => (
              <div key={v.id} className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-white">{v.name}</span>
                    {v.username && <span className="text-zinc-500 font-mono ml-2">{v.username}</span>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => decryptItem(v.id)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 text-emerald-400 cursor-pointer"
                    >
                      <Unlock className="w-3 h-3" /> Decrypt
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await postJson('/api/security/vault/delete', { id: v.id });
                        await loadSec();
                      }}
                      className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {revealed[v.id] && (
                  <div className="p-2 rounded bg-[#161619] font-mono text-emerald-300 flex items-center justify-between">
                    <span className="truncate">{revealed[v.id]}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await copyToClipboard(revealed[v.id]);
                        onToast('Secret copied');
                      }}
                      className="text-zinc-400 hover:text-white ml-2 cursor-pointer"
                    >
                      Copy
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={addVaultItem} className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.06]">
            <input value={vName} onChange={(e) => setVName(e.target.value)} placeholder="Entry name" className="px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
            <input value={vUser} onChange={(e) => setVUser(e.target.value)} placeholder="Username (optional)" className="px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
            <input type="password" value={vSecret} onChange={(e) => setVSecret(e.target.value)} placeholder="Secret / API key" className="px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
            <input type="password" value={vMaster} onChange={(e) => setVMaster(e.target.value)} placeholder="Master passphrase" className="px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
            <button type="submit" className="col-span-2 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer">
              Encrypt & Store in Vault
            </button>
          </form>
        </div>

        <div className="space-y-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Key className="w-4 h-4 text-emerald-400" /> Host SSH Public Keys
            </h2>
            <div className="space-y-2 max-h-36 overflow-y-auto text-xs font-mono">
              {sshKeys.map((k) => (
                <div key={k.name} className="p-2.5 rounded-lg bg-[#0b0b0d] flex items-center justify-between gap-2">
                  <span className="text-zinc-300 truncate">
                    {k.name}: {k.content.slice(0, 42)}...
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await copyToClipboard(k.content);
                      onToast(`Copied ${k.name}`);
                    }}
                    className="text-emerald-400 shrink-0 cursor-pointer"
                  >
                    Copy
                  </button>
                </div>
              ))}
              {sshKeys.length === 0 && <div className="text-zinc-500">No `.pub` keys found in `~/.ssh`.</div>}
            </div>
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Security & Command Audit Log</h2>
            <div className="divide-y divide-white/[0.05] max-h-60 overflow-y-auto text-xs font-mono">
              {audit.map((a) => (
                <div key={a.id} className="py-1.5 flex items-center justify-between gap-2">
                  <div className="truncate">
                    <span className={a.status === 'err' ? 'text-red-400' : 'text-emerald-400'}>[{a.category}]</span>{' '}
                    <span className="text-zinc-200">{a.action}</span>{' '}
                    <span className="text-zinc-500">{a.target}</span>
                  </div>
                  <span className="text-zinc-600 shrink-0 tabular-nums">{a.ts.slice(11, 19)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
