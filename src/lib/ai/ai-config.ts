/**
 * The AI provider as the rest of the app sees it, kept free of the SDK so it can be tested.
 * The Gemini implementation lives in gemini.ts (server only).
 */

export type AiUsage = { inputTokens: number; outputTokens: number };
export type AiFile = { fileUri: string; expiresAt: Date };

/** Fixed instructions for the model, and whether a quick answer is enough (less thinking). */
export type AskOptions = { system: string; lightThinking: boolean };

export interface AiClient {
  /** Sends a PDF to the provider and returns where it is held and until when. */
  uploadPdf(bytes: Uint8Array, displayName: string): Promise<AiFile>;
  /** Asks about an uploaded file and returns the parsed JSON reply. */
  generateJson(fileUri: string, prompt: string, jsonSchema: object, options: AskOptions): Promise<{ json: unknown; usage: AiUsage }>;
}

type Env = Record<string, string | undefined>;

export type AiConfig = { apiKey: string; model: string; fallbackModel: string | null };

/**
 * Both the key and the model must be set; there is no built-in model. GEMINI_FALLBACK_MODEL is an
 * optional backup, used only when the main model is busy.
 */
export function aiConfig(env: Env = process.env): AiConfig | null {
  const apiKey = env.GEMINI_API_KEY?.trim();
  const model = env.GEMINI_MODEL?.trim();
  const fallback = env.GEMINI_FALLBACK_MODEL?.trim() || null;
  return apiKey && model ? { apiKey, model, fallbackModel: fallback && fallback !== model ? fallback : null } : null;
}

/** Statuses where another model, or the same one a little later, can still answer. */
const BUSY_STATUSES = new Set([429, 500, 503, 504]);

/**
 * Google is rate-limiting (429), failing inside (500), overloaded (503) or too slow (504, also used
 * when our own time limit runs out): move straight to the next model instead of waiting.
 */
export function isAiBusy(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const cause = error.cause instanceof Error ? (error.cause as Error & { status?: unknown }) : null;
  if (cause && typeof cause.status === "number" && BUSY_STATUSES.has(cause.status)) return true;
  const text = cause ? cause.message : "";
  return /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(text);
}

/** The model refused the thinking setting (400): the request is sent again without it. */
export function isThinkingRejected(error: unknown): boolean {
  if (!(error instanceof Error) || !(error.cause instanceof Error)) return false;
  const cause = error.cause as Error & { status?: unknown };
  return cause.status === 400 && /thinking/i.test(cause.message);
}

export type ReplyChunk = { text?: string; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } };

function tooSlow(message: string): Error {
  const error = new Error("AiRequestFailed", { cause: Object.assign(new Error(message), { status: 504 }) }) as Error & { step: string };
  error.step = "generate";
  return error;
}

/**
 * Reads a streamed reply. If the first piece does not arrive within firstChunkMs, or the whole
 * reply within totalMs, the request is cancelled and a busy (504) error is thrown, so the caller
 * moves to the next model at once.
 */
export async function readReplyStream(
  open: (signal: AbortSignal) => Promise<AsyncIterable<ReplyChunk>>,
  limits: { firstChunkMs: number; totalMs: number },
): Promise<{ text: string; usage: AiUsage }> {
  const controller = new AbortController();
  let gotFirst = false;
  let timedOut: Error | null = null;
  let wake: (() => void) | null = null;
  const stop = (message: string) => {
    timedOut = tooSlow(message);
    controller.abort();
    wake?.();
  };
  const firstTimer = setTimeout(() => {
    if (!gotFirst) stop(`No reply within ${limits.firstChunkMs / 1000} s; trying the next model.`);
  }, limits.firstChunkMs);
  const totalTimer = setTimeout(() => stop(`Reply not finished within ${limits.totalMs / 1000} s.`), limits.totalMs);
  const timeout = new Promise<never>((_, reject) => {
    wake = () => reject(timedOut);
  });
  timeout.catch(() => undefined);

  let text = "";
  const usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
  try {
    const stream = await Promise.race([open(controller.signal), timeout]);
    const iterator = stream[Symbol.asyncIterator]();
    for (;;) {
      const next = await Promise.race([iterator.next(), timeout]);
      if (next.done) break;
      gotFirst = true;
      text += next.value.text ?? "";
      const meta = next.value.usageMetadata;
      if (meta) usage.inputTokens = meta.promptTokenCount ?? usage.inputTokens;
      if (meta) usage.outputTokens = meta.candidatesTokenCount ?? usage.outputTokens;
    }
    return { text, usage };
  } catch (error) {
    throw timedOut ?? error;
  } finally {
    clearTimeout(firstTimer);
    clearTimeout(totalTimer);
  }
}

/** Calls with each model in turn, moving on only while the model is busy. */
export async function tryModels<T>(models: string[], call: (model: string) => Promise<T>): Promise<T> {
  let lastError: unknown = new Error("No model configured.");
  for (const model of models) {
    try {
      return await call(model);
    } catch (error) {
      if (!isAiBusy(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

/**
 * The fake answers without any network call, for unit and end-to-end tests. It is only ever
 * chosen when AI_FAKE_PROVIDER=1 and the app is not running on Vercel.
 */
export function chooseAiClient(
  env: Env,
  make: { fake: () => AiClient; gemini: (config: AiConfig) => AiClient },
): AiClient | null {
  if (env.AI_FAKE_PROVIDER === "1" && !env.VERCEL) return make.fake();
  const config = aiConfig(env);
  return config ? make.gemini(config) : null;
}

const OUTLINE_MARKER = "List its chapters";

export function fakeAiClient(responses: { outline: unknown; chapter: unknown }): AiClient {
  return {
    async uploadPdf(_bytes, displayName) {
      return { fileUri: `fake://files/${encodeURIComponent(displayName)}`, expiresAt: new Date(Date.now() + 48 * 3600 * 1000) };
    },
    async generateJson(_fileUri, prompt) {
      const json = prompt.includes(OUTLINE_MARKER) ? responses.outline : responses.chapter;
      return { json: structuredClone(json), usage: { inputTokens: 0, outputTokens: 0 } };
    },
  };
}

/** Reads the model's JSON reply; a reply that is empty or not JSON is AiBadResponse. */
export function parseModelJson(text: string | undefined): unknown {
  const body = (text ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  if (!body) throw new Error("AiBadResponse");
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("AiBadResponse");
  }
}

/** Whether study aids can run at all in this environment (same rule as chooseAiClient). */
export function aiAvailable(env: Env = process.env): boolean {
  return (env.AI_FAKE_PROVIDER === "1" && !env.VERCEL) || aiConfig(env) !== null;
}

/**
 * A log-safe reason for a failed AI call: which step failed, Google's HTTP status and the start of
 * its message. API keys are scrubbed; nothing here is shown to users.
 */
export function describeAiError(error: unknown): { step: string | null; status: number | null; message: string } {
  if (!(error instanceof Error)) return { step: null, status: null, message: "unknown" };
  const step = typeof (error as Error & { step?: unknown }).step === "string" ? (error as Error & { step: string }).step : null;
  const cause = error.cause instanceof Error ? (error.cause as Error & { status?: unknown }) : null;
  const status = cause && typeof cause.status === "number" ? cause.status : null;
  const raw = cause ? cause.message : error.message;
  const message = raw.replace(/AIza[0-9A-Za-z_-]{10,}/g, "[key]").slice(0, 300);
  return { step, status, message };
}
