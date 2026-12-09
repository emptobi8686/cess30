import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";
import { GoogleGenAI, createPartFromUri, createUserContent } from "@google/genai";
import {
  chooseAiClient,
  fakeAiClient,
  isThinkingRejected,
  parseModelJson,
  readReplyStream,
  tryModels,
  type AiClient,
  type AiConfig,
} from "./ai-config";

const PDF = "application/pdf";
const UPLOAD_WAIT_MS = 120_000;
/**
 * How long to wait for the first piece of a reply before moving to the next model. The model reads
 * the whole PDF section and thinks before it writes anything, so this is far longer than a chat
 * reply would need; a shorter limit would skip models that were working normally.
 */
const FIRST_CHUNK_MS = { light: 45_000, full: 90_000 };
/** One model may take this long in total. */
const MODEL_LIMIT_MS = 150_000;
/** All models together stop here, inside the 300-second function limit, so the job can be retried. */
const ALL_MODELS_LIMIT_MS = 230_000;
/** A small thinking allowance for easy work (listing chapters); harder work keeps the model's default. */
const LIGHT_THINKING_BUDGET = 1024;

/**
 * One SDK client per API key, kept for the life of the server instance so warm invocations reuse
 * it instead of building a new one on every cron call.
 */
const sdkClients = new Map<string, GoogleGenAI>();
function sdkFor(apiKey: string): GoogleGenAI {
  let ai = sdkClients.get(apiKey);
  if (!ai) {
    ai = new GoogleGenAI({ apiKey });
    sdkClients.set(apiKey, ai);
  }
  return ai;
}

/** Keeps Google's error as the cause, and which step failed, for the worker's log. */
function requestFailed(step: "upload" | "processing" | "generate", cause?: unknown): Error {
  const error = new Error("AiRequestFailed", { cause }) as Error & { step: string };
  error.step = step;
  return error;
}

export function geminiClient(config: AiConfig): AiClient {
  const ai = sdkFor(config.apiKey);

  return {
    async uploadPdf(bytes, displayName) {
      let file;
      try {
        file = await ai.files.upload({
          file: new Blob([new Uint8Array(bytes)], { type: PDF }),
          config: { mimeType: PDF, displayName: displayName.slice(0, 120) },
        });
        const deadline = Date.now() + UPLOAD_WAIT_MS;
        while (file.state === "PROCESSING" && file.name && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          file = await ai.files.get({ name: file.name });
        }
      } catch (cause) {
        throw requestFailed("upload", cause);
      }
      if (file.state !== "ACTIVE" || !file.uri) throw requestFailed("processing", new Error(`File state ${file.state ?? "unknown"}`));
      const expiresAt = file.expirationTime ? new Date(file.expirationTime) : new Date(Date.now() + 47 * 3600 * 1000);
      return { fileUri: file.uri, expiresAt };
    },

    async generateJson(fileUri, prompt, jsonSchema, options) {
      // The uploaded file belongs to the API key, so the backup model can read it too.
      const models = config.fallbackModel ? [config.model, config.fallbackModel] : [config.model];
      const deadline = Date.now() + ALL_MODELS_LIMIT_MS;
      const ask = (model: string, thinking: boolean) =>
        readReplyStream(
          async (abortSignal) =>
            ai.models.generateContentStream({
              model,
              contents: createUserContent([createPartFromUri(fileUri, PDF), prompt]),
              config: {
                systemInstruction: options.system,
                responseMimeType: "application/json",
                responseJsonSchema: jsonSchema,
                abortSignal,
                ...(thinking ? { thinkingConfig: { thinkingBudget: LIGHT_THINKING_BUDGET } } : {}),
              },
            }),
          {
            firstChunkMs: options.lightThinking ? FIRST_CHUNK_MS.light : FIRST_CHUNK_MS.full,
            totalMs: Math.max(1, Math.min(MODEL_LIMIT_MS, deadline - Date.now())),
          },
        );
      const reply = await tryModels(models, async (model) => {
        try {
          try {
            return await ask(model, options.lightThinking);
          } catch (error) {
            // Some models do not accept a thinking budget; ask again without one.
            if (!options.lightThinking || !isThinkingRejected(requestFailed("generate", error))) throw error;
            return await ask(model, false);
          }
        } catch (cause) {
          throw cause instanceof Error && cause.message === "AiRequestFailed" ? cause : requestFailed("generate", cause);
        }
      });
      return { json: parseModelJson(reply.text), usage: reply.usage };
    },
  };
}

/** The fake reads its replies from the end-to-end fixture; it never runs on Vercel. */
function fakeFromFixture(): AiClient {
  const file = path.join(process.cwd(), "e2e", "fixtures", "ai-fake.json");
  const responses = JSON.parse(readFileSync(file, "utf8")) as { outline: unknown; chapter: unknown };
  return fakeAiClient(responses);
}

export function aiClientFromEnv(): AiClient | null {
  return chooseAiClient(process.env, { fake: fakeFromFixture, gemini: geminiClient });
}
