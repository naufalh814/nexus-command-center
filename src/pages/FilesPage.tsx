import { useEffect, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  ArrowUp,
  Download,
  Eye,
  File as FileIcon,
  Folder,
  FolderPlus,
  HardDrive,
  Pin,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, fmtBytes, getMemoryToken, postJson, requestFileTicketUrl, resolveApiUrl } from '../lib/api';
import type { FileEntry, FileListResponse, Lang, PreviewTarget } from '../types';

interface FilesPageProps {
  lang: Lang;
  onPreview: (target: PreviewTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const IMG_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

export function FilesPage({ lang, onPreview, onToast }: FilesPageProps) {
  const [data, setData] = useState<FileListResponse | null>(null);
  const [items, setItems] = useState<FileEntry[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [modeLabel, setModeLabel] = useState('');
  const [gallery, setGallery] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [newFolder, setNewFolder] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);

  async function loadDir(dirPath = '') {
    try {
      const res = await api<FileListResponse>(`/api/files${dirPath ? `?path=${encodeURIComponent(dirPath)}` : ''}`);
      setData(res);
      setItems(res.items || []);
      setModeLabel('');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  useEffect(() => {
    void loadDir('');
  }, []);

  useEffect(() => {
    if (!gallery) return;
    const imgs = items.filter((it) => !it.is_dir && IMG_EXTS.has(it.ext.toLowerCase())).slice(0, 24);
    imgs.forEach((it) => {
      if (thumbs[it.path]) return;
      requestFileTicketUrl(it.path, true)
        .then((u) => setThumbs((prev) => ({ ...prev, [it.path]: u })))
        .catch(() => {});
    });
  }, [gallery, items]);

  async function doSearch() {
    if (!searchQ.trim() || !data) return;
    const res = await api<{ items: FileEntry[] }>(
      `/api/files/search?path=${encodeURIComponent(data.cwd)}&q=${encodeURIComponent(searchQ.trim())}`,
    );
    setItems(res.items || []);
    setModeLabel(`Search: "${searchQ.trim()}"`);
  }

  async function showLargest() {
    if (!data) return;
    const res = await api<{ items: FileEntry[] }>(`/api/files/largest?path=${encodeURIComponent(data.cwd)}`);
    setItems(res.items || []);
    setModeLabel('Largest files');
  }

  async function uploadFiles(fileList: FileList | null) {
    if (!fileList || !fileList.length || !data) return;
    setUploading(true);
    try {
      for (const f of Array.from(fileList)) {
        const res = await fetch(resolveApiUrl('/api/file/upload'), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${getMemoryToken()}`,
            'X-Target-Dir': encodeURIComponent(data.cwd),
            'X-Filename': encodeURIComponent(f.name),
            'X-Source': encodeURIComponent('explorer'),
          },
          body: f,
        });
        if (!res.ok) throw new Error(`Failed uploading ${f.name}`);
      }
      onToast(`Uploaded ${fileList.length} file(s)`);
      await loadDir(data.cwd);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setUploading(false);
    }
  }

  async function createFolder() {
    if (!newFolder.trim() || !data) return;
    try {
      await postJson('/api/file/mkdir', { parent: data.cwd, name: newFolder.trim() });
      setNewFolder('');
      await loadDir(data.cwd);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function triggerDownload(it: FileEntry) {
    try {
      const url = await requestFileTicketUrl(it.path, false);
      const a = document.createElement('a');
      a.href = url;
      a.download = it.is_dir ? `${it.name}.zip` : it.name;
      a.click();
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function pinToTransfer(it: FileEntry) {
    try {
      await postJson('/api/transfer/pin', { path: it.path, source: 'explorer' });
      onToast(`Pinned ${it.name} to Transfer Inbox`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function deleteEntry(it: FileEntry) {
    try {
      await postJson('/api/file/delete', { path: it.path });
      onToast(`Deleted ${it.name}`);
      await loadDir(data?.cwd || '');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  return (
    <div
      className="space-y-4"
      onDragOver={(e: DragEvent) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e: DragEvent) => {
        e.preventDefault();
        setDragActive(false);
        void uploadFiles(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Penjelajah Berkas' : 'File Explorer'}
          </h1>
          <p className="text-xs font-mono text-zinc-400 mt-0.5 truncate max-w-2xl">
            {data?.cwd || '~'} {modeLabel ? `· ${modeLabel}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            {uploading ? 'Uploading...' : 'Upload Files'}
            <input type="file" multiple onChange={(e: ChangeEvent<HTMLInputElement>) => uploadFiles(e.target.files)} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => setGallery((g) => !g)}
            className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
              gallery ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400' : 'bg-[#161619] border-white/[0.08] text-zinc-300'
            }`}
          >
            {gallery ? 'List View' : 'Gallery View'}
          </button>
        </div>
      </div>

      {/* Quick Roots & Actions */}
      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-3 flex flex-wrap items-center gap-2">
        {data?.parent && (
          <button
            type="button"
            onClick={() => loadDir(data.parent!)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0b0b0d] text-xs text-zinc-200 hover:text-white cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" /> Up
          </button>
        )}
        {data &&
          [
            { label: 'Home', path: data.home },
            { label: 'Downloads', path: data.downloads },
            { label: 'LAN Drop', path: data.drop_dir },
          ].map((r) => (
            <button
              key={r.label}
              type="button"
              onClick={() => loadDir(r.path)}
              className="px-2.5 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.06] text-xs text-zinc-300 hover:text-white cursor-pointer"
            >
              {r.label}
            </button>
          ))}
        {data?.roots.map((rt) => (
          <button
            key={rt}
            type="button"
            onClick={() => loadDir(rt)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0b0b0d] text-xs font-mono text-zinc-400 hover:text-white cursor-pointer"
          >
            <HardDrive className="w-3 h-3" /> {rt}
          </button>
        ))}

        <div className="flex-1 min-w-[200px] flex gap-1.5 ml-auto">
          <input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && doSearch()}
            placeholder="Search files..."
            className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
          />
          <button type="button" onClick={doSearch} className="px-2.5 py-1.5 rounded-lg bg-[#1e1e22] text-zinc-200 cursor-pointer">
            <Search className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={showLargest} className="px-2.5 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-zinc-200 cursor-pointer">
            Largest
          </button>
        </div>
      </div>

      {/* New Folder + Drop hint */}
      <div className={`bg-[#161619] border rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 ${dragActive ? 'border-emerald-500' : 'border-white/[0.08]'}`}>
        <div className="flex items-center gap-2">
          <input
            value={newFolder}
            onChange={(e) => setNewFolder(e.target.value)}
            placeholder="New folder name..."
            className="px-2.5 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
          />
          <button
            type="button"
            onClick={createFolder}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-white cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" /> Create
          </button>
        </div>
        <span className="text-xs text-zinc-500">
          {dragActive ? 'Drop files anywhere to upload to this folder!' : 'Tip: Drag & drop files here or click any file to preview/edit.'}
        </span>
      </div>

      {gallery ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
          {items.map((it) => (
            <div
              key={it.path}
              onClick={() => (it.is_dir ? loadDir(it.path) : onPreview({ path: it.path, name: it.name, ext: it.ext }))}
              className="bg-[#161619] border border-white/[0.08] hover:border-emerald-500/40 rounded-xl p-3 cursor-pointer flex flex-col justify-between gap-2"
            >
              <div className="h-24 rounded-lg bg-[#0b0b0d] flex items-center justify-center overflow-hidden">
                {it.is_dir ? (
                  <Folder className="w-8 h-8 text-emerald-400" />
                ) : thumbs[it.path] ? (
                  <img src={thumbs[it.path]} alt={it.name} className="w-full h-full object-cover" />
                ) : (
                  <FileIcon className="w-7 h-7 text-zinc-500" />
                )}
              </div>
              <div className="text-xs text-zinc-200 truncate">{it.name}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="divide-y divide-white/[0.06] max-h-[540px] overflow-y-auto">
            {items.map((it) => (
              <div key={it.path} className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#1e1e22]/50 text-xs">
                <button
                  type="button"
                  onClick={() => (it.is_dir ? loadDir(it.path) : onPreview({ path: it.path, name: it.name, ext: it.ext }))}
                  className="min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer"
                >
                  {it.is_dir ? (
                    <Folder className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <FileIcon className="w-4 h-4 text-zinc-400 shrink-0" />
                  )}
                  <span className="text-zinc-100 truncate font-medium">{it.name}</span>
                </button>
                <div className="flex items-center gap-3 font-mono tabular-nums text-zinc-500 shrink-0">
                  <span className="hidden sm:inline">{it.is_dir ? 'DIR' : fmtBytes(it.size)}</span>
                  <span className="hidden md:inline">{it.mtime.slice(0, 16).replace('T', ' ')}</span>
                  <div className="flex items-center gap-1">
                    {!it.is_dir && (
                      <>
                        <button
                          type="button"
                          onClick={() => onPreview({ path: it.path, name: it.name, ext: it.ext })}
                          title="Preview"
                          className="p-1.5 rounded hover:bg-[#27272d] text-zinc-300 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => pinToTransfer(it)}
                          title="Pin to Transfer Inbox"
                          className="p-1.5 rounded hover:bg-[#27272d] text-emerald-400 cursor-pointer"
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => triggerDownload(it)}
                      title={it.is_dir ? 'Download ZIP' : 'Download'}
                      className="p-1.5 rounded hover:bg-[#27272d] text-zinc-300 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteEntry(it)}
                      title="Delete"
                      className="p-1.5 rounded hover:bg-[#27272d] text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {items.length === 0 && <div className="p-8 text-center text-xs text-zinc-500">Folder is empty.</div>}
          </div>
        </div>
      )}
    </div>
  );
}
