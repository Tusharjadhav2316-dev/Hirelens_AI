export interface LlmChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface UnifiedLlmOptions {
  messages: LlmChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

const GROQ_MODELS = [
  "openai/gpt-oss-120b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-20b",
];

const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-latest",
  "gemini-3.8-flash",
];

const OPENROUTER_BACKUP_MODELS = [
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3.5-lightning:free",
  "z-ai/glm-5.3:free",
  "openrouter/free",
];

function resolveModels(envVar: string, defaults: string[]): string[] {
  const raw = (process.env[envVar] || "").trim();
  if (!raw) return defaults;
  const parsed = raw
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : defaults;
}

export function hasAnyLlmProviderConfigured(): boolean {
  return Boolean(
    (process.env.GROQ_API_KEY || "").trim() ||
      (process.env.GEMINI_API_KEY || "").trim() ||
      (process.env.OPENROUTER_API_KEY || "").trim()
  );
}

interface OpenAiCompatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        thought?: boolean;
      }>;
    };
  }>;
}

function buildGeminiBody(options: UnifiedLlmOptions, maxTokens: number): Record<string, unknown> {
  const systemTexts = options.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .filter(Boolean);
  const contents = options.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  const body: Record<string, unknown> = {
    contents: contents.length > 0 ? contents : [{ role: "user", parts: [{ text: "" }] }],
    generationConfig: {
      temperature: options.temperature ?? 0.3,
      maxOutputTokens: maxTokens,
    },
  };
  if (systemTexts.length > 0) {
    body.systemInstruction = { parts: [{ text: systemTexts.join("\n\n") }] };
  }
  return body;
}

async function fetchWithBackoff(
  providerLabel: string,
  model: string,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { ...init, signal: controller.signal });
      if (resp.ok) return resp;
      if ((resp.status === 429 || resp.status === 503) && attempt === 0) {
        console.warn(`[${providerLabel}] Model ${model} returned HTTP ${resp.status}; brief backoff`);
        await new Promise((r) => setTimeout(r, 250 + Math.floor(Math.random() * 250)));
        continue;
      }
      console.warn(`[${providerLabel}] Model ${model} returned HTTP ${resp.status}`);
      return null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[${providerLabel}] Model ${model} error: ${msg}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function callOpenAiCompat(
  providerName: string,
  endpointUrl: string,
  apiKey: string,
  models: string[],
  options: UnifiedLlmOptions,
  maxTokens: number
): Promise<string | null> {
  const timeoutMs = options.timeoutMs ?? 30000;
  for (const model of models) {
    const resp = await fetchWithBackoff(
      providerName,
      model,
      endpointUrl,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: options.temperature ?? 0.3,
          max_tokens: maxTokens,
          messages: options.messages,
        }),
      },
      timeoutMs
    );
    if (!resp) continue;
    const data = (await resp.json()) as OpenAiCompatResponse;
    const text = data.choices?.[0]?.message?.content?.trim();
    if (text) return text;
  }
  return null;
}

async function callGemini(
  apiKey: string,
  models: string[],
  options: UnifiedLlmOptions,
  maxTokens: number
): Promise<string | null> {
  const timeoutMs = options.timeoutMs ?? 30000;
  const payload = JSON.stringify(buildGeminiBody(options, maxTokens));
  for (const model of models) {
    const resp = await fetchWithBackoff(
      "Gemini",
      model,
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: payload,
      },
      timeoutMs
    );
    if (!resp) continue;
    const data = (await resp.json()) as GeminiResponse;
    const parts = data.candidates?.[0]?.content?.parts || [];
    const text = parts
      .filter((p) => typeof p.text === "string" && !p.thought)
      .map((p) => p.text || "")
      .join("")
      .trim();
    if (text) return text;
  }
  return null;
}

/**
 * Call LLM completion across configured providers in reliability order:
 * 1) Groq (GROQ_API_KEY) -> 2) Google Gemini (GEMINI_API_KEY) -> 3) OpenRouter backup (OPENROUTER_API_KEY).
 */
