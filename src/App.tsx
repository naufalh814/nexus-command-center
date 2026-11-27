import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Cpu,
  Database,
  FileText,
  FlaskConical,
  FolderOpen,
  Gamepad2,
  HelpCircle,
  Laptop,
  LayoutDashboard,
  Menu,
  Network,
  QrCode,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wand2,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { CommandPalette } from './components/CommandPalette';
import { FilePreviewModal } from './components/FilePreviewModal';
import { NodeManagerModal } from './components/NodeManagerModal';
import {
  api,
  getMemoryToken,
  getWebSocketUrl,
  postJson,
  setApiBaseUrl,
  setMemoryToken,
} from './lib/api';
import { PAGE_META, tr } from './lib/i18n';
import {
  clearNodeToken,
  getActiveNodeId,
  loadNodeToken,
  loadSavedNodes,
  saveNodeToken,
  saveNodesList,
  setActiveNodeId,
} from './lib/nodeStore';
import { isMobileApp } from './lib/platform';
const AiPage = lazy(() => import('./pages/AiPage').then((m) => ({ default: m.AiPage })));
const AutomationPage = lazy(() => import('./pages/AutomationPage').then((m) => ({ default: m.AutomationPage })));
const DashPage = lazy(() => import('./pages/DashPage').then((m) => ({ default: m.DashPage })));
const DatabasePage = lazy(() => import('./pages/DatabasePage').then((m) => ({ default: m.DatabasePage })));
const DevWorkbenchPage = lazy(() => import('./pages/DevWorkbenchPage').then((m) => ({ default: m.DevWorkbenchPage })));
const DiagnosticsPage = lazy(() => import('./pages/DiagnosticsPage').then((m) => ({ default: m.DiagnosticsPage })));
const FilesPage = lazy(() => import('./pages/FilesPage').then((m) => ({ default: m.FilesPage })));
const GamingPage = lazy(() => import('./pages/GamingPage').then((m) => ({ default: m.GamingPage })));
const InfraPage = lazy(() => import('./pages/InfraPage').then((m) => ({ default: m.InfraPage })));
const MlOpsPage = lazy(() => import('./pages/MlOpsPage').then((m) => ({ default: m.MlOpsPage })));
const NetworkPage = lazy(() => import('./pages/NetworkPage').then((m) => ({ default: m.NetworkPage })));
const NotesKanbanPage = lazy(() => import('./pages/NotesKanbanPage').then((m) => ({ default: m.NotesKanbanPage })));
const QaPage = lazy(() => import('./pages/QaPage').then((m) => ({ default: m.QaPage })));
const SecurityHelpPage = lazy(() => import('./pages/SecurityHelpPage').then((m) => ({ default: m.SecurityHelpPage })));
const StudioPage = lazy(() => import('./pages/StudioPage').then((m) => ({ default: m.StudioPage })));
const TerminalPage = lazy(() => import('./pages/TerminalPage').then((m) => ({ default: m.TerminalPage })));
const TransferClipsPage = lazy(() => import('./pages/TransferClipsPage').then((m) => ({ default: m.TransferClipsPage })));
import type { ClipItem, Lang, PageId, PcNode, PreviewTarget, SystemStats, TransferItem } from './types';

const PAGE_ICONS: Record<PageId, any> = {
  dash: LayoutDashboard,
  gaming: Gamepad2,
  diag: Activity,
  infra: Server,
  net: Network,
  db: Database,
  qa: FlaskConical,
  dev: Code2,
  term: Terminal,
  ai: Bot,
  ml: Cpu,
  auto: Clock,
  files: FolderOpen,
  notes: FileText,
  conv: Wand2,
  clips: QrCode,
  sec: ShieldCheck,
  help: HelpCircle,
};

const GROUPS: Array<{ id: string; key: string }> = [
  { id: 'overview', key: 'grp_overview' },
  { id: 'infra', key: 'grp_infra' },
  { id: 'devqa', key: 'grp_devqa' },
  { id: 'aiml', key: 'grp_aiml' },
  { id: 'daily', key: 'grp_daily' },
];

