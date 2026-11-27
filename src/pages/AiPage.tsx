import { useState, type ChangeEvent, type FormEvent } from 'react';
import { ImagePlus, Play, Send, Sparkles, Terminal } from 'lucide-react';
import { api, postJson, streamSsePost } from '../lib/api';
import type { Lang } from '../types';

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  cmdProposal?: string;
}

interface AiPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

const PERSONAS: Record<string, string> = {
  devops:
    'You are a senior DevOps & Linux/Windows troubleshooting engineer. Analyze logs concisely. If a safe terminal command fixes the issue, wrap ONE exact command in <cmd>COMMAND</cmd> tags.',
  code: 'You are a principal software architect reviewing code, security issues, and performance bottlenecks. Provide clear fixes.',
  sql: 'You are a senior database performance engineer optimizing SQL queries, indexes, and schemas.',
};

export function AiPage({ lang, onToast }: AiPageProps) {
  const [engine, setEngine] = useState<'gemini' | 'local'>('gemini');
  const [persona, setPersona] = useState<'devops' | 'code' | 'sql'>('devops');
  const [prompt, setPrompt] = useState('');
  const [fileContext, setFileContext] = useState('');
  const [imagePayload, setImagePayload] = useState<{ mimeType: string; base64Data: string; name: string } | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [streaming, setStreaming] = useState(false);

  const [localEndpoint, setLocalEndpoint] = useState('http://127.0.0.1:11434');
  const [localProvider, setLocalProvider] = useState('ollama');
  const [localModels, setLocalModels] = useState<string[]>([]);
  const [localModel, setLocalModel] = useState('');
  const [cmdOutput, setCmdOutput] = useState('');

  async function detectLocalModels() {
    try {
      const d = await api<{ models: string[]; provider: string; error?: string }>(
        `/api/ai/local-models?endpoint=${encodeURIComponent(localEndpoint)}`,
      );
      setLocalModels(d.models || []);
      setLocalProvider(d.provider || 'ollama');
      if (d.models?.length) setLocalModel(d.models[0]);
      onToast(d.models?.length ? `Found ${d.models.length} local model(s)` : d.error || 'No local models detected');
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  function handleAttachFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    if (file.type.startsWith('image/')) {
      reader.onload = () => {
        const res = String(reader.result || '');
        const b64 = res.includes(',') ? res.split(',')[1] : res;
        setImagePayload({ mimeType: file.type, base64Data: b64, name: file.name });
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = () => {
        setFileContext(String(reader.result || '').slice(0, 16000));
        onToast(`Attached text context: ${file.name}`);
      };
      reader.readAsText(file);
    }
  }

  function extractCmd(text: string): string | undefined {
    const m = text.match(/<cmd>([\s\S]*?)<\/cmd>/i);
    return m ? m[1].trim() : undefined;
  }

  async function sendMessage(e: FormEvent) {
    e.preventDefault();
    const combinedPrompt = fileContext
      ? `${prompt.trim()}\n\n--- Attached Log / Context ---\n${fileContext}`
      : prompt.trim();
    if (!combinedPrompt && !imagePayload) return;

    const userMsg: ChatMsg = { role: 'user', text: prompt.trim() || `[Image: ${imagePayload?.name}]` };
    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, { role: 'assistant', text: '' }]);
    setPrompt('');
    setStreaming(true);

    try {
      if (engine === 'gemini') {
        let acc = '';
        await streamSsePost(
          '/api/ai/stream',
          {
            systemInstruction: PERSONAS[persona],
            history: messages.map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              text: m.text,
            })),
            prompt: combinedPrompt || 'Inspect the attached screenshot and diagnose any errors.',
            image: imagePayload ? { mimeType: imagePayload.mimeType, base64Data: imagePayload.base64Data } : undefined,
          },
          (chunk) => {
            acc += chunk;
            setMessages((cur) => {
              const copy = [...cur];
              copy[copy.length - 1] = {
                role: 'assistant',
                text: acc,
                cmdProposal: extractCmd(acc),
              };
              return copy;
            });
          },
        );
        setFileContext('');
        setImagePayload(null);
      } else {
        if (!localModel) throw new Error('Select a local model first');
        const res = await postJson<{ reply: string }>('/api/ai/local-chat', {
          endpoint: localEndpoint,
          provider: localProvider,
          model: localModel,
          messages: [
            { role: 'system', content: PERSONAS[persona] },
            ...messages.map((m) => ({ role: m.role, content: m.text })),
            { role: 'user', content: combinedPrompt },
          ],
        });
        setMessages((cur) => {
          const copy = [...cur];
          copy[copy.length - 1] = {
            role: 'assistant',
            text: res.reply,
            cmdProposal: extractCmd(res.reply),
          };
          return copy;
        });
      }
    } catch (err: unknown) {
      setMessages((cur) => {
        const copy = [...cur];
        copy[copy.length - 1] = { role: 'assistant', text: `Error: ${(err as Error).message}` };
        return copy;
      });
    } finally {
      setStreaming(false);
    }
  }

  async function executeApprovedCmd(cmdText: string) {
    try {
      const res = await postJson<{ stdout: string; stderr: string; code: number }>('/api/terminal/exec', {
        command: cmdText,
      });
      setCmdOutput([res.stdout, res.stderr].filter(Boolean).join('\n') || `(exit ${res.code})`);
      onToast(`Executed: ${cmdText}`);
    } catch (err: unknown) {
      onToast((err as Error).message, true);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Pusat Otomasi AI' : 'AI Automation Center'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Real-time Gemini SSE streaming for log triage, screenshot diagnostics, and approval-guarded command fixes.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex bg-[#161619] border border-white/[0.08] rounded-lg p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setEngine('gemini')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${engine === 'gemini' ? 'bg-[#1db954] text-[#06140a] font-bold' : 'text-zinc-400'}`}
            >
              Gemini Cloud
            </button>
            <button
              type="button"
              onClick={() => setEngine('local')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${engine === 'local' ? 'bg-[#1db954] text-[#06140a] font-bold' : 'text-zinc-400'}`}
            >
              Local Ollama
            </button>
          </div>

          <select
            value={persona}
            onChange={(e) => setPersona(e.target.value as typeof persona)}
            className="px-3 py-1.5 rounded-lg bg-[#161619] border border-white/[0.08] text-xs text-white"
          >
            <option value="devops">DevOps & Logs</option>
            <option value="code">Code Review</option>
            <option value="sql">SQL Architect</option>
          </select>
        </div>
      </div>

      {engine === 'local' && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex flex-wrap items-center gap-2">
          <input
            value={localEndpoint}
            onChange={(e) => setLocalEndpoint(e.target.value)}
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
          />
          <button type="button" onClick={detectLocalModels} className="px-3 py-1.5 rounded-lg bg-[#1e1e22] text-xs text-white cursor-pointer">
            Detect Models
          </button>
          <select
            value={localModel}
            onChange={(e) => setLocalModel(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white"
          >
            {localModels.length === 0 && <option value="">No models loaded</option>}
            {localModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex flex-col h-[540px]">
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`p-3.5 rounded-xl text-sm whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-[#1e1e22] text-white ml-8'
                  : 'bg-[#0b0b0d] border border-white/[0.06] text-zinc-200 mr-8'
              }`}
            >
              <div className="text-[11px] font-mono text-zinc-500 mb-1">
                {m.role === 'user' ? 'YOU' : engine === 'gemini' ? 'GEMINI ASSISTANT' : localModel || 'LOCAL MODEL'}
              </div>
              {m.text || (streaming && idx === messages.length - 1 ? 'Thinking...' : '')}
              {m.cmdProposal && (
                <div className="mt-3 p-2.5 rounded-lg bg-[#161619] border border-emerald-500/30 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-xs text-emerald-400">
                    <Terminal className="w-3.5 h-3.5 shrink-0" />
                    <span>{m.cmdProposal}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => executeApprovedCmd(m.cmdProposal!)}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
                  >
                    <Play className="w-3 h-3" /> Approve & Run
                  </button>
                </div>
              )}
            </div>
          ))}
          {messages.length === 0 && (
            <div className="py-16 text-center space-y-2">
              <Sparkles className="w-6 h-6 text-emerald-400 mx-auto" />
              <p className="text-sm text-zinc-300">Paste logs, upload an error screenshot, or describe a system issue.</p>
            </div>
          )}
        </div>

        {(imagePayload || fileContext) && (
          <div className="mt-2 px-3 py-1.5 rounded-lg bg-[#0b0b0d] text-xs font-mono text-emerald-400 flex items-center justify-between">
            <span>
              Attached: {imagePayload ? imagePayload.name : `${fileContext.length} chars of file context`}
            </span>
            <button
              type="button"
              onClick={() => {
                setImagePayload(null);
                setFileContext('');
              }}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        <form onSubmit={sendMessage} className="mt-3 flex gap-2">
          <label className="inline-flex items-center justify-center px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-zinc-300 hover:text-white cursor-pointer">
            <ImagePlus className="w-4 h-4" />
            <input type="file" onChange={handleAttachFile} className="hidden" />
          </label>
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask Gemini to diagnose logs, explain stack traces, or propose fixes..."
            className="flex-1 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={streaming}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-[#06140a] text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {streaming ? 'Streaming...' : 'Send'}
          </button>
        </form>
      </div>

      {cmdOutput && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 space-y-1.5">
          <div className="text-xs font-semibold text-white">Approved Command Output</div>
          <pre className="p-3 rounded-lg bg-[#0b0b0d] font-mono text-xs text-zinc-200 max-h-48 overflow-auto whitespace-pre-wrap">
            {cmdOutput}
          </pre>
        </div>
      )}
    </div>
  );
}
