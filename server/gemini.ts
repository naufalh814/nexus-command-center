import { GoogleGenAI, Type } from '@google/genai';

function createGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface ChatTurnInput {
  role: 'user' | 'model';
  text: string;
}

export interface ImageAttachment {
  mimeType: string;
  base64Data: string;
}

export async function* streamGeminiAssistant(params: {
  systemInstruction: string;
  history: ChatTurnInput[];
  prompt: string;
  image?: ImageAttachment;
}): AsyncGenerator<string> {
  const ai = createGeminiClient();

  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = params.history
    .filter((m) => m.text.trim().length > 0)
    .map((m) => ({
      role: m.role,
      parts: [{ text: m.text }],
    }));

  const currentParts: Array<Record<string, unknown>> = [];
  if (params.image?.base64Data) {
    currentParts.push({
      inlineData: {
        mimeType: params.image.mimeType || 'image/png',
        data: params.image.base64Data,
      },
    });
  }
  currentParts.push({ text: params.prompt });
  contents.push({ role: 'user', parts: currentParts });

  const stream = await ai.models.generateContentStream({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction: params.systemInstruction,
    },
  });

  for await (const chunk of stream) {
    if (chunk.text) {
      yield chunk.text;
    }
  }
}

export async function synthesizeSqlWithGemini(params: {
  question: string;
  dialect: string;
  tables: string[];
}): Promise<{ sql: string; explanation: string }> {
  const ai = createGeminiClient();
  const prompt = [
    `Database dialect: ${params.dialect || 'SQLite'}`,
    `Available tables/keys: ${params.tables.length ? params.tables.join(', ') : 'Unknown'}`,
    `User request: ${params.question}`,
    'Generate a clean, safe, read-first query matching the dialect.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are a senior database engineer. Return only valid executable SQL or NoSQL query syntax for the requested dialect and a concise 1-sentence explanation.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          sql: {
            type: Type.STRING,
            description: 'The generated query ready to run in the editor.',
          },
          explanation: {
            type: Type.STRING,
            description: 'A brief 1-sentence explanation of what the query does.',
          },
        },
        required: ['sql', 'explanation'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as { sql?: string; explanation?: string };
  return {
    sql: parsed.sql || '',
    explanation: parsed.explanation || 'Query generated.',
  };
}

export async function extractOcrWithGemini(params: {
  mimeType: string;
  base64Data: string;
  hint?: string;
}): Promise<{ text: string; summary: string; engine: string }> {
  const ai = createGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType || 'image/png',
            data: params.base64Data,
          },
        },
        {
          text:
            params.hint ||
            'Transcribe all visible text from this image accurately, preserving line breaks, code indentation, error messages, or table structure. Also provide a 1-line summary of what the image shows.',
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          text: {
            type: Type.STRING,
            description: 'Exact transcribed text extracted from the image.',
          },
          summary: {
            type: Type.STRING,
            description: 'One-sentence description or diagnosis of the image contents.',
          },
        },
        required: ['text', 'summary'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as { text?: string; summary?: string };
  return {
    text: parsed.text || '',
    summary: parsed.summary || '',
    engine: 'Gemini Vision (gemini-4-hydrogen)',
  };
}
