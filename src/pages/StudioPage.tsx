import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { PDFDocument } from 'pdf-lib';
import QRCode from 'qrcode';
import {
  BookOpen,
  Camera,
  Code,
  FileScan,
  Film,
  Flame,
  GraduationCap,
  Headphones,
  Mic,
  Monitor,
  Presentation,
  QrCode,
  Trash2,
  Video,
  Volume2,
} from 'lucide-react';
import { api, copyToClipboard, downloadTextBlob, fmtBytes, getMemoryToken, postJson, resolveApiUrl } from '../lib/api';
import type { Lang } from '../types';

type StudioTab = 'presenter' | 'media' | 'sec' | 'data' | 'docs' | 'acad' | 'focus' | 'remote';

interface StudioPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function StudioPage({ lang, onToast }: StudioPageProps) {
  const [tab, setTab] = useState<StudioTab>('docs');

  // Presenter & Voice & Screen Recorder
  const [teleText, setTeleText] = useState('Welcome to NEXUS PC.\nScroll speed and font scale adjust live.\nStay focused and keep shipping.');
  const [telePlaying, setTelePlaying] = useState(false);
  const [teleSpeed, setTeleSpeed] = useState(2);
  const teleRef = useRef<HTMLDivElement>(null);
  const [dictation, setDictation] = useState('');
  const [dictActive, setDictActive] = useState(false);
  const recogRef = useRef<any>(null);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);

  // Media & Speedtest
  const [ytUrl, setYtUrl] = useState('');
  const [ytMode, setYtMode] = useState<'mp4' | 'mp3'>('mp4');
  const [ytOut, setYtOut] = useState('');
  const [ffPath, setFfPath] = useState('');
  const [ffMode, setFfMode] = useState<'compress' | 'mp3' | 'trim'>('compress');
  const [ffStart, setFfStart] = useState('');
  const [ffEnd, setFfEnd] = useState('');
  const [ffOut, setFfOut] = useState('');
  const [speedRes, setSpeedRes] = useState<{ downMbps: number; upMbps: number } | null>(null);

  // Burn notes & Password audit
  const [burnText, setBurnText] = useState('');
  const [burnCode, setBurnCode] = useState('');
  const [burnOpenCode, setBurnOpenCode] = useState('');
  const [burnResult, setBurnResult] = useState('');
  const [pwTest, setPwTest] = useState('');

  // Data: JSON-CSV & Markdown preview
  const [csvJsonIn, setCsvJsonIn] = useState('[{"name":"nexus","port":3000},{"name":"gemini","port":443}]');
  const [csvJsonOut, setCsvJsonOut] = useState('');
  const [mdIn, setMdIn] = useState('# Release Notes\n- WebSocket live telemetry\n- Gemini OCR & SQL');

  // Docs: Gemini OCR, Image->PDF, Merge PDF, QR
  const [ocrHint, setOcrHint] = useState('');
  const [ocrRes, setOcrRes] = useState<{ extracted_text: string; language: string; summary: string } | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [qrText, setQrText] = useState('https://nexus.local');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [colorHex, setColorHex] = useState('#1db954');

  // Academic
  const [grades, setGrades] = useState<Array<{ course: string; credits: number; score: number }>>([
    { course: 'Distributed Systems', credits: 3, score: 4.0 },
    { course: 'Machine Learning', credits: 4, score: 3.7 },
  ]);
  const [citeAuthor, setCiteAuthor] = useState('Vaswani, A.');
  const [citeYear, setCiteYear] = useState('2017');
  const [citeTitle, setCiteTitle] = useState('Attention Is All You Need');
  const [citeVenue, setCiteVenue] = useState('NeurIPS');

  // Focus soundscape + Expenses + Snippets
  const [noiseOn, setNoiseOn] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const [expenses, setExpenses] = useState<Array<{ id: number; title: string; category: string; amount: number }>>([]);
  const [expTotal, setExpTotal] = useState(0);
  const [expTitle, setExpTitle] = useState('');
  const [expCat, setExpCat] = useState('Hardware');
  const [expAmt, setExpAmt] = useState('');
  const [snippets, setSnippets] = useState<Array<{ id: number; title: string; category: string; code: string }>>([]);
  const [snipTitle, setSnipTitle] = useState('');
  const [snipCode, setSnipCode] = useState('');

  // Remote control
  const [remoteMsg, setRemoteMsg] = useState('');
  const [screenBlobUrl, setScreenBlobUrl] = useState('');

  useEffect(() => {
    if (!telePlaying) return;
    const id = setInterval(() => {
      if (teleRef.current) teleRef.current.scrollTop += teleSpeed;
    }, 45);
    return () => clearInterval(id);
  }, [telePlaying, teleSpeed]);

  useEffect(() => {
    QRCode.toDataURL(qrText || ' ', { width: 220, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [qrText]);

  useEffect(() => {
    if (tab === 'focus') {
      api<{ expenses: any[]; total: number }>('/api/expenses').then((d) => {
        setExpenses(d.expenses || []);
        setExpTotal(d.total || 0);
      });
      api<{ snippets: any[] }>('/api/snippets').then((d) => setSnippets(d.snippets || []));
    }
  }, [tab]);

  function toggleDictation() {
    if (dictActive && recogRef.current) {
      recogRef.current.stop();
      setDictActive(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      onToast('Web Speech API is not supported in this browser.', true);
      return;
    }
    const r = new SR();
    r.continuous = true;
    r.interimResults = false;
    r.lang = lang === 'id' ? 'id-ID' : 'en-US';
    r.onresult = (ev: any) => {
      const txt = Array.from(ev.results)
        .map((res: any) => res[0]?.transcript || '')
        .join(' ');
      setDictation(txt);
    };
    r.onend = () => setDictActive(false);
    r.start();
    recogRef.current = r;
    setDictActive(true);
  }

  async function toggleScreenRecord() {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const chunks: BlobPart[] = [];
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'video/webm' });
        downloadTextBlob(blob, `nexus_capture_${Date.now()}.webm`, 'video/webm');
        onToast('Screen recording saved (.webm)');
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function runSpeedTest() {
    try {
      const t0 = performance.now();
      const dl = await fetch(resolveApiUrl('/api/tools/speedtest/down?mb=4'), {
        headers: { Authorization: `Bearer ${getMemoryToken()}` },
      });
      const buf = await dl.arrayBuffer();
      const downSec = Math.max(0.01, (performance.now() - t0) / 1000);
      const downMbps = Number(((buf.byteLength * 8) / downSec / 1e6).toFixed(1));

      const upPayload = new Uint8Array(2 * 1024 * 1024);
      const t1 = performance.now();
      await fetch(resolveApiUrl('/api/tools/speedtest/up'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${getMemoryToken()}`,
          'Content-Type': 'application/octet-stream',
        },
        body: upPayload,
      });
      const upSec = Math.max(0.01, (performance.now() - t1) / 1000);
      const upMbps = Number(((upPayload.byteLength * 8) / upSec / 1e6).toFixed(1));
      setSpeedRes({ downMbps, upMbps });
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function handleOcrImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const res = await postJson<{ extracted_text: string; language: string; summary: string }>('/api/tools/ocr', {
        mimeType: file.type || 'image/png',
        base64Data,
        hint: ocrHint.trim() || undefined,
      });
      setOcrRes(res);
      onToast('Gemini OCR completed');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    } finally {
      setOcrBusy(false);
    }
  }

  async function handleImagesToPdf(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !files.length) return;
    try {
      const pdf = await PDFDocument.create();
      for (const f of Array.from(files)) {
        const bytes = await f.arrayBuffer();
        const img = f.type.includes('png') ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
        const page = pdf.addPage([img.width, img.height]);
        page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
      }
      const out = await pdf.save();
      downloadTextBlob(new Blob([new Uint8Array(out)], { type: 'application/pdf' }), 'nexus_images.pdf', 'application/pdf');
      onToast('Converted images to PDF');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  async function handleMergePdfs(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length < 2) {
      onToast('Select at least 2 PDF files to merge', true);
      return;
    }
    try {
      const merged = await PDFDocument.create();
      for (const f of Array.from(files)) {
        const doc = await PDFDocument.load(await f.arrayBuffer());
        const pages = await merged.copyPages(doc, doc.getPageIndices());
        pages.forEach((p) => merged.addPage(p));
      }
      const out = await merged.save();
      downloadTextBlob(new Blob([new Uint8Array(out)], { type: 'application/pdf' }), 'nexus_merged.pdf', 'application/pdf');
      onToast(`Merged ${files.length} PDFs`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  function toggleAmbientNoise() {
    if (noiseOn && audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
      setNoiseOn(false);
      return;
    }
    const ctx = new AudioContext();
    const bufSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const ch = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      ch[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = ch[i];
      ch[i] *= 0.35;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(ctx.destination);
    src.start();
    audioCtxRef.current = ctx;
    setNoiseOn(true);
  }

  async function captureRemoteScreen() {
    try {
      const res = await fetch(resolveApiUrl('/api/tools/screenshot'), {
        headers: { Authorization: `Bearer ${getMemoryToken()}` },
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Capture unavailable');
      }
      const blob = await res.blob();
      setScreenBlobUrl(URL.createObjectURL(blob));
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  const totalCredits = grades.reduce((s, g) => s + g.credits, 0);
  const gpa = totalCredits > 0 ? (grades.reduce((s, g) => s + g.credits * g.score, 0) / totalCredits).toFixed(2) : '0.00';

  const pwScore =
    (pwTest.length >= 12 ? 25 : pwTest.length >= 8 ? 15 : 5) +
    (/[A-Z]/.test(pwTest) ? 20 : 0) +
    (/[0-9]/.test(pwTest) ? 20 : 0) +
    (/[^A-Za-z0-9]/.test(pwTest) ? 35 : 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white">
          {lang === 'id' ? 'Studio & Utilitas' : 'Studio & Utilities'}
        </h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          All-in-one suite: Gemini Vision OCR, PDF builder/merger, QR, screen recorder, yt-dlp/ffmpeg, burn notes, focus soundscape, and remote control.
        </p>
      </div>

      {/* 8-tab Studio Switcher */}
      <div className="flex flex-wrap gap-1.5 bg-[#161619] border border-white/[0.08] rounded-xl p-1.5">
        {[
          { id: 'docs', label: 'Docs & Gemini OCR', icon: FileScan },
          { id: 'presenter', label: 'Presenter & Record', icon: Presentation },
          { id: 'media', label: 'Media & Speed', icon: Film },
          { id: 'sec', label: 'Burn Notes & Pass', icon: Flame },
          { id: 'data', label: 'JSON/CSV & MD', icon: Code },
          { id: 'acad', label: 'Academic', icon: GraduationCap },
          { id: 'focus', label: 'Focus & Ledger', icon: Headphones },
          { id: 'remote', label: 'Remote PC', icon: Monitor },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as StudioTab)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                tab === t.id ? 'bg-[#1db954] text-[#06140a] font-bold' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Gemini Vision OCR */}
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <FileScan className="w-4 h-4 text-emerald-400" />
              Gemini Vision OCR & Document Extractor
            </h2>
            <input
              value={ocrHint}
              onChange={(e) => setOcrHint(e.target.value)}
              placeholder="Optional extraction hint (e.g. 'extract invoice totals')..."
              className="w-full px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer">
              <Camera className="w-3.5 h-3.5" />
              {ocrBusy ? 'Extracting with Gemini...' : 'Upload Image / Scan'}
              <input type="file" accept="image/*" onChange={handleOcrImage} className="hidden" />
            </label>
            {ocrRes && (
              <div className="space-y-2 pt-2">
                <div className="text-xs font-mono text-emerald-400">
                  {ocrRes.language} · {ocrRes.summary}
                </div>
                <textarea
                  readOnly
                  value={ocrRes.extracted_text}
                  className="w-full h-36 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
                />
              </div>
            )}
          </div>

          {/* PDF Builder + QR + Color */}
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-white">PDF Studio (Client-Side pdf-lib)</h2>
              <div className="flex flex-wrap gap-2">
                <label className="px-3 py-2 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs text-white cursor-pointer">
                  Images → PDF
                  <input type="file" accept="image/png,image/jpeg" multiple onChange={handleImagesToPdf} className="hidden" />
                </label>
                <label className="px-3 py-2 rounded-lg bg-[#1e1e22] hover:bg-[#27272d] text-xs text-white cursor-pointer">
                  Merge Multiple PDFs
                  <input type="file" accept="application/pdf" multiple onChange={handleMergePdfs} className="hidden" />
                </label>
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-emerald-400" /> Offline QR Generator
                </div>
                <input
                  value={qrText}
                  onChange={(e) => setQrText(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
                />
                <div className="flex items-center gap-2 pt-1">
                  <input type="color" value={colorHex} onChange={(e) => setColorHex(e.target.value)} className="w-8 h-8 rounded bg-transparent cursor-pointer" />
                  <span className="text-xs font-mono text-zinc-300">{colorHex}</span>
                </div>
              </div>
              {qrDataUrl && (
                <div className="flex justify-center">
                  <img src={qrDataUrl} alt="QR Code" className="w-32 h-32 rounded-lg bg-white p-1.5" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'presenter' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Teleprompter</h2>
              <div className="flex items-center gap-2 text-xs">
                <input type="range" min={1} max={6} value={teleSpeed} onChange={(e) => setTeleSpeed(Number(e.target.value))} />
                <button
                  type="button"
                  onClick={() => setTelePlaying((p) => !p)}
                  className="px-3 py-1 rounded bg-[#1db954] text-[#06140a] font-bold cursor-pointer"
                >
                  {telePlaying ? 'Pause' : 'Scroll'}
                </button>
              </div>
            </div>
            <div ref={teleRef} className="h-44 overflow-y-auto p-4 rounded-lg bg-[#0b0b0d] text-lg font-semibold text-white leading-relaxed whitespace-pre-wrap">
              {teleText}
            </div>
            <textarea
              value={teleText}
              onChange={(e) => setTeleText(e.target.value)}
              className="w-full h-24 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-zinc-300"
            />
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">Voice Dictation & Screen Recorder</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={toggleDictation}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  dictActive ? 'bg-red-500 text-white' : 'bg-[#1db954] text-[#06140a]'
                }`}
              >
                <Mic className="w-3.5 h-3.5" /> {dictActive ? 'Stop Dictation' : 'Start Voice Dictation'}
              </button>
              <button
                type="button"
                onClick={toggleScreenRecord}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  recording ? 'bg-red-500 text-white' : 'bg-[#1e1e22] text-white'
                }`}
              >
                <Video className="w-3.5 h-3.5" /> {recording ? 'Stop & Save .webm' : 'Record Screen'}
              </button>
            </div>
            <textarea
              value={dictation}
              onChange={(e) => setDictation(e.target.value)}
              placeholder="Live speech-to-text transcript appears here..."
              className="w-full h-44 p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-zinc-200"
            />
          </div>
        </div>
      )}

      {tab === 'media' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Media Downloader (yt-dlp Bridge)</h2>
            <div className="flex gap-2">
              <input
                value={ytUrl}
                onChange={(e) => setYtUrl(e.target.value)}
                placeholder="https://youtube.com/watch?v=..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <select
                value={ytMode}
                onChange={(e) => setYtMode(e.target.value as 'mp4' | 'mp3')}
                className="px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
              >
                <option value="mp4">MP4</option>
                <option value="mp3">MP3</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const r = await postJson<any>('/api/tools/ytdlp', { url: ytUrl, mode: ytMode });
                    setYtOut(JSON.stringify(r, null, 2));
                    onToast('Downloaded to Downloads & Transfer Inbox');
                  } catch (err: unknown) {
                    onToast((err as Error).message, true);
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
              >
                Fetch
              </button>
            </div>
            {ytOut && <pre className="p-2.5 rounded bg-[#0b0b0d] font-mono text-[11px] text-zinc-300 max-h-28 overflow-auto">{ytOut}</pre>}

            <h2 className="text-sm font-semibold text-white pt-2 border-t border-white/[0.06]">FFmpeg Transcoder</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={ffPath}
                onChange={(e) => setFfPath(e.target.value)}
                placeholder="Host file path..."
                className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <select
                value={ffMode}
                onChange={(e) => setFfMode(e.target.value as any)}
                className="px-2.5 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
              >
                <option value="compress">Compress H.264</option>
                <option value="mp3">Extract MP3</option>
                <option value="trim">Trim Segment</option>
              </select>
            </div>
            {ffMode === 'trim' && (
              <div className="flex gap-2">
                <input value={ffStart} onChange={(e) => setFfStart(e.target.value)} placeholder="Start 00:00:05" className="w-full px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white" />
                <input value={ffEnd} onChange={(e) => setFfEnd(e.target.value)} placeholder="End 00:00:30" className="w-full px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white" />
              </div>
            )}
            <button
              type="button"
              onClick={async () => {
                try {
                  const r = await postJson<any>('/api/tools/ffmpeg', { path: ffPath, mode: ffMode, start: ffStart, end: ffEnd });
                  setFfOut(JSON.stringify(r, null, 2));
                } catch (err: unknown) {
                  onToast((err as Error).message, true);
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-[#1e1e22] text-xs font-semibold text-white cursor-pointer"
            >
              Run FFmpeg
            </button>
            {ffOut && <pre className="p-2.5 rounded bg-[#0b0b0d] font-mono text-[11px] text-zinc-300 max-h-24 overflow-auto">{ffOut}</pre>}
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">LAN Throughput Speedtest</h2>
            <p className="text-xs text-zinc-400">Measures raw HTTP bandwidth between your browser/phone and the NEXUS PC host.</p>
            <button
              type="button"
              onClick={runSpeedTest}
              className="px-4 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              Run LAN Speedtest
            </button>
            {speedRes && (
              <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
                <div className="p-4 rounded-lg bg-[#0b0b0d]">
                  <span className="text-xs text-zinc-500 block">Download</span>
                  <span className="text-2xl font-bold text-emerald-400">{speedRes.downMbps} Mbps</span>
                </div>
                <div className="p-4 rounded-lg bg-[#0b0b0d]">
                  <span className="text-xs text-zinc-500 block">Upload</span>
                  <span className="text-2xl font-bold text-white">{speedRes.upMbps} Mbps</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'sec' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Self-Destructing Burn-After-Read Notes</h2>
            <textarea
              value={burnText}
              onChange={(e) => setBurnText(e.target.value)}
              placeholder="Write sensitive token or note (destroyed upon first read)..."
              className="w-full h-24 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
            <button
              type="button"
              onClick={async () => {
                const r = await postJson<{ code: string }>('/api/tools/burn/create', { content: burnText });
                setBurnCode(r.code);
                setBurnText('');
              }}
              className="px-3.5 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              Create Burn Code
            </button>
            {burnCode && (
              <div className="p-2.5 rounded bg-[#0b0b0d] font-mono text-xs text-emerald-400">
                Share Code: <strong>{burnCode}</strong>
              </div>
            )}

            <div className="flex gap-2 pt-3 border-t border-white/[0.06]">
              <input
                value={burnOpenCode}
                onChange={(e) => setBurnOpenCode(e.target.value)}
                placeholder="Enter burn code..."
                className="flex-1 px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const r = await postJson<{ content: string }>('/api/tools/burn/open', { code: burnOpenCode });
                    setBurnResult(r.content);
                  } catch (err: unknown) {
                    setBurnResult((err as Error).message);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-300 text-xs font-semibold cursor-pointer"
              >
                Open & Burn
              </button>
            </div>
            {burnResult && <pre className="p-2.5 rounded bg-[#0b0b0d] font-mono text-xs text-zinc-200 whitespace-pre-wrap">{burnResult}</pre>}
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Password Strength Auditor</h2>
            <input
              type="text"
              value={pwTest}
              onChange={(e) => setPwTest(e.target.value)}
              placeholder="Test candidate password strength..."
              className="w-full px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-white"
            />
            <div className="w-full h-2 rounded-full bg-[#0b0b0d] overflow-hidden">
              <div
                className={`h-full ${pwScore >= 80 ? 'bg-emerald-500' : pwScore >= 50 ? 'bg-amber-400' : 'bg-red-500'}`}
                style={{ width: `${pwTest ? Math.min(100, pwScore) : 0}%` }}
              />
            </div>
            <div className="text-xs font-mono text-zinc-400">Score: {pwTest ? pwScore : 0}/100</div>
          </div>
        </div>
      )}

      {tab === 'data' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">JSON ↔ CSV Converter</h2>
            <textarea
              value={csvJsonIn}
              onChange={(e) => setCsvJsonIn(e.target.value)}
              className="w-full h-28 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
            />
            <button
              type="button"
              onClick={() => {
                try {
                  const arr = JSON.parse(csvJsonIn);
                  if (!Array.isArray(arr) || !arr.length) throw new Error('Provide non-empty JSON array');
                  const cols = Object.keys(arr[0]);
                  const lines = [cols.join(','), ...arr.map((o: any) => cols.map((c) => JSON.stringify(o[c] ?? '')).join(','))];
                  setCsvJsonOut(lines.join('\n'));
                } catch (err: unknown) {
                  setCsvJsonOut((err as Error).message);
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              Convert to CSV
            </button>
            <pre className="p-2.5 rounded bg-[#0b0b0d] font-mono text-xs text-zinc-300 h-28 overflow-auto whitespace-pre-wrap">{csvJsonOut}</pre>
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Markdown Notes Publisher</h2>
            <textarea
              value={mdIn}
              onChange={(e) => setMdIn(e.target.value)}
              className="w-full h-36 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
            />
            <button
              type="button"
              onClick={() => downloadTextBlob(mdIn, 'nexus_note.md', 'text/markdown')}
              className="px-3.5 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-white cursor-pointer"
            >
              Export .md
            </button>
          </div>
        </div>
      )}

      {tab === 'acad' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">GPA & Grade Planner</h2>
              <span className="text-sm font-mono font-bold text-emerald-400">GPA {gpa}</span>
            </div>
            <div className="space-y-2">
              {grades.map((g, i) => (
                <div key={i} className="grid grid-cols-5 gap-2 text-xs">
                  <input
                    value={g.course}
                    onChange={(e) => setGrades((prev) => prev.map((x, idx) => (idx === i ? { ...x, course: e.target.value } : x)))}
                    className="col-span-3 px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-white"
                  />
                  <input
                    type="number"
                    value={g.credits}
                    onChange={(e) => setGrades((prev) => prev.map((x, idx) => (idx === i ? { ...x, credits: Number(e.target.value) } : x)))}
                    className="px-2 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] font-mono text-white"
                  />
                  <input
                    type="number"
                    step="0.1"
                    value={g.score}
                    onChange={(e) => setGrades((prev) => prev.map((x, idx) => (idx === i ? { ...x, score: Number(e.target.value) } : x)))}
                    className="px-2 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] font-mono text-emerald-400"
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setGrades((prev) => [...prev, { course: 'New Course', credits: 3, score: 3.5 }])}
              className="px-3 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-white cursor-pointer"
            >
              + Add Course
            </button>
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-400" /> APA & IEEE Citation Formatter
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <input value={citeAuthor} onChange={(e) => setCiteAuthor(e.target.value)} placeholder="Author" className="px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
              <input value={citeYear} onChange={(e) => setCiteYear(e.target.value)} placeholder="Year" className="px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white" />
              <input value={citeTitle} onChange={(e) => setCiteTitle(e.target.value)} placeholder="Title" className="col-span-2 px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
              <input value={citeVenue} onChange={(e) => setCiteVenue(e.target.value)} placeholder="Journal / Conference" className="col-span-2 px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
            </div>
            <div className="p-3 rounded-lg bg-[#0b0b0d] text-xs text-zinc-300 space-y-1.5 font-mono">
              <div>APA: {citeAuthor} ({citeYear}). {citeTitle}. {citeVenue}.</div>
              <div>IEEE: {citeAuthor}, "{citeTitle}," {citeVenue}, {citeYear}.</div>
            </div>
          </div>
        </div>
      )}

      {tab === 'focus' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-emerald-400" /> Brown Focus Soundscape
            </h2>
            <p className="text-xs text-zinc-400">Synthesizes smooth WebAudio brown noise locally for deep concentration.</p>
            <button
              type="button"
              onClick={toggleAmbientNoise}
              className={`w-full py-2.5 rounded-lg text-xs font-bold cursor-pointer ${
                noiseOn ? 'bg-red-500/20 text-red-300 border border-red-500/40' : 'bg-[#1db954] text-[#06140a]'
              }`}
            >
              {noiseOn ? 'Stop Soundscape' : 'Play Brown Noise'}
            </button>
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Expense Ledger</h2>
              <span className="text-xs font-mono font-bold text-emerald-400">${expTotal.toFixed(2)}</span>
            </div>
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                if (!expTitle.trim()) return;
                await postJson('/api/expenses', { title: expTitle.trim(), category: expCat, amount: Number(expAmt) || 0 });
                setExpTitle('');
                setExpAmt('');
                const d = await api<{ expenses: any[]; total: number }>('/api/expenses');
                setExpenses(d.expenses || []);
                setExpTotal(d.total || 0);
              }}
              className="grid grid-cols-3 gap-1.5"
            >
              <input value={expTitle} onChange={(e) => setExpTitle(e.target.value)} placeholder="Item" className="col-span-2 px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
              <input type="number" step="0.01" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} placeholder="$" className="px-2 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white" />
              <input value={expCat} onChange={(e) => setExpCat(e.target.value)} placeholder="Category" className="col-span-2 px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
              <button type="submit" className="px-2.5 py-1.5 rounded bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer">
                Add
              </button>
            </form>
            <div className="space-y-1 max-h-40 overflow-y-auto text-xs">
              {expenses.map((ex) => (
                <div key={ex.id} className="flex items-center justify-between py-1 border-b border-white/[0.05]">
                  <span className="text-zinc-200 truncate">{ex.title}</span>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-emerald-400">${Number(ex.amount).toFixed(2)}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await postJson('/api/expenses/delete', { id: ex.id });
                        const d = await api<{ expenses: any[]; total: number }>('/api/expenses');
                        setExpenses(d.expenses || []);
                        setExpTotal(d.total || 0);
                      }}
                      className="text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Code Snippet Vault</h2>
            <input value={snipTitle} onChange={(e) => setSnipTitle(e.target.value)} placeholder="Snippet title..." className="w-full px-2.5 py-1.5 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
            <textarea value={snipCode} onChange={(e) => setSnipCode(e.target.value)} placeholder="Paste snippet..." className="w-full h-16 p-2 rounded bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-white" />
            <button
              type="button"
              onClick={async () => {
                if (!snipTitle.trim()) return;
                await postJson('/api/snippets/save', { title: snipTitle.trim(), category: 'General', code: snipCode });
                setSnipTitle('');
                setSnipCode('');
                const d = await api<{ snippets: any[] }>('/api/snippets');
                setSnippets(d.snippets || []);
              }}
              className="px-3 py-1.5 rounded bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              Save Snippet
            </button>
            <div className="space-y-1 max-h-32 overflow-y-auto text-xs">
              {snippets.map((s) => (
                <div key={s.id} className="p-2 rounded bg-[#0b0b0d] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await copyToClipboard(s.code);
                      onToast(`Copied ${s.title}`);
                    }}
                    className="text-zinc-200 truncate text-left flex-1 cursor-pointer"
                  >
                    {s.title}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await postJson('/api/snippets/delete', { id: s.id });
                      const d = await api<{ snippets: any[] }>('/api/snippets');
                      setSnippets(d.snippets || []);
                    }}
                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'remote' && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Remote Media & Desktop Control</h2>
            <button
              type="button"
              onClick={captureRemoteScreen}
              className="px-3.5 py-1.5 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              Capture Host Screen
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { act: 'prev', label: 'Prev Slide' },
              { act: 'next', label: 'Next Slide' },
              { act: 'f5', label: 'F5 Present' },
              { act: 'esc', label: 'Esc' },
              { act: 'play_pause', label: 'Play/Pause' },
              { act: 'vol_down', label: 'Vol -' },
              { act: 'vol_up', label: 'Vol +' },
              { act: 'mute', label: 'Mute' },
            ].map((b) => (
              <button
                key={b.act}
                type="button"
                onClick={async () => {
                  try {
                    await postJson('/api/tools/remote_key', { action: b.act });
                    setRemoteMsg(`Dispatched ${b.label}`);
                  } catch (err: unknown) {
                    setRemoteMsg((err as Error).message);
                  }
                }}
                className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] hover:border-emerald-500/40 text-xs text-zinc-200 cursor-pointer"
              >
                {b.label}
              </button>
            ))}
          </div>
          {remoteMsg && <p className="text-xs font-mono text-zinc-400">{remoteMsg}</p>}
          {screenBlobUrl && <img src={screenBlobUrl} alt="Remote Host Capture" className="max-h-80 rounded-lg border border-white/[0.08]" />}
        </div>
      )}
    </div>
  );
}
