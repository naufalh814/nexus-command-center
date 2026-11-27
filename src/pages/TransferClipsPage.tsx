import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { Clipboard, Download, Eye, QrCode, RefreshCw, Trash2, Upload } from 'lucide-react';
import { api, copyToClipboard, fmtBytes, getApiBaseUrl, getMemoryToken, postJson, requestFileTicketUrl, resolveApiUrl } from '../lib/api';
import type { ClipItem, Lang, PreviewTarget, SystemStats, TransferItem } from '../types';

interface TransferClipsPageProps {
  stats: SystemStats | null;
  transfers: TransferItem[];
  clips: ClipItem[];
  lang: Lang;
  onRefreshFeeds: () => Promise<void>;
  onPreview: (target: PreviewTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function TransferClipsPage({
  stats,
  transfers,
  clips,
  lang,
  onRefreshFeeds,
  onPreview,
  onToast,
}: TransferClipsPageProps) {
  const [clipLabel, setClipLabel] = useState('');
  const [clipContent, setClipContent] = useState('');
  const [pushPc, setPushPc] = useState(true);
  const [autoSync, setAutoSync] = useState(false);

  const [pairUrl, setPairUrl] = useState('');
  const [pairQr, setPairQr] = useState('');
  const [pairExpires, setPairExpires] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    api<{ auto_sync: boolean }>('/api/clips')
      .then((d) => setAutoSync(Boolean(d.auto_sync)))
      .catch(() => {});
  }, []);

