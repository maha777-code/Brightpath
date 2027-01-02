export type LlmProviderName = 'gemini' | 'openai';

export interface LlmImagePart {
  mimeType: string;
  data: string;
}

export interface LlmJsonRequest {
  system: string;
  user: string;
  images?: LlmImagePart[];
  /** Defaults to 0.5. Lesson plans use a lower value for a stable structure. */
  temperature?: number;
  /** Total time budget across every model and retry. No new attempt starts once it is spent. */
  timeoutMs?: number;
}

export function imagePartsFromDataUrls(dataUrls: string[] | undefined): LlmImagePart[] {
  if (!dataUrls?.length) return [];
  const parts: LlmImagePart[] = [];
  for (const url of dataUrls.slice(0, 4)) {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(url);
    if (!match?.[1]?.startsWith('image/')) continue;
    parts.push({ mimeType: match[1], data: match[2].replace(/\s/g, '') });
  }
  return parts;
}

/** The request's timeoutMs budget ran out before any provider returned a result. */
export class LlmTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number, detail?: string) {
    super(`LLM time budget of ${timeoutMs}ms spent${detail ? `. ${detail}` : ''}`);
    this.name = 'LlmTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export interface LlmProvider {
  name: LlmProviderName;
  completeJson<T>(req: LlmJsonRequest): Promise<T>;
}

/** Animated lesson videos are written only by Claude Opus 5.5. */
export const LESSON_VIDEO_MODEL = 'claude-opus-5-5';

/** Video-explainer scripts only. Tutor / other tools stay on Gemini or OpenAI. */
export interface LessonVideoScriptProvider {
  name: 'anthropic';
  model: typeof LESSON_VIDEO_MODEL;
  completeJson<T>(req: LlmJsonRequest): Promise<T>;
}

/**
 * Preferred Gemini cycle for capacity / 503 ("high demand") and 404 (retired ID) recovery.
 * Env GEMINI_MODEL is tried first when set.
 * gemini-1.5-* IDs are retired and omitted.
 */
const GEMINI_FALLBACK_SEQUENCE = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.5-flash-lite',
] as const;

/** Additional production aliases after the 2.5 tier (used when 2.5 returns 404). */
const GEMINI_MODEL_DEFAULTS = [
  ...GEMINI_FALLBACK_SEQUENCE,
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
] as const;

let cachedDiscoveredModels: string[] | null = null;

export function getActiveProvider(): LlmProvider | null {
  if (process.env.GEMINI_API_KEY?.trim()) {
    return createGeminiProvider(process.env.GEMINI_API_KEY.trim());
  }
  if (process.env.OPENAI_API_KEY?.trim()) {
    return createOpenAiProvider(process.env.OPENAI_API_KEY.trim());
  }
  return null;
}

export function getActiveProviderName(): LlmProviderName | null {
  if (process.env.GEMINI_API_KEY?.trim()) return 'gemini';
  if (process.env.OPENAI_API_KEY?.trim()) return 'openai';
  return null;
}

export function anthropicWorkspaceId(): string | null {
  const id = process.env.ANTHROPIC_WORKSPACE_ID?.trim();
  return id || null;
}

function isAnthropicWorkspaceId(id: string): boolean {
  return /^wrkspc_[A-Za-z0-9]+$/.test(id);
}

export function getLessonVideoScriptProvider(): LessonVideoScriptProvider | null {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  return createAnthropicProvider(key, anthropicWorkspaceId());
}

import { estimateModelTokens, recordModelUsage } from '../usageMeter.js';

/** Parse JSON from LLM output (handles markdown fences). */
export function parseLlmJson<T>(text: string): T {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(raw) as T;
}

