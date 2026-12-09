/**
 * The AI provider as the rest of the app sees it, kept free of the SDK so it can be tested.
 * The Gemini implementation lives in gemini.ts (server only).
 */

export type AiUsage = { inputTokens: number; outputTokens: number };
export type AiFile = { fileUri: string; expiresAt: Date };

export interface AiClient {
  /** Sends a PDF to the provider and returns where it is held and until when. */
  uploadPdf(bytes: Uint8Array, displayName: string): Promise<AiFile>;
  /** Asks about an uploaded file and returns the parsed JSON reply. */
  generateJson(fileUri: string, prompt: string, jsonSchema: object): Promise<{ json: unknown; usage: AiUsage }>;
}

type Env = Record<string, string | undefined>;

/** Both the key and the model must be set; there is no built-in model. */
export function aiConfig(env: Env = process.env): { apiKey: string; model: string } | null {
  const apiKey = env.GEMINI_API_KEY?.trim();
  const model = env.GEMINI_MODEL?.trim();
  return apiKey && model ? { apiKey, model } : null;
}

/**
 * The fake answers without any network call, for unit and end-to-end tests. It is only ever
 * chosen when AI_FAKE_PROVIDER=1 and the app is not running on Vercel.
 */
export function chooseAiClient(
  env: Env,
  make: { fake: () => AiClient; gemini: (config: { apiKey: string; model: string }) => AiClient },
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
