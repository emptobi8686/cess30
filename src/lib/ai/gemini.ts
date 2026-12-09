import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";
import { GoogleGenAI, createPartFromUri, createUserContent } from "@google/genai";
import { chooseAiClient, fakeAiClient, parseModelJson, type AiClient } from "./ai-config";

const PDF = "application/pdf";
const UPLOAD_WAIT_MS = 120_000;

/** Keeps Google's error as the cause, and which step failed, for the worker's log. */
function requestFailed(step: "upload" | "processing" | "generate", cause?: unknown): Error {
  const error = new Error("AiRequestFailed", { cause }) as Error & { step: string };
  error.step = step;
  return error;
}

export function geminiClient(config: { apiKey: string; model: string }): AiClient {
  const ai = new GoogleGenAI({ apiKey: config.apiKey });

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

    async generateJson(fileUri, prompt, jsonSchema) {
      let response;
      try {
        response = await ai.models.generateContent({
          model: config.model,
          contents: createUserContent([createPartFromUri(fileUri, PDF), prompt]),
          config: { responseMimeType: "application/json", responseJsonSchema: jsonSchema },
        });
      } catch (cause) {
        throw requestFailed("generate", cause);
      }
      const json = parseModelJson(response.text);
      const usage = {
        inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
      };
      return { json, usage };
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