/** Fetch models that support generateContent from Google's API. */
export async function discoverGeminiModels(apiKey: string): Promise<string[]> {
  if (cachedDiscoveredModels) return cachedDiscoveredModels;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}&pageSize=100`,
    );
    if (!res.ok) return [];

    const data = (await res.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };

    const names =
      data.models
        ?.filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter((n) => n.length > 0)
        .filter((n) => !n.includes('embedding') && !n.includes('aqa'))
        .filter((n) => !n.includes('image') && !n.includes('live') && !n.includes('tts')) ?? [];

    cachedDiscoveredModels = names;
    console.log(
      '[LLM] Discovered Gemini models:',
      names.slice(0, 8).join(', '),
      names.length > 8 ? '...' : '',
    );
    return names;
  } catch {
    return [];
  }
}

function geminiModels(): string[] {
  const preferred = process.env.GEMINI_MODEL?.trim();
  const ordered: string[] = [];
  const pushUnique = (m: string) => {
    if (m && !ordered.includes(m)) ordered.push(m);
  };

  if (preferred) pushUnique(preferred);
  for (const m of GEMINI_FALLBACK_SEQUENCE) pushUnique(m);
  for (const m of GEMINI_MODEL_DEFAULTS) pushUnique(m);
  return ordered;
}

function isNotFoundGeminiError(msg: string): boolean {
  return /\b404\b/.test(msg) || /not found/i.test(msg) || /is not found/i.test(msg);
}

function isUnavailableGeminiError(msg: string): boolean {
  return (
    /\b503\b/.test(msg) ||
    /high demand/i.test(msg) ||
    /unavailable/i.test(msg) ||
    /overloaded/i.test(msg) ||
    /resource.?exhausted/i.test(msg)
  );
}

function isRetryableGeminiError(msg: string): boolean {
  return (
    isUnavailableGeminiError(msg) ||
    isNotFoundGeminiError(msg) ||
    /\b429\b/.test(msg) ||
    /quota/i.test(msg) ||
    /not supported/i.test(msg)
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createGeminiProvider(apiKey: string, preferredModel?: string): LlmProvider {
  return {
    name: 'gemini',
    async completeJson<T>(req: LlmJsonRequest): Promise<T> {
      const tried: string[] = [];
      const errors: string[] = [];
      const deadline = req.timeoutMs ? Date.now() + req.timeoutMs : null;
      const remainingMs = () => (deadline === null ? undefined : deadline - Date.now());

      const candidates = [...geminiModels()];
      if (preferredModel) {
        const at = candidates.indexOf(preferredModel);
        if (at >= 0) candidates.splice(at, 1);
        candidates.unshift(preferredModel);
      }
      const discovered = await discoverGeminiModels(apiKey);
      for (const m of discovered) {
        if (!candidates.includes(m)) candidates.push(m);
      }

      console.log(
        `[LLM] Gemini model cycle (503/404-aware): ${candidates.slice(0, 6).join(' → ')}${candidates.length > 6 ? ' → …' : ''}`,
      );

      for (const [modelIndex, model] of candidates.entries()) {
        if ((remainingMs() ?? 1) <= 0) {
          errors.push(`time budget of ${req.timeoutMs}ms spent`);
          break;
        }
        tried.push(model);
        const maxAttempts = 3;
        let skipModel = false;
        for (let attempt = 1; attempt <= maxAttempts && !skipModel; attempt++) {
          const remaining = remainingMs();
          if (remaining !== undefined && remaining <= 0) break;
          const laterModelsRemain = modelIndex < candidates.length - 1;
          const budget =
            remaining === undefined
              ? undefined
              : laterModelsRemain
                ? Math.min(remaining, 40_000)
                : remaining;
          try {
            const result = await callGemini<T>(apiKey, model, req, budget);
            console.log(`[LLM] Using Gemini model: ${model}`);
            return result;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            errors.push(`${model}#${attempt}: ${msg.slice(0, 120)}`);
            if (isNotFoundGeminiError(msg)) {
              console.warn(`[LLM] Gemini model ${model} returned 404 — skipping to next model`);
              skipModel = true;
              break;
            }
            if (isUnavailableGeminiError(msg) && attempt < maxAttempts) {
              const delay = 400 * attempt;
              console.warn(
                `[LLM] Gemini model ${model} HTTP 503 (attempt ${attempt}/${maxAttempts}), retrying in ${delay}ms`,
              );
              await sleep(delay);
              continue;
            }
            const retryable = isRetryableGeminiError(msg);
            console.warn(
              `[LLM] Gemini model ${model} failed${retryable ? ' (retryable → next model)' : ' — next model'}:`,
              msg,
            );
            skipModel = true;
          }
        }
      }

      const summary =
        `Tried: ${tried.slice(0, 8).join(', ')}${tried.length > 8 ? '...' : ''}. Last: ${errors.at(-1) ?? 'unknown'}`;
      if (deadline !== null && Date.now() >= deadline) {
        throw new LlmTimeoutError(req.timeoutMs ?? 0, summary);
      }
      throw new Error(
        `All Gemini models failed (incl. 503/404 fallbacks: ${GEMINI_FALLBACK_SEQUENCE.join(', ')}). ` +
          `Tried: ${tried.slice(0, 8).join(', ')}${tried.length > 8 ? '...' : ''}. ` +
          `Last: ${errors.at(-1) ?? 'unknown'}`,
      );
    },
  };
}

