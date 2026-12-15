import { GatewayError, friendly } from "./ai.server";

export const multimodalModel = "gemini-3.8-flash";
export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
export type Turn = { role: "user" | "model"; parts: Part[] };

export async function mediaPart(url: string, signal?: AbortSignal): Promise<Part> {
  const parsed = new URL(url);
  const storage = new URL(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "https://invalid.example");
  if (parsed.protocol !== "data:" && (parsed.origin !== storage.origin || !parsed.pathname.startsWith("/storage/v1/object/"))) {
    throw new GatewayError(400, "Unsupported attachment URL.");
  }
  const response = await fetch(parsed, { redirect: "error", ...(signal ? { signal } : {}) });
  if (!response.ok) throw new GatewayError(502, "The attachment could not be read.");
  const mimeType = response.headers.get("content-type")?.split(";")[0] ?? "";
  if (!/^(image|audio|video)\//.test(mimeType)) throw new GatewayError(400, "Unsupported attachment.");
  return binaryPart(mimeType, await response.arrayBuffer());
}

export function binaryPart(mimeType: string, buffer: ArrayBuffer): Part {
  return { inlineData: { mimeType, data: Buffer.from(buffer).toString("base64") } };
}

export async function gemini(
  model: string,
  method: string,
  body: object,
  signal?: AbortSignal,
) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GatewayError(500, "The assistant is not configured.");
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:${method}`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(18000)]) : AbortSignal.timeout(18000),
  });
  if (!response.ok) throw new GatewayError(response.status, friendly(response.status));
  return response.json();
}

export async function geminiText(contents: Turn[], system?: string, signal?: AbortSignal, json = false, model = multimodalModel) {
  const body = {
    contents,
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    ...(json ? { generationConfig: { responseMimeType: "application/json" } } : {}),
  };
  const result = await gemini(model, "generateContent", body, signal).catch((error) => {
    if (model === "gemini-3.5-flash-lite" || !(error instanceof GatewayError) || error.status !== 503) throw error;
    return gemini("gemini-3.5-flash-lite", "generateContent", body, signal);
  });
  const text = (result.candidates?.[0]?.content?.parts as { text?: string; thought?: boolean }[] | undefined)
    ?.filter((part) => !part.thought).map((part) => part.text ?? "").join("").trim();
  if (!text) throw new GatewayError(502, "The assistant returned no text.");
  return text;
}
