import { useEffect, useState } from 'react';
import { Download, FileText, Save, X } from 'lucide-react';
import { api, postJson, requestFileTicketUrl } from '../lib/api';
import type { PreviewTarget } from '../types';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.mkv']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.flac', '.m4a']);
const TEXT_EXTS = new Set([
  '.txt',
  '.md',
  '.json',
  '.yaml',
  '.yml',
  '.py',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.html',
  '.css',
  '.sql',
  '.sh',
  '.csv',
  '.log',
  '.env',
  '.toml',
  '.ini',
  '.xml',
  '.conf',
]);

interface FilePreviewModalProps {
  target: PreviewTarget | null;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function FilePreviewModal({ target, onClose, onToast }: FilePreviewModalProps) {
  const [ticketUrl, setTicketUrl] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [textContent, setTextContent] = useState('');
  const [isText, setIsText] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!target) return;
    let active = true;
    const ext = (target.ext || '').toLowerCase();
    setError('');
    setTicketUrl('');
    setDownloadUrl('');
    setTextContent('');
    setIsText(false);
    setLoading(true);

    requestFileTicketUrl(target.path, false)
      .then((u) => {
        if (active) setDownloadUrl(u);
      })
      .catch(() => {});

    if (IMAGE_EXTS.has(ext) || VIDEO_EXTS.has(ext) || AUDIO_EXTS.has(ext) || ext === '.pdf') {
      requestFileTicketUrl(target.path, true)
        .then((u) => {
          if (active) setTicketUrl(u);
        })
        .catch((err: Error) => {
          if (active) setError(err.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else if (TEXT_EXTS.has(ext) || !ext) {
      setIsText(true);
      api<{ content: string }>(`/api/file/read?path=${encodeURIComponent(target.path)}`)
        .then((d) => {
          if (active) setTextContent(d.content);
        })
        .catch((err: Error) => {
          if (active) setError(err.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [target]);

  if (!target) return null;

  const ext = (target.ext || '').toLowerCase();

  async function saveText() {
    if (!target) return;
    setSaving(true);
    try {
      await postJson('/api/file/save', { path: target.path, content: textContent });
      onToast(`Saved ${target.name}`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-[#161619] border border-white/[0.12] rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08] bg-[#0e0e10]">
          <div className="min-w-0 flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="truncate">
              <div className="text-sm font-semibold text-white truncate">{target.name}</div>
              <div className="text-[11px] font-mono text-zinc-500 truncate">{target.path}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isText && !error && (
              <button
                type="button"
                onClick={saveText}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save'}
              </button>
            )}
            {downloadUrl && (
              <a
                href={downloadUrl}
                download={target.name}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] border border-white/[0.08] text-zinc-200 text-xs font-medium transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1e1e22] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 bg-[#0b0b0d]">
          {loading && <div className="text-sm text-zinc-400 py-8 text-center">Loading preview...</div>}
          {!loading && error && <div className="text-sm text-red-400 py-6 text-center">{error}</div>}
          {!loading && !error && IMAGE_EXTS.has(ext) && ticketUrl && (
            <img src={ticketUrl} alt={target.name} className="max-w-full max-h-[70vh] mx-auto rounded-lg" />
          )}
          {!loading && !error && VIDEO_EXTS.has(ext) && ticketUrl && (
            <video src={ticketUrl} controls className="w-full max-h-[70vh] rounded-lg bg-black" />
          )}
          {!loading && !error && AUDIO_EXTS.has(ext) && ticketUrl && (
            <div className="py-10 flex flex-col items-center gap-4">
              <audio src={ticketUrl} controls className="w-full max-w-md" />
            </div>
          )}
          {!loading && !error && ext === '.pdf' && ticketUrl && (
            <iframe src={ticketUrl} title={target.name} className="w-full h-[70vh] rounded-lg border border-white/[0.08]" />
          )}
          {!loading && !error && isText && (
            <textarea
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              spellCheck={false}
              className="w-full h-[64vh] bg-[#161619] border border-white/[0.08] rounded-xl p-3 font-mono text-xs text-zinc-200 focus:outline-none focus:border-emerald-500 resize-none"
            />
          )}
          {!loading &&
            !error &&
            !isText &&
            !IMAGE_EXTS.has(ext) &&
            !VIDEO_EXTS.has(ext) &&
            !AUDIO_EXTS.has(ext) &&
            ext !== '.pdf' && (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm text-zinc-400">Binary file format ({ext || 'unknown'}). Use Download above.</p>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
