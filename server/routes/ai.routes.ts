import type express from 'express';
import { auditLog } from '../db.ts';
import { resolveSafePath } from '../files.ts';
import {
  extractOcrWithGemini,
  streamGeminiAssistant,
  synthesizeSqlWithGemini,
} from '../gemini.ts';
import { validateExternalHttpUrl } from '../network.ts';
import { runPythonBridge } from '../pythonBridge.ts';

export function registerAiRoutes(app: express.Express): void {
  // Gemini AI Automation Center (SSE streaming) & Optional Local Models
  app.post('/api/ai/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    try {
      const { systemInstruction, history = [], prompt = '', image } = req.body || {};
      for await (const chunk of streamGeminiAssistant({
        systemInstruction:
          String(systemInstruction || '') ||
          'You are a senior DevOps & Troubleshooting engineer. When proposing a terminal command fix, wrap ONE safe command inside <cmd>COMMAND</cmd> tags.',
        history: Array.isArray(history) ? history : [],
        prompt: String(prompt),
        image: image?.base64Data ? image : undefined,
      })) {
        res.write(`data: ${JSON.stringify({ text: chunk })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err: unknown) {
      res.write(`data: ${JSON.stringify({ error: (err as Error).message })}\n\n`);
      res.end();
    }
  });

  app.get('/api/ai/local-models', async (req, res) => {
    const rawEndpoint = String(req.query.endpoint || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    try {
      const parsed = validateExternalHttpUrl(rawEndpoint, true);
      try {
        const r = await fetch(`${parsed.origin}/api/tags`, { signal: AbortSignal.timeout(2000) });
        const d = (await r.json()) as { models?: Array<{ name: string }> };
        res.json({ models: (d.models || []).map((m) => m.name), provider: 'ollama' });
        return;
      } catch {
        const r = await fetch(`${parsed.origin}/v1/models`, { signal: AbortSignal.timeout(2000) });
        const d = (await r.json()) as { data?: Array<{ id: string }> };
        res.json({ models: (d.data || []).map((m) => m.id), provider: 'openai' });
      }
    } catch (err: unknown) {
      res.json({ models: [], provider: 'ollama', error: (err as Error).message });
    }
  });

  app.post('/api/ai/local-chat', async (req, res) => {
    try {
      const { endpoint = 'http://127.0.0.1:11434', provider = 'ollama', model, messages } = req.body || {};
      const parsed = validateExternalHttpUrl(String(endpoint), true);
      const url = provider === 'ollama' ? `${parsed.origin}/api/chat` : `${parsed.origin}/v1/chat/completions`;
      const payload = provider === 'ollama' ? { model, messages, stream: false } : { model, messages };
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(90_000),
      });
      const d = (await r.json()) as any;
      const reply = provider === 'ollama' ? d.message?.content || '' : d.choices?.[0]?.message?.content || '';
      res.json({ reply });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // AI / ML Ops Lab (Python Bridge)
  app.post('/api/ml/dataset', async (req, res) => {
    try {
      const folder = resolveSafePath(String(req.body?.folder || ''));
      const data = await runPythonBridge('yolo_inspect', { folder });
      res.json(data);
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/ml/trainlog', async (req, res) => {
    try {
      const csvPath = resolveSafePath(String(req.body?.path || ''));
      const data = await runPythonBridge('train_csv', { path: csvPath });
      res.json(data);
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Gemini SQL & Vision OCR
  app.post('/api/db/ai-sql', async (req, res) => {
    try {
      const result = await synthesizeSqlWithGemini({
        question: String(req.body?.question || ''),
        dialect: String(req.body?.dialect || 'SQLite'),
        tables: Array.isArray(req.body?.tables) ? req.body.tables : [],
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/tools/ocr', async (req, res) => {
    try {
      const { mimeType = 'image/png', base64Data = '', hint } = req.body || {};
      if (!base64Data) {
        res.status(400).json({ error: 'Image data required' });
        return;
      }
      const result = await extractOcrWithGemini({
        mimeType: String(mimeType),
        base64Data: String(base64Data),
        hint: hint ? String(hint) : undefined,
      });
      auditLog('studio', 'gemini_ocr', result.summary.slice(0, 120));
      res.json(result);
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
}