  async function generatePairingQr() {
    try {
      const res = await postJson<{ code: string; expiresInSec: number }>('/api/auth/pair-code', {});
      const origin = getApiBaseUrl() || window.location.origin;
      const url = `${origin}/?pair=${encodeURIComponent(res.code)}`;
      setPairUrl(url);
      setPairExpires(`${Math.round(res.expiresInSec / 60)}m single-use`);
      const qr = await QRCode.toDataURL(url, { width: 220, margin: 1 });
      setPairQr(qr);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function uploadToInbox(files: FileList | null) {
    if (!files || !files.length) return;
    setUploading(true);
    try {
      for (const f of Array.from(files)) {
        const res = await fetch(resolveApiUrl('/api/file/upload'), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${getMemoryToken()}`,
            'X-Filename': encodeURIComponent(f.name),
            'X-Source': encodeURIComponent('transfer-inbox'),
          },
          body: f,
        });
        if (!res.ok) throw new Error(`Failed uploading ${f.name}`);
      }
      await onRefreshFeeds();
      onToast(`Sent ${files.length} file(s) to LAN Drop`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setUploading(false);
    }
  }

  async function addClip(e: FormEvent) {
    e.preventDefault();
    if (!clipContent.trim()) return;
    await postJson('/api/clips', { label: clipLabel.trim() || 'Shared Clip', content: clipContent, push_pc: pushPc });
    setClipLabel('');
    setClipContent('');
    await onRefreshFeeds();
    onToast('Clip added');
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Transfer, Klip & Pairing QR' : 'Transfer, Clips & QR Pairing'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5 font-mono">
            LAN Host {stats?.lan_ip || '127.0.0.1'} · Real-time WebSocket synced inbox & clipboard
          </p>
        </div>

        <button
          type="button"
          onClick={onRefreshFeeds}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161619] border border-white/[0.08] text-xs text-zinc-200 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Sync
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Transfer Inbox */}
        <div className="lg:col-span-2 bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Two-Way LAN Transfer Inbox</h2>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Sending...' : 'Send File to PC'}
              <input type="file" multiple onChange={(e: ChangeEvent<HTMLInputElement>) => uploadToInbox(e.target.files)} className="hidden" />
            </label>
          </div>

          <div className="divide-y divide-white/[0.06] max-h-80 overflow-y-auto">
            {transfers.map((t) => (
              <div key={`${t.path}-${t.id ?? ''}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-white truncate">{t.name}</div>
                  <div className="text-[11px] font-mono text-zinc-500">
                    {fmtBytes(t.size)} · {t.source} · {t.created_at.slice(0, 19).replace('T', ' ')}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPreview({ path: t.path, name: t.name, ext: t.ext })}
                    className="p-1.5 rounded bg-[#0b0b0d] text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const u = await requestFileTicketUrl(t.path, false);
                      const a = document.createElement('a');
                      a.href = u;
                      a.download = t.name;
                      a.click();
                    }}
                    className="p-1.5 rounded bg-[#0b0b0d] text-emerald-400 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await postJson('/api/transfer/delete', { id: t.id, path: t.path });
                      await onRefreshFeeds();
                    }}
                    className="p-1.5 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {transfers.length === 0 && <div className="py-8 text-center text-xs text-zinc-500">No files in Transfer Inbox yet.</div>}
          </div>
        </div>

        {/* Instant QR Pairing */}
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <QrCode className="w-4 h-4 text-emerald-400" />
            Instant Phone QR Pairing
          </h2>
          <p className="text-xs text-zinc-400">
            Generate a single-use 5-minute pairing QR code to authenticate your phone or tablet without typing your passcode.
          </p>
          <button
            type="button"
            onClick={generatePairingQr}
            className="w-full py-2.5 rounded-full bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
          >
            Generate Single-Use Pairing QR
          </button>

          {pairQr && (
            <div className="space-y-2 text-center pt-2">
              <img src={pairQr} alt="Pairing QR" className="w-44 h-44 mx-auto rounded-xl bg-white p-2" />
              <div className="text-[11px] font-mono text-emerald-400">{pairExpires}</div>
              <button
                type="button"
                onClick={async () => {
                  await copyToClipboard(pairUrl);
                  onToast('Pairing link copied');
                }}
                className="text-xs text-zinc-400 hover:text-white underline cursor-pointer"
              >
                Copy Pairing URL
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Shared Clipboard */}
      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Clipboard className="w-4 h-4 text-emerald-400" />
            Shared Clipboard Sync (Browser ↔ PC)
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const res = await postJson<{ ok: boolean }>('/api/clips/pull_pc', {});
                await onRefreshFeeds();
                onToast(res.ok ? 'Pulled from PC clipboard' : 'PC clipboard empty or unavailable', !res.ok);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-white cursor-pointer"
            >
              Pull PC Clipboard
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await postJson<{ auto_sync: boolean }>('/api/clips/autosync', { enable: !autoSync });
                setAutoSync(res.auto_sync);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                autoSync ? 'bg-emerald-500/20 text-emerald-400' : 'bg-[#0b0b0d] text-zinc-400'
              }`}
            >
              Auto-Sync: {autoSync ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        <form onSubmit={addClip} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            value={clipLabel}
            onChange={(e) => setClipLabel(e.target.value)}
            placeholder="Label (optional)"
            className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
          />
          <input
            value={clipContent}
            onChange={(e) => setClipContent(e.target.value)}
            placeholder="Paste URL, token, or text to share..."
            className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
          />
          <div className="flex items-center gap-2">
            <label className="text-[11px] text-zinc-400 flex items-center gap-1 shrink-0">
              <input type="checkbox" checked={pushPc} onChange={(e) => setPushPc(e.target.checked)} className="accent-emerald-500" />
              Push PC
            </label>
            <button type="submit" className="flex-1 py-2 px-3 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer">
              Send
            </button>
          </div>
        </form>

        <div className="divide-y divide-white/[0.06] max-h-64 overflow-y-auto">
          {clips.map((c) => (
            <div key={c.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0 flex-1">
                <div className="font-mono text-zinc-200 truncate">{c.content}</div>
                <div className="text-[11px] text-zinc-500">
                  {c.label} · {c.created_at.slice(0, 19).replace('T', ' ')}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    await copyToClipboard(c.content);
                    onToast('Copied to device clipboard');
                  }}
                  className="px-2 py-1 rounded bg-[#0b0b0d] text-zinc-200 cursor-pointer"
                >
                  Copy
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await postJson('/api/clips/pc_copy', { content: c.content });
                    onToast('Pushed to PC clipboard');
                  }}
                  className="px-2 py-1 rounded bg-[#0b0b0d] text-emerald-400 cursor-pointer"
                >
                  PC Copy
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await postJson('/api/clips/delete', { id: c.id });
                    await onRefreshFeeds();
                  }}
                  className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
