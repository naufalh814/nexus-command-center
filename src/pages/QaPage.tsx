import { useEffect, useState, type FormEvent } from 'react';
import { CheckSquare, Diff, FlaskConical, Gauge, Plus, Send, Trash2 } from 'lucide-react';
import { api, postJson } from '../lib/api';
import type { Lang } from '../types';

interface ApiCollectionRow {
  id: number;
  name: string;
  method: string;
  url: string;
  headers: string;
  body: string;
}

interface EnvRow {
  id: number;
  name: string;
  vars_json: string;
}

interface TestCaseRow {
  id: number;
  title: string;
  steps: string;
  expected: string;
  status: string;
  updated_at: string;
}

interface QaPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function QaPage({ lang, onToast }: QaPageProps) {
  const [tab, setTab] = useState<'http' | 'load' | 'diff' | 'cases'>('http');
  const [collections, setCollections] = useState<ApiCollectionRow[]>([]);
  const [envs, setEnvs] = useState<EnvRow[]>([]);
  const [tests, setTests] = useState<TestCaseRow[]>([]);

  const [reqName, setReqName] = useState('');
  const [method, setMethod] = useState('GET');
  const [url, setUrl] = useState('https://httpbin.org/get');
  const [headersText, setHeadersText] = useState('{\n  "Accept": "application/json"\n}');
  const [bodyText, setBodyText] = useState('');
  const [selectedEnv, setSelectedEnv] = useState<string>('');
  const [httpResp, setHttpResp] = useState<{ status: number; ms: number; headers: Record<string, string>; body: string } | null>(null);