async function callGemini<T>(
  apiKey: string,
  model: string,
  req: LlmJsonRequest,
  timeoutMs?: number,
): Promise<T> {
  const deadline = timeoutMs === undefined ? null : Date.now() + timeoutMs;
  try {
    return await callGeminiOnce<T>(apiKey, model, req, true, timeoutMs);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Retired / unknown model IDs must skip — do not retry jsonMode on HTTP 404.
    if (isNotFoundGeminiError(msg) && !/responseMimeType/i.test(msg)) {
      throw err;
    }
    if (/responseMimeType/i.test(msg)) {
      const left = deadline === null ? undefined : deadline - Date.now();
      if (left !== undefined && left <= 0) throw err;
      return callGeminiOnce<T>(apiKey, model, req, false, left);
    }
    throw err;
  }
}

async function callGeminiOnce<T>(
  apiKey: string,
  model: string,
  req: LlmJsonRequest,
  jsonMode: boolean,
  timeoutMs?: number,
): Promise<T> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const generationConfig: Record<string, unknown> = { temperature: req.temperature ?? 0.5 };
  if (jsonMode) {
    generationConfig.responseMimeType = 'application/json';
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: req.user },
  ];
  for (const image of req.images ?? []) {
    parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
  }

  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: [{ role: 'user', parts }],
    generationConfig,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: timeoutMs === undefined ? undefined : AbortSignal.timeout(Math.max(1, timeoutMs)),
  });

  if (!res.ok) {
    const err = await res.text();
    let detail = err.slice(0, 200);
    try {
      const parsed = JSON.parse(err) as { error?: { message?: string; status?: string } };
      if (parsed.error?.message) detail = parsed.error.message;
    } catch {
      /* use raw */
    }
    throw new Error(`HTTP ${res.status}: ${detail}`);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
    error?: { message?: string; code?: number; status?: string };
  };

  if (data.error?.message) {
    const code = data.error.code ? `HTTP ${data.error.code}: ` : '';
    throw new Error(`${code}${data.error.message}`);
  }

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('empty response');
  }

  const promptTokens = data.usageMetadata?.promptTokenCount;
  const outputTokens = data.usageMetadata?.candidatesTokenCount;
  if (promptTokens != null || outputTokens != null) {
    recordModelUsage(promptTokens ?? 0, outputTokens ?? 0);
  } else {
    recordModelUsage(estimateModelTokens([req.system, req.user]), estimateModelTokens([text]));
  }

  return parseLlmJson<T>(text);
}

