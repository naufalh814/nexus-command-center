import { useState, type FormEvent } from 'react';
import { BarChart3, FolderSearch } from 'lucide-react';
import { postJson } from '../lib/api';
import type { Lang } from '../types';

interface MlOpsPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function MlOpsPage({ lang, onToast }: MlOpsPageProps) {
  const [datasetDir, setDatasetDir] = useState('');
  const [datasetRes, setDatasetRes] = useState<any>(null);

  const [csvPath, setCsvPath] = useState('');
  const [csvRes, setCsvRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function inspectDataset(e: FormEvent) {
    e.preventDefault();
    if (!datasetDir.trim()) return;
    setBusy(true);
    try {
      const res = await postJson('/api/ml/dataset', { folder: datasetDir.trim() });
      setDatasetRes(res);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function parseTrainLog(e: FormEvent) {
    e.preventDefault();
    if (!csvPath.trim()) return;
    setBusy(true);
    try {
      const res = await postJson('/api/ml/trainlog', { path: csvPath.trim() });
      setCsvRes(res);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  const headers: string[] = csvRes?.headers || [];
  const rows: Record<string, string>[] = csvRes?.rows || [];
  const lossKey = headers.find((h) => h.toLowerCase().includes('loss')) || headers[1];
  const lossPoints = rows.map((r) => Number(r[lossKey]) || 0);
  const maxLoss = Math.max(0.01, ...lossPoints);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white">
          {lang === 'id' ? 'Lab AI / ML Ops' : 'AI / ML Ops Lab'}
        </h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          Powered by the Python bridge: inspect YOLO dataset splits & class distributions and chart training results.csv epochs.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <FolderSearch className="w-4 h-4 text-emerald-400" />
            YOLO Dataset Inspector
          </h2>
          <form onSubmit={inspectDataset} className="flex gap-2">
            <input
              value={datasetDir}
              onChange={(e) => setDatasetDir(e.target.value)}
              placeholder="/path/to/yolo/dataset"
              className="flex-1 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              Inspect
            </button>
          </form>

          {datasetRes && (
            <div className="space-y-3 text-xs font-mono">
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="p-2.5 rounded-lg bg-[#0b0b0d]">
                  <span className="text-zinc-500 block">Images</span>
                  <span className="text-base font-bold text-white">{datasetRes.image_count}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0b0b0d]">
                  <span className="text-zinc-500 block">Labels</span>
                  <span className="text-base font-bold text-white">{datasetRes.label_count}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0b0b0d]">
                  <span className="text-zinc-500 block">Boxes</span>
                  <span className="text-base font-bold text-emerald-400">{datasetRes.total_boxes}</span>
                </div>
              </div>
              <pre className="p-3 rounded-lg bg-[#0b0b0d] text-zinc-300 max-h-56 overflow-auto whitespace-pre-wrap">
                {JSON.stringify(datasetRes, null, 2)}
              </pre>
            </div>
          )}
        </div>

        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-400" />
            Training Log Analyzer (results.csv)
          </h2>
          <form onSubmit={parseTrainLog} className="flex gap-2">
            <input
              value={csvPath}
              onChange={(e) => setCsvPath(e.target.value)}
              placeholder="/path/to/runs/detect/train/results.csv"
              className="flex-1 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              Load CSV
            </button>
          </form>

          {rows.length > 0 && (
            <div className="space-y-3">
              {lossPoints.length > 1 && (
                <svg viewBox="0 0 360 90" className="w-full h-24 bg-[#0b0b0d] rounded-lg p-2">
                  <path
                    d={lossPoints
                      .map((v, i) => {
                        const x = (i / Math.max(1, lossPoints.length - 1)) * 340 + 10;
                        const y = 80 - (v / maxLoss) * 68;
                        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="none"
                    stroke="#1db954"
                    strokeWidth="2"
                  />
                </svg>
              )}

              <div className="overflow-x-auto max-h-56 overflow-y-auto border border-white/[0.06] rounded-lg">
                <table className="w-full text-left text-[11px] font-mono tabular-nums">
                  <thead className="bg-[#0b0b0d] text-zinc-400 sticky top-0">
                    <tr>
                      {headers.slice(0, 6).map((h) => (
                        <th key={h} className="px-2 py-1.5 whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {rows.slice(-30).map((r, i) => (
                      <tr key={i}>
                        {headers.slice(0, 6).map((h) => (
                          <td key={h} className="px-2 py-1 text-zinc-300">
                            {r[h]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
