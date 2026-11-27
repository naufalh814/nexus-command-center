import { useEffect, useState } from 'react';
import { Command, Play, Terminal } from 'lucide-react';
import { api } from '../lib/api';
import { PAGE_META, tr } from '../lib/i18n';
import type { Lang, PageId } from '../types';

interface MacroRow {
  id: number;
  name: string;
  command: string;
  description: string;
}

interface CommandPaletteProps {
  open: boolean;
  lang: Lang;
  onClose: () => void;
  onNavigate: (page: PageId) => void;
  onRunMacro: (command: string, name: string) => void;
}

export function CommandPalette({ open, lang, onClose, onNavigate, onRunMacro }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [macros, setMacros] = useState<MacroRow[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    api<{ macros: MacroRow[] }>('/api/macros')
      .then((d) => setMacros(d.macros || []))
      .catch(() => setMacros([]));
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filteredPages = PAGE_META.filter((p) => {
    const label = tr(lang, p.key, p.fallback).toLowerCase();
    return !q || label.includes(q) || p.id.includes(q);
  });
  const filteredMacros = macros.filter(
    (m) => !q || m.name.toLowerCase().includes(q) || m.command.toLowerCase().includes(q),
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#161619] border border-white/[0.12] rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/[0.08] bg-[#0e0e10]">
          <Command className="w-4 h-4 text-emerald-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && filteredPages.length > 0) {
                onNavigate(filteredPages[0].id);
                onClose();
              }
            }}
            placeholder={
              lang === 'id'
                ? 'Cari modul halaman atau makro terminal...'
                : 'Jump to page module or run saved macro...'
            }
            className="w-full bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
          />
          <span className="text-[11px] font-mono text-zinc-500 shrink-0">ESC</span>
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-2 divide-y divide-white/[0.06]">
          <div className="pb-2">
            <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              {lang === 'id' ? 'Modul Halaman' : 'Modules'}
            </div>
            {filteredPages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onNavigate(p.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-2 rounded-lg text-sm text-zinc-200 hover:bg-[#1e1e22] hover:text-white flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>{tr(lang, p.key, p.fallback)}</span>
                <span className="text-xs font-mono text-zinc-500">{p.id}</span>
              </button>
            ))}
            {filteredPages.length === 0 && (
              <div className="px-3 py-2 text-xs text-zinc-500">
                {lang === 'id' ? 'Tidak ada modul cocok.' : 'No matching modules.'}
              </div>
            )}
          </div>

          {filteredMacros.length > 0 && (
            <div className="pt-2">
              <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {lang === 'id' ? 'Makro Terminal' : 'Terminal Macros'}
              </div>
              {filteredMacros.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onRunMacro(m.command, m.name);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm text-zinc-200 hover:bg-[#1e1e22] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="truncate">
                      <span className="font-medium text-white">{m.name}</span>
                      <span className="text-xs font-mono text-zinc-500 ml-2">{m.command}</span>
                    </div>
                  </div>
                  <Play className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