export async function callUnifiedLlm(options: UnifiedLlmOptions): Promise<string | null> {
  const effectiveMaxTokens = Math.max(options.maxTokens ?? 2048, 3000);

  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (groqKey) {
    const res = await callOpenAiCompat(
      "Groq",
      "https://api.groq.com/openai/v1/chat/completions",
      groqKey,
      resolveModels("GROQ_MODELS", GROQ_MODELS),
      options,
      effectiveMaxTokens
    );
    if (res) return res;
  }

  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (geminiKey) {
    const res = await callGemini(
      geminiKey,
      resolveModels("GEMINI_MODELS", GEMINI_MODELS),
      options,
      effectiveMaxTokens
    );
    if (res) return res;
  }

  const openrouterKey = (process.env.OPENROUTER_API_KEY || "").trim();
  if (openrouterKey) {
    return callOpenAiCompat(
      "OpenRouter",
      "https://openrouter.ai/api/v1/chat/completions",
      openrouterKey,
      resolveModels("OPENROUTER_MODELS", OPENROUTER_BACKUP_MODELS),
      options,
      effectiveMaxTokens
    );
  }

  return null;
}

function parseSseDelta(line: string, mode: "openai" | "gemini"): string {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data: ")) return "";
  const raw = trimmed.slice(6).trim();
  if (!raw || raw === "[DONE]") return "";
  try {
    if (mode === "openai") {
      const parsed = JSON.parse(raw) as { choices?: Array<{ delta?: { content?: string } }> };
      return typeof parsed.choices?.[0]?.delta?.content === "string"
        ? parsed.choices[0].delta.content
        : "";
    }
    const parsed = JSON.parse(raw) as GeminiResponse;
    const parts = parsed.candidates?.[0]?.content?.parts || [];
    return parts
      .filter((p) => typeof p.text === "string" && !p.thought)
      .map((p) => p.text || "")
      .join("");
  } catch {
    return "";
  }
}

function toPlainTextStream(body: ReadableStream<Uint8Array>, mode: "openai" | "gemini"): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            const chunk = parseSseDelta(line, mode);
            if (chunk) controller.enqueue(encoder.encode(chunk));
          }
        }
        const tail = parseSseDelta(buffer, mode);
        if (tail) controller.enqueue(encoder.encode(tail));
      } catch (err) {
        controller.error(err);
      } finally {
        controller.close();
      }
    },
  });
}

async function tryStreamOpenAiCompat(
  providerName: string,
  endpointUrl: string,
  apiKey: string,
  models: string[],
  options: UnifiedLlmOptions,
  maxTokens: number
): Promise<ReadableStream<Uint8Array> | null> {
  for (const model of models) {
    try {
      const resp = await fetch(endpointUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          stream: true,
          temperature: options.temperature ?? 0.4,
          max_tokens: maxTokens,
          messages: options.messages,
        }),
      });
      if (resp.ok && resp.body) {
        return toPlainTextStream(resp.body, "openai");
      }
      console.warn(`[${providerName} Stream] Model ${model} returned HTTP ${resp.status}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[${providerName} Stream] Model ${model} error: ${msg}`);
    }
  }
  return null;
}

/**
 * Stream plain-text tokens across Groq -> Gemini -> OpenRouter backup.
 */
export async function streamUnifiedLlm(options: UnifiedLlmOptions): Promise<ReadableStream<Uint8Array> | null> {
  const effectiveMaxTokens = Math.max(options.maxTokens ?? 2048, 3000);

  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (groqKey) {
    const stream = await tryStreamOpenAiCompat(
      "Groq",
      "https://api.groq.com/openai/v1/chat/completions",
      groqKey,
      resolveModels("GROQ_MODELS", GROQ_MODELS),
      options,
      effectiveMaxTokens
    );
    if (stream) return stream;
  }

  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (geminiKey) {
    const payload = buildGeminiBody(options, effectiveMaxTokens);
    for (const model of resolveModels("GEMINI_MODELS", GEMINI_MODELS)) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
          {
            method: "POST",
            headers: {
              "x-goog-api-key": geminiKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
          }
        );
        if (resp.ok && resp.body) {
          return toPlainTextStream(resp.body, "gemini");
        }
        console.warn(`[Gemini Stream] Model ${model} returned HTTP ${resp.status}`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[Gemini Stream] Model ${model} error: ${msg}`);
      }
    }
  }

  const openrouterKey = (process.env.OPENROUTER_API_KEY || "").trim();
  if (openrouterKey) {
    return tryStreamOpenAiCompat(
      "OpenRouter",
      "https://openrouter.ai/api/v1/chat/completions",
      openrouterKey,
      resolveModels("OPENROUTER_MODELS", OPENROUTER_BACKUP_MODELS),
      options,
      effectiveMaxTokens
    );
  }

  return null;
}
