import { useEffect, useState, type FormEvent } from 'react';
import { Database, Download, Play, Sparkles, Table2 } from 'lucide-react';
import { api, downloadTextBlob, postJson } from '../lib/api';
import type { Lang } from '../types';

interface HistoryRow {
  id: number;
  ts: string;
  db_path: string;
  sql_text: string;
  ms: number;
}

interface DatabasePageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function DatabasePage({ lang, onToast }: DatabasePageProps) {
  const [dbTarget, setDbTarget] = useState('');
  const [tables, setTables] = useState<string[]>([]);
  const [sql, setSql] = useState('SELECT name, type FROM sqlite_master WHERE type IN (\'table\', \'index\') ORDER BY name;');
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<unknown[][]>([]);
  const [execMs, setExecMs] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);

  const [aiQuestion, setAiQuestion] = useState('');
  const [aiExplain, setAiExplain] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  async function loadTables(target = dbTarget) {
    try {
      const q = target ? `?db=${encodeURIComponent(target)}` : '';
      const [t, h] = await Promise.all([
        api<{ db_path: string; tables: string[] }>(`/api/db/tables${q}`),
        api<{ history: HistoryRow[] }>('/api/db/history'),
      ]);
      setTables(t.tables || []);
      setHistory(h.history || []);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  useEffect(() => {
    void loadTables('');
  }, []);

  async function runQuery(customSql?: string) {
    const queryText = (customSql ?? sql).trim();
    if (!queryText) return;
    try {
      const res = await postJson<{ columns: string[]; rows: unknown[][]; ms: number }>('/api/db/query', {
        db_path: dbTarget,
        sql: queryText,
      });
      setColumns(res.columns || []);
      setRows(res.rows || []);
      setExecMs(res.ms);
      const h = await api<{ history: HistoryRow[] }>('/api/db/history');
      setHistory(h.history || []);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function synthesizeSql(e: FormEvent) {
    e.preventDefault();
    if (!aiQuestion.trim()) return;
    setAiBusy(true);
    try {
      const dialect = dbTarget.startsWith('postgres')
        ? 'PostgreSQL'
        : dbTarget.startsWith('mysql')
          ? 'MySQL'
          : 'SQLite';
      const res = await postJson<{ sql: string; explanation: string }>('/api/db/ai-sql', {
        question: aiQuestion,
        dialect,
        tables,
      });
      setSql(res.sql);
      setAiExplain(res.explanation);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setAiBusy(false);
    }
  }

  function exportCsv() {
    if (!columns.length) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [columns.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    downloadTextBlob(csv, 'nexus_query_export.csv', 'text/csv');
  }

  function exportJson() {
    if (!columns.length) return;
    const objs = rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]])));
    downloadTextBlob(JSON.stringify(objs, null, 2), 'nexus_query_export.json', 'application/json');
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white">
          {lang === 'id' ? 'Pusat Multi-Database' : 'Multi-Database Center'}
        </h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          Query internal SQLite, local `.db` files, or external Postgres/MySQL/Oracle/MSSQL/Redis/MongoDB URIs with Gemini NL-to-SQL.
        </p>
      </div>

      {/* Connection Bar */}
      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex flex-wrap items-center gap-2">
        <Database className="w-4 h-4 text-emerald-400 shrink-0" />
        <input
          value={dbTarget}
          onChange={(e) => setDbTarget(e.target.value)}
          placeholder="Leave empty for NEXUS SQLite DB, or enter path / postgres:// / mysql:// / redis:// / mongodb://"
          className="flex-1 min-w-[240px] px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
        />
        <button
          type="button"
          onClick={() => loadTables(dbTarget)}
          className="px-3.5 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
        >
          Connect & Load Schema
        </button>
        {[
          { label: 'NEXUS DB', val: '' },
          { label: 'Postgres', val: 'postgresql://user:pass@127.0.0.1:5432/dbname' },
          { label: 'MySQL', val: 'mysql://user:pass@127.0.0.1:3306/dbname' },
          { label: 'Redis', val: 'redis://127.0.0.1:6379/0' },
        ].map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => setDbTarget(p.val)}
            className="px-2.5 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-[11px] font-mono text-zinc-300 hover:text-white cursor-pointer"
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Tables + History */}
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 space-y-4">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2 flex items-center gap-1.5">
              <Table2 className="w-3.5 h-3.5 text-emerald-400" /> Tables ({tables.length})
            </h2>
            <div className="space-y-1 max-h-56 overflow-y-auto">
              {tables.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    const q = `SELECT * FROM ${t} LIMIT 100;`;
                    setSql(q);
                    void runQuery(q);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-mono text-zinc-300 hover:bg-[#1e1e22] hover:text-white truncate cursor-pointer"
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-white/[0.06]">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">Recent History</h2>
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {history.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setSql(h.sql_text)}
                  className="w-full text-left p-2 rounded-lg bg-[#0b0b0d] hover:bg-[#1e1e22] text-[11px] font-mono text-zinc-400 truncate cursor-pointer"
                >
                  <span className="text-emerald-400">{h.ms}ms</span> · {h.sql_text}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* AI SQL + Editor + Results */}
        <div className="lg:col-span-3 space-y-4">
          <form onSubmit={synthesizeSql} className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 space-y-2">
            <div className="flex gap-2">
              <input
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                placeholder="Ask Gemini in plain English/Indonesian (e.g. 'Show top 10 expenses sorted by amount')..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={aiBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {aiBusy ? 'Generating...' : 'Synthesize SQL'}
              </button>
            </div>
            {aiExplain && <p className="text-xs text-zinc-400">{aiExplain}</p>}
          </form>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 space-y-3">
            <textarea
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              spellCheck={false}
              className="w-full h-28 p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => runQuery()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" /> Run Query
                </button>
                {execMs !== null && (
                  <span className="text-xs font-mono text-zinc-400 tabular-nums">
                    {rows.length} rows · {execMs} ms
                  </span>
                )}
              </div>
              {columns.length > 0 && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={exportCsv}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-zinc-200 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={exportJson}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-zinc-200 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> JSON
                  </button>
                </div>
              )}
            </div>

            {columns.length > 0 && (
              <div className="overflow-x-auto max-h-80 overflow-y-auto border border-white/[0.06] rounded-lg">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead className="bg-[#0b0b0d] text-zinc-400 border-b border-white/[0.08] sticky top-0">
                    <tr>
                      {columns.map((c) => (
                        <th key={c} className="px-3 py-2 font-semibold whitespace-nowrap">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {rows.map((r, ri) => (
                      <tr key={ri} className="hover:bg-[#1e1e22]/50">
                        {r.map((cell, ci) => (
                          <td key={ci} className="px-3 py-1.5 text-zinc-200 max-w-xs truncate">
                            {cell === null ? <span className="text-zinc-600">NULL</span> : String(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
