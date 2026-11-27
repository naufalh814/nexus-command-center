import { useState } from 'react';
import { Code2, Copy, KeyRound, RefreshCw, Shield } from 'lucide-react';
import { copyToClipboard, postJson } from '../lib/api';
import type { Lang } from '../types';

interface DevWorkbenchPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

async function shaHex(algo: 'SHA-1' | 'SHA-256' | 'SHA-512', text: string): Promise<string> {
  const buf = await crypto.subtle.digest(algo, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function DevWorkbenchPage({ lang, onToast }: DevWorkbenchPageProps) {
  const [jsonIn, setJsonIn] = useState('{"nexus":"pc","version":6,"features":["ws","gemini","python"]}');
  const [jsonOut, setJsonOut] = useState('');

  const [codecIn, setCodecIn] = useState('hello nexus pc');
  const [codecOut, setCodecOut] = useState('');

  const [hashText, setHashText] = useState('nexus-pc-integrity');
  const [hashResults, setHashResults] = useState<Record<string, string>>({});
  const [filePathHash, setFilePathHash] = useState('');

  const [jwtIn, setJwtIn] = useState('');
  const [jwtOut, setJwtOut] = useState('');

  const [regexPattern, setRegexPattern] = useState('(\\w+)@([\\w.]+)');
  const [regexFlags, setRegexFlags] = useState('g');
  const [regexText, setRegexText] = useState('contact admin@nexus.local or ops@example.com');

  const [secretLen, setSecretLen] = useState(24);
  const [generatedOut, setGeneratedOut] = useState('');

  const [epochIn, setEpochIn] = useState(String(Math.floor(Date.now() / 1000)));

  function formatJson(minify = false) {
    try {
      const obj = JSON.parse(jsonIn);
      setJsonOut(JSON.stringify(obj, null, minify ? 0 : 2));
    } catch (err: unknown) {
      setJsonOut(`JSON Error: ${(err as Error).message}`);
    }
  }

  async function computeTextHashes() {
    const [s1, s256, s512] = await Promise.all([
      shaHex('SHA-1', hashText),
      shaHex('SHA-256', hashText),
      shaHex('SHA-512', hashText),
    ]);
    setHashResults({ SHA1: s1, SHA256: s256, SHA512: s512 });
  }

  async function computeFileHash() {
    try {
      const d = await postJson<Record<string, unknown>>('/api/tools/hashfile', { path: filePathHash });
      setHashResults({
        MD5: String(d.md5 || ''),
        SHA1: String(d.sha1 || ''),
        SHA256: String(d.sha256 || ''),
        SHA512: String(d.sha512 || ''),
      });
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  function decodeJwt(raw: string) {
    setJwtIn(raw);
    const parts = raw.trim().split('.');
    if (parts.length < 2) {
      setJwtOut('Paste a valid 3-part JWT token.');
      return;
    }
    try {
      const dec = (s: string) => JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
      setJwtOut(JSON.stringify({ header: dec(parts[0]), payload: dec(parts[1]) }, null, 2));
    } catch {
      setJwtOut('Unable to decode Base64Url segments.');
    }
  }

  function genSecret(type: 'password' | 'hex' | 'uuid') {
    if (type === 'uuid') {
      setGeneratedOut(crypto.randomUUID());
      return;
    }
    const bytes = new Uint8Array(Math.max(8, Math.min(64, secretLen)));
    crypto.getRandomValues(bytes);
    if (type === 'hex') {
      setGeneratedOut(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''));
      return;
    }
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*_-';
    setGeneratedOut(Array.from(bytes, (b) => chars[b % chars.length]).join(''));
  }

  let regexMatches: string[] = [];
  let regexError = '';
  try {
    const re = new RegExp(regexPattern, regexFlags);
    regexMatches = Array.from(regexText.matchAll(re)).map((m) => m[0]);
  } catch (err: unknown) {
    regexError = (err as Error).message;
  }

  const parsedEpochNum = Number(epochIn);
  const epochDate =
    Number.isFinite(parsedEpochNum) && epochIn.trim()
      ? new Date(parsedEpochNum > 1e12 ? parsedEpochNum : parsedEpochNum * 1000)
      : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white">
          {lang === 'id' ? 'Meja Kerja Dev' : 'Dev Workbench'}
        </h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          JSON formatter, Base64/URL codec, text & file cryptographic hasher, JWT decoder, Regex lab, secret generator, and Epoch converter.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* JSON Studio */}
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Code2 className="w-4 h-4 text-emerald-400" /> JSON Formatter & Minifier
            </h2>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => formatJson(false)} className="px-2.5 py-1 rounded bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer">
                Prettify
              </button>
              <button type="button" onClick={() => formatJson(true)} className="px-2.5 py-1 rounded bg-[#1e1e22] text-zinc-200 text-xs cursor-pointer">
                Minify
              </button>
            </div>
          </div>
          <textarea
            value={jsonIn}
            onChange={(e) => setJsonIn(e.target.value)}
            className="w-full h-24 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
          />
          <pre className="p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.06] font-mono text-xs text-emerald-300 h-28 overflow-auto whitespace-pre-wrap">
            {jsonOut || 'Formatted JSON output...'}
          </pre>
        </div>

        {/* Base64 & URL Codec */}
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Base64 & URL Codec</h2>
          <textarea
            value={codecIn}
            onChange={(e) => setCodecIn(e.target.value)}
            className="w-full h-24 p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCodecOut(btoa(unescape(encodeURIComponent(codecIn))))}
              className="px-2.5 py-1 rounded bg-[#1e1e22] text-xs text-white cursor-pointer"
            >
              B64 Encode
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  setCodecOut(decodeURIComponent(escape(atob(codecIn.trim()))));
                } catch {
                  setCodecOut('Invalid Base64');
                }
              }}
              className="px-2.5 py-1 rounded bg-[#1e1e22] text-xs text-white cursor-pointer"
            >
              B64 Decode
            </button>
            <button
              type="button"
              onClick={() => setCodecOut(encodeURIComponent(codecIn))}
              className="px-2.5 py-1 rounded bg-[#1e1e22] text-xs text-white cursor-pointer"
            >
              URL Encode
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  setCodecOut(decodeURIComponent(codecIn));
                } catch {
                  setCodecOut('Invalid URI');
                }
              }}
              className="px-2.5 py-1 rounded bg-[#1e1e22] text-xs text-white cursor-pointer"
            >
              URL Decode
            </button>
          </div>
          <pre className="p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.06] font-mono text-xs text-zinc-300 h-20 overflow-auto whitespace-pre-wrap">
            {codecOut}
          </pre>
        </div>

        {/* Text & File Hasher */}
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" /> Text & File Hasher
          </h2>
          <div className="flex gap-2">
            <input
              value={hashText}
              onChange={(e) => setHashText(e.target.value)}
              className="flex-1 px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <button type="button" onClick={computeTextHashes} className="px-3 py-1.5 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer">
              Hash Text
            </button>
          </div>
          <div className="flex gap-2">
            <input
              value={filePathHash}
              onChange={(e) => setFilePathHash(e.target.value)}
              placeholder="Absolute local file path on host..."
              className="flex-1 px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <button type="button" onClick={computeFileHash} className="px-3 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-white cursor-pointer">
              Hash File
            </button>
          </div>
          <div className="space-y-1 font-mono text-[11px] text-zinc-300 bg-[#0b0b0d] p-2.5 rounded-lg">
            {Object.entries(hashResults).map(([k, v]) => (
              <div key={k} className="truncate">
                <span className="text-emerald-400">{k}:</span> {v}
              </div>
            ))}
            {Object.keys(hashResults).length === 0 && <span className="text-zinc-500">Click Hash Text or Hash File.</span>}
          </div>
        </div>

        {/* JWT + Secret Generator */}
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-emerald-400" /> JWT Decoder & Secret Generator
          </h2>
          <input
            value={jwtIn}
            onChange={(e) => decodeJwt(e.target.value)}
            placeholder="Paste eyJ... JWT token to decode header & payload"
            className="w-full px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
          />
          {jwtOut && (
            <pre className="p-2.5 rounded-lg bg-[#0b0b0d] font-mono text-[11px] text-zinc-300 max-h-28 overflow-auto whitespace-pre-wrap">
              {jwtOut}
            </pre>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
            <input
              type="number"
              min={8}
              max={64}
              value={secretLen}
              onChange={(e) => setSecretLen(Number(e.target.value))}
              className="w-16 px-2 py-1 rounded bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
            />
            <button type="button" onClick={() => genSecret('password')} className="px-2.5 py-1 rounded bg-[#1e1e22] text-xs text-white cursor-pointer">
              Password
            </button>
            <button type="button" onClick={() => genSecret('hex')} className="px-2.5 py-1 rounded bg-[#1e1e22] text-xs text-white cursor-pointer">
              Hex Key
            </button>
            <button type="button" onClick={() => genSecret('uuid')} className="px-2.5 py-1 rounded bg-[#1e1e22] text-xs text-white cursor-pointer">
              UUID v4
            </button>
          </div>
          {generatedOut && (
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0b0b0d] font-mono text-xs text-emerald-400">
              <span className="truncate">{generatedOut}</span>
              <button
                type="button"
                onClick={async () => {
                  await copyToClipboard(generatedOut);
                  onToast('Copied generated secret');
                }}
                className="text-zinc-400 hover:text-white cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Regex + Epoch */}
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3 lg:col-span-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-white">Regex Lab</h2>
              <div className="flex gap-2">
                <input
                  value={regexPattern}
                  onChange={(e) => setRegexPattern(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
                />
                <input
                  value={regexFlags}
                  onChange={(e) => setRegexFlags(e.target.value)}
                  className="w-16 px-2 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
                />
              </div>
              <input
                value={regexText}
                onChange={(e) => setRegexText(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-zinc-200"
              />
              <div className="text-xs font-mono text-emerald-400">
                {regexError ? <span className="text-red-400">{regexError}</span> : `Matches (${regexMatches.length}): ${regexMatches.join(', ') || 'none'}`}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Unix Epoch Converter</h2>
                <button
                  type="button"
                  onClick={() => setEpochIn(String(Math.floor(Date.now() / 1000)))}
                  className="inline-flex items-center gap-1 text-xs text-emerald-400 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Now
                </button>
              </div>
              <input
                value={epochIn}
                onChange={(e) => setEpochIn(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
              />
              <div className="p-2.5 rounded-lg bg-[#0b0b0d] font-mono text-xs text-zinc-300 tabular-nums space-y-1">
                <div>UTC: {epochDate ? epochDate.toISOString() : 'Invalid'}</div>
                <div>Local: {epochDate ? epochDate.toLocaleString() : 'Invalid'}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