  const [loadUrl, setLoadUrl] = useState('https://httpbin.org/get');
  const [loadTotal, setLoadTotal] = useState('20');
  const [loadConc, setLoadConc] = useState('5');
  const [loadMethod, setLoadMethod] = useState('GET');
  const [loadRes, setLoadRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const [diffA, setDiffA] = useState('{\n  "service": "nexus",\n  "version": "5.0"\n}');
  const [diffB, setDiffB] = useState('{\n  "service": "nexus",\n  "version": "6.0",\n  "ai": "gemini"\n}');
  const [diffOut, setDiffOut] = useState('');

  const [tcTitle, setTcTitle] = useState('');
  const [tcSteps, setTcSteps] = useState('');
  const [tcExpected, setTcExpected] = useState('');

  async function loadCollections() {
    try {
      const d = await api<{ collections: ApiCollectionRow[]; envs: EnvRow[]; tests: TestCaseRow[] }>('/api/qa/collections');
      setCollections(d.collections || []);
      setEnvs(d.envs || []);
      setTests(d.tests || []);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  useEffect(() => {
    void loadCollections();
  }, []);

  function applyEnvVars(raw: string): string {
    if (!selectedEnv) return raw;
    const env = envs.find((e) => String(e.id) === selectedEnv);
    if (!env) return raw;
    try {
      const map = JSON.parse(env.vars_json) as Record<string, string>;
      return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => (map[k] !== undefined ? String(map[k]) : `{{${k}}}`));
    } catch {
      return raw;
    }
  }

  async function sendHttp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const parsedHeaders = JSON.parse(applyEnvVars(headersText || '{}'));
      const res = await postJson<any>('/api/net/http', {
        url: applyEnvVars(url),
        method,
        headers: parsedHeaders,
        body: applyEnvVars(bodyText),
      });
      setHttpResp(res);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function saveRequest() {
    await postJson('/api/qa/collections', {
      name: reqName.trim() || `${method} ${url.slice(0, 28)}`,
      method,
      url,
      headers: headersText,
      body: bodyText,
    });
    setReqName('');
    await loadCollections();
    onToast('Request saved to collection');
  }

  async function runLoad(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await postJson('/api/qa/load', {
        url: applyEnvVars(loadUrl),
        total: Number(loadTotal) || 20,
        concurrency: Number(loadConc) || 5,
        method: loadMethod,
      });
      setLoadRes(res);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function runDiff() {
    const res = await postJson<{ diff: string }>('/api/qa/diff', { a: diffA, b: diffB });
    setDiffOut(res.diff);
  }

  async function addTestCase(e: FormEvent) {
    e.preventDefault();
    if (!tcTitle.trim()) return;
    await postJson('/api/qa/tests', { title: tcTitle.trim(), steps: tcSteps.trim(), expected: tcExpected.trim() });
    setTcTitle('');
    setTcSteps('');
    setTcExpected('');
    await loadCollections();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Lab QA & Beban' : 'QA & Load Lab'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            HTTP API runner with saved collections & env substitution, concurrent load benchmarking, diff engine, and QA test cases.
          </p>
        </div>

        <div className="inline-flex bg-[#161619] border border-white/[0.08] rounded-xl p-1 gap-1">
          {[
            { id: 'http', label: 'API Runner', icon: FlaskConical },
            { id: 'load', label: 'Load Test', icon: Gauge },
            { id: 'diff', label: 'Text/JSON Diff', icon: Diff },
            { id: 'cases', label: 'Test Cases', icon: CheckSquare },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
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

      {tab === 'http' && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Collections</span>
              <select
                value={selectedEnv}
                onChange={(e) => setSelectedEnv(e.target.value)}
                className="px-2 py-1 rounded bg-[#0b0b0d] border border-white/[0.08] text-[11px] font-mono text-zinc-200"
              >
                <option value="">No Env</option>
                {envs.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {collections.map((c) => (
                <div key={c.id} className="p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.06] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMethod(c.method);
                      setUrl(c.url);
                      setHeadersText(c.headers);
                      setBodyText(c.body);
                    }}
                    className="min-w-0 text-left flex-1 cursor-pointer"
                  >
                    <div className="text-xs font-medium text-white truncate">{c.name}</div>
                    <div className="text-[11px] font-mono text-emerald-400 truncate">
                      {c.method} <span className="text-zinc-500">{c.url}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await postJson('/api/qa/collections/delete', { id: c.id });
                      await loadCollections();
                    }}
                    className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3 bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <form onSubmit={sendHttp} className="flex flex-wrap gap-2">
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-emerald-400 font-bold"
              >
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </form>

            <div className="flex gap-2">
              <input
                value={reqName}
                onChange={(e) => setReqName(e.target.value)}
                placeholder="Collection label..."
                className="flex-1 px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
              />
              <button
                type="button"
                onClick={saveRequest}
                className="px-3 py-1.5 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs font-medium text-white cursor-pointer"
              >
                Save to Collection
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] font-mono text-zinc-400 mb-1">Headers (JSON)</div>
                <textarea
                  value={headersText}
                  onChange={(e) => setHeadersText(e.target.value)}
                  className="w-full h-28 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
                />
              </div>
              <div>
                <div className="text-[11px] font-mono text-zinc-400 mb-1">Request Body</div>
                <textarea
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  className="w-full h-28 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
                />
              </div>
            </div>

            {httpResp && (
              <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                  <span className={httpResp.status < 400 ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                    HTTP {httpResp.status}
                  </span>
                  <span className="text-zinc-400">{httpResp.ms} ms</span>
                </div>
                <pre className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] font-mono text-xs text-zinc-300 max-h-64 overflow-auto whitespace-pre-wrap">
                  {httpResp.body}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'load' && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <form onSubmit={runLoad} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <select
              value={loadMethod}
              onChange={(e) => setLoadMethod(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            >
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="HEAD">HEAD</option>
            </select>
            <input
              value={loadUrl}
              onChange={(e) => setLoadUrl(e.target.value)}
              placeholder="Target URL"
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={200}
                value={loadTotal}
                onChange={(e) => setLoadTotal(e.target.value)}
                title="Total requests (max 200)"
                className="w-full px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <input
                type="number"
                min={1}
                max={30}
                value={loadConc}
                onChange={(e) => setLoadConc(e.target.value)}
                title="Concurrency (max 30)"
                className="w-full px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              {busy ? 'Running...' : 'Start Benchmark'}
            </button>
          </form>

          {loadRes && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono tabular-nums text-xs">
              <div className="p-3 rounded-lg bg-[#0b0b0d]">
                <span className="text-zinc-500 block">Throughput</span>
                <span className="text-lg font-bold text-emerald-400">{loadRes.rps} RPS</span>
              </div>
              <div className="p-3 rounded-lg bg-[#0b0b0d]">
                <span className="text-zinc-500 block">Avg Latency</span>
                <span className="text-lg font-bold text-white">{loadRes.avg_ms} ms</span>
              </div>
              <div className="p-3 rounded-lg bg-[#0b0b0d]">
                <span className="text-zinc-500 block">p95 Latency</span>
                <span className="text-lg font-bold text-white">{loadRes.p95_ms} ms</span>
              </div>
              <div className="p-3 rounded-lg bg-[#0b0b0d]">
                <span className="text-zinc-500 block">Error Rate</span>
                <span className={`text-lg font-bold ${loadRes.error_rate_pct > 0 ? 'text-red-400' : 'text-white'}`}>
                  {loadRes.error_rate_pct}%
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#0b0b0d]">
                <span className="text-zinc-500 block">Status Map</span>
                <span className="text-zinc-200">{JSON.stringify(loadRes.status_codes)}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'diff' && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <textarea
              value={diffA}
              onChange={(e) => setDiffA(e.target.value)}
              className="h-44 p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
            />
            <textarea
              value={diffB}
              onChange={(e) => setDiffB(e.target.value)}
              className="h-44 p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
            />
          </div>
          <button
            type="button"
            onClick={runDiff}
            className="px-4 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
          >
            Compute Line Diff
          </button>
          {diffOut && (
            <pre className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] font-mono text-xs text-zinc-200 max-h-64 overflow-auto whitespace-pre-wrap">
              {diffOut}
            </pre>
          )}
        </div>
      )}

      {tab === 'cases' && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <form onSubmit={addTestCase} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              value={tcTitle}
              onChange={(e) => setTcTitle(e.target.value)}
              placeholder="Test case title..."
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
            <input
              value={tcSteps}
              onChange={(e) => setTcSteps(e.target.value)}
              placeholder="Steps..."
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
            <input
              value={tcExpected}
              onChange={(e) => setTcExpected(e.target.value)}
              placeholder="Expected outcome..."
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Case
            </button>
          </form>

          <div className="divide-y divide-white/[0.06]">
            {tests.map((tc) => (
              <div key={tc.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-white">{tc.title}</div>
                  <div className="text-zinc-400 mt-0.5">
                    {tc.steps} · Expected: {tc.expected}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {(['pending', 'passed', 'failed'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={async () => {
                        await postJson('/api/qa/tests', { id: tc.id, status: st });
                        await loadCollections();
                      }}
                      className={`px-2 py-1 rounded capitalize cursor-pointer ${
                        tc.status === st
                          ? st === 'passed'
                            ? 'bg-emerald-500/20 text-emerald-400 font-semibold'
                            : st === 'failed'
                              ? 'bg-red-500/20 text-red-400 font-semibold'
                              : 'bg-[#25252b] text-white'
                          : 'bg-[#0b0b0d] text-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={async () => {
                      await postJson('/api/qa/tests/delete', { id: tc.id });
                      await loadCollections();
                    }}
                    className="p-1.5 text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