export default function App() {
  const nativeMobile = isMobileApp();

  const [authChecked, setAuthChecked] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [controllerMode, setControllerMode] = useState(nativeMobile);

  const [savedNodes, setSavedNodes] = useState<PcNode[]>([]);
  const [activeNode, setActiveNode] = useState<PcNode | null>(null);
  const [nodeModalOpen, setNodeModalOpen] = useState(false);

  const [lang, setLang] = useState<Lang>('en');
  const [page, setPage] = useState<PageId>('dash');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const [stats, setStats] = useState<SystemStats | null>(null);
  const [cpuHist, setCpuHist] = useState<number[]>([]);
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    setTimeout(() => setToast(null), 3400);
  }, []);

  const refreshFeeds = useCallback(async () => {
    try {
      const [tf, cl] = await Promise.all([
        api<{ transfers: TransferItem[] }>('/api/transfer/feed'),
        api<{ clips: ClipItem[] }>('/api/clips'),
      ]);
      setTransfers(tf.transfers || []);
      setClips(cl.clips || []);
    } catch {
      // silent
    }
  }, []);

  const probeAndSelectNode = useCallback(async (node: PcNode) => {
    setApiBaseUrl(node.baseUrl);
    setActiveNode(node);
    await setActiveNodeId(node.id);
    setControllerMode(true);

    const existingToken = await loadNodeToken(node.id);
    setMemoryToken(existingToken);

    const status = await api<{ needsSetup: boolean; authenticated: boolean }>('/api/auth/status');
    setNeedsSetup(status.needsSetup);
    if (status.authenticated) {
      setAuthenticated(true);
    } else {
      setMemoryToken('');
      await clearNodeToken(node.id);
      setAuthenticated(false);
    }
  }, []);

  const addNode = useCallback(
    async (name: string, cleanBaseUrl: string): Promise<PcNode> => {
      const existing = savedNodes.find((n) => n.baseUrl === cleanBaseUrl);
      if (existing) {
        const updated = savedNodes.map((n) => (n.id === existing.id ? { ...n, name } : n));
        setSavedNodes(updated);
        await saveNodesList(updated);
        return { ...existing, name };
      }
      const nextNode: PcNode = {
        id: `pc_${Date.now().toString(36)}`,
        name,
        baseUrl: cleanBaseUrl,
        lastConnectedAt: new Date().toISOString(),
      };
      const updated = [nextNode, ...savedNodes];
      setSavedNodes(updated);
      await saveNodesList(updated);
      return nextNode;
    },
    [savedNodes],
  );

  const removeNode = useCallback(
    async (id: string) => {
      await clearNodeToken(id);
      const updated = savedNodes.filter((n) => n.id !== id);
      setSavedNodes(updated);
      await saveNodesList(updated);
      if (activeNode?.id === id) {
        setActiveNode(null);
        setMemoryToken('');
        setAuthenticated(false);
      }
    },
    [savedNodes, activeNode],
  );

  const useLocalHost = useCallback(() => {
    setControllerMode(false);
    setActiveNode(null);
    setApiBaseUrl('');
    setMemoryToken('');
    setStats(null);
    setCpuHist([]);
    api<{ needsSetup: boolean; authenticated: boolean }>('/api/auth/status')
      .then((s) => {
        setNeedsSetup(s.needsSetup);
        setAuthenticated(s.authenticated);
      })
      .catch(() => setAuthenticated(false));
  }, []);

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      const nodes = await loadSavedNodes();
      const lastId = await getActiveNodeId();
      if (!mounted) return;
      setSavedNodes(nodes);

      // Handle QR Pairing URL (?pair=...)
      const params = new URLSearchParams(window.location.search);
      const pairCode = params.get('pair');
      if (pairCode && !nativeMobile) {
        try {
          const res = await postJson<{ ok: boolean; token: string }>('/api/auth/pair-exchange', { code: pairCode });
          setMemoryToken(res.token);
          setAuthenticated(true);
          setNeedsSetup(false);
          window.history.replaceState({}, document.title, window.location.pathname);
        } catch (err: unknown) {
          showToast((err as Error).message, true);
        } finally {
          if (mounted) setAuthChecked(true);
        }
        return;
      }

      if (nativeMobile) {
        setControllerMode(true);
        const target = nodes.find((n) => n.id === lastId) || nodes[0] || null;
        if (target) {
          try {
            await probeAndSelectNode(target);
          } catch {
            if (mounted) {
              setActiveNode(target);
              setAuthenticated(false);
            }
          }
        }
        if (mounted) setAuthChecked(true);
        return;
      }

      // Web / Desktop local host startup
      try {
        const s = await api<{ needsSetup: boolean; authenticated: boolean }>('/api/auth/status');
        if (!mounted) return;
        setNeedsSetup(s.needsSetup);
        setAuthenticated(s.authenticated);
      } catch {
        // silent
      } finally {
        if (mounted) setAuthChecked(true);
      }
    }

    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [nativeMobile, probeAndSelectNode, showToast]);

  const activeBaseKey = activeNode?.baseUrl || '';

  useEffect(() => {
    if (!authenticated) return;
    setStats(null);
    setCpuHist([]);

    api<SystemStats>('/api/stats')
      .then((s) => {
        setStats(s);
        setCpuHist((h) => [...h.slice(-29), s.cpu_percent]);
      })
      .catch(() => {});
    void refreshFeeds();

    const ws = new WebSocket(getWebSocketUrl());

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: getMemoryToken() }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { event: string; data: any };
        if (msg.event === 'telemetry' && msg.data) {
          const st = msg.data as SystemStats;
          setStats(st);
          setCpuHist((h) => [...h.slice(-29), st.cpu_percent]);
        } else if (msg.event === 'transfer:update' || msg.event === 'clips:update') {
          void refreshFeeds();
        } else if (msg.event === 'notification' && msg.data?.title) {
          showToast(`${msg.data.title}: ${msg.data.message || ''}`, msg.data.level === 'warn');
        }
      } catch {
        // ignore malformed frames
      }
    };

    return () => ws.close();
  }, [authenticated, activeBaseKey, refreshFeeds, showToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#0e0e10] text-zinc-400 flex items-center justify-center text-sm font-mono">
        Initializing NEXUS PC...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AuthGate
        needsSetup={needsSetup}
        lang={lang}
        controllerMode={controllerMode}
        savedNodes={savedNodes}
        activeNode={activeNode}
        onLangChange={setLang}
        onSelectNode={probeAndSelectNode}
        onAddNode={addNode}
        onRemoveNode={removeNode}
        onAuthenticated={async (tok, node) => {
          setMemoryToken(tok);
          if (node) {
            setApiBaseUrl(node.baseUrl);
            setActiveNode(node);
            await saveNodeToken(node.id, tok);
          }
          setAuthenticated(true);
          setNeedsSetup(false);
        }}
      />
    );
  }

  const currentMeta = PAGE_META.find((m) => m.id === page) || PAGE_META[0];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#08080a] border-r border-white/[0.08] safe-top safe-bottom">
      <div className="h-14 px-4 flex items-center justify-between border-b border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Sparkles className="w-4 h-4" />
          </div>
          <span className="font-bold text-sm tracking-tight text-white">NEXUS PC</span>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1 text-zinc-400 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-3">
        {GROUPS.map((grp) => {
          const items = PAGE_META.filter((p) => p.group === grp.id);
          const collapsed = Boolean(collapsedGroups[grp.id]);
          return (
            <div key={grp.id}>
              <button
                type="button"
                onClick={() => setCollapsedGroups((prev) => ({ ...prev, [grp.id]: !collapsed }))}
                className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300 cursor-pointer"
              >
                <span>{tr(lang, grp.key)}</span>
                {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              {!collapsed && (
                <div className="mt-1 space-y-0.5">
                  {items.map((item) => {
                    const Icon = PAGE_ICONS[item.id];
                    const active = page === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setPage(item.id);
                          setDrawerOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1db954]/15 text-emerald-400 font-semibold'
                            : 'text-zinc-400 hover:bg-[#161619] hover:text-zinc-100'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{tr(lang, item.key, item.fallback)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0e0e10] text-zinc-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{renderSidebarContent()}</aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 h-full">{renderSidebarContent()}</div>
          <div className="flex-1 bg-black/60" onClick={() => setDrawerOpen(false)} />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen pb-16 lg:pb-0">
        <header className="min-h-14 px-4 lg:px-6 border-b border-white/[0.08] bg-[#0e0e10]/90 backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-3 safe-top">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-1.5 rounded-lg bg-[#161619] border border-white/[0.08] text-zinc-200 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs font-medium text-zinc-400 truncate">
              NEXUS PC <span className="mx-1.5 text-zinc-600">/</span>
              <span className="text-zinc-100 font-semibold">{tr(lang, currentMeta.key, currentMeta.fallback)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setNodeModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161619] hover:bg-[#1e1e22] border border-white/[0.08] text-xs font-mono text-zinc-200 cursor-pointer max-w-[160px] truncate"
            >
              <Laptop className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{controllerMode && activeNode ? activeNode.name : 'Local PC'}</span>
            </button>

            <div className="inline-flex bg-[#161619] border border-white/[0.08] rounded-lg p-0.5 text-[11px] font-mono">
              {(['id', 'en'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLang(l)}
                  className={`px-2 py-1 rounded cursor-pointer ${
                    lang === l ? 'bg-[#25252b] text-white font-semibold' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {l.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161619] hover:bg-[#1e1e22] border border-white/[0.08] text-xs text-zinc-300 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-zinc-400" />
              <span className="font-mono text-[11px]">Ctrl+K</span>
            </button>

            <button
              type="button"
              onClick={() => setPage('clips')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{tr(lang, 'btn_transfer_qr')}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">
          <Suspense
            fallback={
              <div className="py-20 flex items-center justify-center text-xs font-mono text-zinc-500">
                Loading module...
              </div>
            }
          >
            {page === 'dash' && (
              <DashPage stats={stats} cpuHist={cpuHist} lang={lang} onNavigate={setPage} onToast={showToast} />
            )}
            {page === 'gaming' && <GamingPage lang={lang} onToast={showToast} />}
            {page === 'diag' && <DiagnosticsPage lang={lang} onToast={showToast} />}
            {page === 'infra' && <InfraPage lang={lang} onToast={showToast} />}
            {page === 'net' && <NetworkPage lang={lang} onToast={showToast} />}
            {page === 'db' && <DatabasePage lang={lang} onToast={showToast} />}
            {page === 'qa' && <QaPage lang={lang} onToast={showToast} />}
            {page === 'dev' && <DevWorkbenchPage lang={lang} onToast={showToast} />}
            {page === 'term' && <TerminalPage lang={lang} onToast={showToast} />}
            {page === 'ai' && <AiPage lang={lang} onToast={showToast} />}
            {page === 'ml' && <MlOpsPage lang={lang} onToast={showToast} />}
            {page === 'auto' && <AutomationPage lang={lang} onToast={showToast} />}
            {page === 'files' && <FilesPage lang={lang} onPreview={setPreviewTarget} onToast={showToast} />}
            {page === 'notes' && <NotesKanbanPage lang={lang} onToast={showToast} />}
            {page === 'conv' && <StudioPage lang={lang} onToast={showToast} />}
            {page === 'clips' && (
              <TransferClipsPage
                stats={stats}
                transfers={transfers}
                clips={clips}
                lang={lang}
                onRefreshFeeds={refreshFeeds}
                onPreview={setPreviewTarget}
                onToast={showToast}
              />
            )}
            {(page === 'sec' || page === 'help') && (
              <SecurityHelpPage mode={page} lang={lang} onToast={showToast} />
            )}
          </Suspense>
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 min-h-14 bg-[#08080a]/95 backdrop-blur border-t border-white/[0.08] grid grid-cols-5 safe-bottom">
        {[
          { id: 'dash' as PageId, label: tr(lang, 'mob_hub'), icon: LayoutDashboard },
          { id: 'files' as PageId, label: tr(lang, 'mob_files'), icon: FolderOpen },
          { id: 'conv' as PageId, label: tr(lang, 'mob_studio'), icon: Wand2 },
          { id: 'clips' as PageId, label: tr(lang, 'mob_transfer'), icon: QrCode },
        ].map((b) => {
          const Icon = b.icon;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setPage(b.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] cursor-pointer ${
                page === b.id ? 'text-emerald-400 font-semibold' : 'text-zinc-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{b.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] text-zinc-500 cursor-pointer"
        >
          <Menu className="w-4 h-4" />
          <span>{tr(lang, 'mob_menu')}</span>
        </button>
      </nav>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-18 lg:bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border text-xs font-medium shadow-xl ${
            toast.isError
              ? 'bg-[#1a1113] border-red-500/40 text-red-200'
              : 'bg-[#161619] border-emerald-500/40 text-zinc-100'
          }`}
        >
          {toast.msg}
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        lang={lang}
        onClose={() => setPaletteOpen(false)}
        onNavigate={setPage}
        onRunMacro={async (cmd, name) => {
          try {
            await postJson('/api/terminal/exec', { command: cmd });
            showToast(`Executed macro: ${name}`);
          } catch (err: unknown) {
            showToast((err as Error).message, true);
          }
        }}
      />

      <NodeManagerModal
        open={nodeModalOpen}
        lang={lang}
        controllerMode={controllerMode}
        isNativeMobile={nativeMobile}
        nodes={savedNodes}
        activeNode={activeNode}
        onClose={() => setNodeModalOpen(false)}
        onSelectNode={probeAndSelectNode}
        onAddNode={addNode}
        onRemoveNode={removeNode}
        onUseLocalHost={useLocalHost}
        onToast={showToast}
      />

      <FilePreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} onToast={showToast} />
    </div>
  );
}