function createOpenAiProvider(apiKey: string): LlmProvider {
  const model = process.env.OPENAI_MODEL ?? 'gpt-4o-mini';

  return {
    name: 'openai',
    async completeJson<T>(req: LlmJsonRequest): Promise<T> {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: req.timeoutMs ? AbortSignal.timeout(req.timeoutMs) : undefined,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: req.temperature ?? 0.5,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: req.system },
            {
              role: 'user',
              content: req.images?.length
                ? [
                    { type: 'text', text: req.user },
                    ...req.images.map((image) => ({
                      type: 'image_url',
                      image_url: { url: `data:${image.mimeType};base64,${image.data}` },
                    })),
                  ]
                : req.user,
            },
          ],
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(`OpenAI HTTP ${res.status}: ${err.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const text = data.choices?.[0]?.message?.content;
      if (!text) throw new Error('Empty OpenAI response');
      if (data.usage?.prompt_tokens != null || data.usage?.completion_tokens != null) {
        recordModelUsage(data.usage.prompt_tokens ?? 0, data.usage.completion_tokens ?? 0);
      } else {
        recordModelUsage(estimateModelTokens([req.system, req.user]), estimateModelTokens([text]));
      }
      return parseLlmJson<T>(text);
    },
  };
}

function createAnthropicProvider(apiKey: string, workspaceId?: string | null): LessonVideoScriptProvider {
  return {
    name: 'anthropic',
    model: LESSON_VIDEO_MODEL,
    async completeJson<T>(req: LlmJsonRequest): Promise<T> {
      const content: Array<Record<string, unknown>> = [{ type: 'text', text: req.user }];
      for (const image of req.images ?? []) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: image.mimeType, data: image.data },
        });
      }

      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      };
      if (workspaceId) {
        if (!isAnthropicWorkspaceId(workspaceId)) {
          throw new Error(
            `ANTHROPIC_WORKSPACE_ID must look like wrkspc_01AbC..., not an organization UUID. Open https://platform.claude.com/settings/workspaces and copy the ID column. You set "${workspaceId}".`,
          );
        }
        headers['anthropic-workspace-id'] = workspaceId;
      }

      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: LESSON_VIDEO_MODEL,
          max_tokens: 16000,
          system: req.system,
          messages: [{ role: 'user', content: content.length === 1 ? req.user : content }],
          output_config: { effort: 'high' },
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        const needsWorkspace = /anthropic-workspace-id|not scoped to a workspace/i.test(err);
        if (needsWorkspace && !workspaceId) {
          throw new Error(
            'Claude HTTP 400: this API key needs a workspace. Add ANTHROPIC_WORKSPACE_ID=wrkspc_... from https://platform.claude.com/settings/workspaces, then restart the API.',
          );
        }
        if (res.status === 404 && /Workspace .* not found/i.test(err)) {
          throw new Error(
            'Claude HTTP 404: that workspace ID is not a workspace this key can use. Copy the wrkspc_... value from https://platform.claude.com/settings/workspaces (not the organization UUID), or create a new API key scoped to Default workspace.',
          );
        }
        throw new Error(`Claude HTTP ${res.status}: ${err.slice(0, 400)}`);
      }

      const data = (await res.json()) as {
        stop_reason?: string;
        usage?: { input_tokens?: number; output_tokens?: number };
        content?: Array<{ type?: string; text?: string }>;
      };
      const text = (data.content ?? [])
        .filter((block) => block.type === 'text' && block.text)
        .map((block) => block.text)
        .join('\n')
        .trim();
      if (!text) throw new Error('Empty Claude Opus 5.5 response');
      if (data.stop_reason === 'max_tokens') {
        throw new Error('Claude Opus 5.5 response was cut off before the lesson script finished');
      }
      if (data.usage?.input_tokens != null || data.usage?.output_tokens != null) {
        recordModelUsage(data.usage.input_tokens ?? 0, data.usage.output_tokens ?? 0);
      } else {
        recordModelUsage(estimateModelTokens([req.system, req.user]), estimateModelTokens([text]));
      }
      return parseLlmJson<T>(text);
    },
  };
}
