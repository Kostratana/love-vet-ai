/** Shared photo/video understanding. Observations only — never a diagnosis. Server-only. */
import { geminiText, mediaPart, multimodalModel } from "./gemini.server";

export const VIDEO_MODEL = multimodalModel;

const VIDEO_PROMPT = `You review a pet owner's short video for a veterinary intake. Report ONLY what is directly observable. Never diagnose, never name a condition, never infer pain, lameness or neurological disease, never guess causes.
Start each observation with "Observable in the video:". Write "Not observable" when something cannot be seen.
Return plain text with these headings:
Animal: species/size if visible
Behavior:
Mobility / gait (pace, weight bearing, visible asymmetry, repeated movement patterns — only if clearly visible):
Posture:
Breathing pattern (only if visibly observable):
Scratching / licking / shaking:
Visible skin, wound or swelling:
Timeline of notable events (with approximate seconds):
Visible text (exact, only if legible):
Video quality limits:`;

const PHOTO_PROMPT = `You review a pet owner's photo for a veterinary intake.
1) OBSERVATIONS: 2-4 neutral sentences of what is visible (animal, body area, visible skin/wound/swelling, posture). No diagnosis, no condition names.
2) TEXT: transcribe exactly any legible text (veterinary reports, prescriptions, medication labels, lab results, discharge instructions). Mark unreadable parts as [unreadable]. Never guess text. If there is no text, write exactly: NONE
Format:
OBSERVATIONS:
...
TEXT:
...`;

/** url may be an https signed URL or a data: URL (guest, never stored). */
export async function analyzeVideo(url: string, signal?: AbortSignal) {
  const text = await geminiText([{ role: "user", parts: [{ text: VIDEO_PROMPT }, await mediaPart(url, signal)] }], undefined, signal);
  const ocr = /Visible text[^:]*:\s*(.+)/i.exec(text)?.[1]?.trim();
  return { analysis: text, ocr_text: ocr && !/not observable|none/i.test(ocr) ? ocr : null, model: VIDEO_MODEL };
}

export async function analyzePhoto(url: string, signal?: AbortSignal) {
  const out = await geminiText([{ role: "user", parts: [{ text: PHOTO_PROMPT }, await mediaPart(url, signal)] }], undefined, signal);
  const obs = /OBSERVATIONS:\s*([\s\S]*?)(?:\n\s*TEXT:|$)/i.exec(out)?.[1]?.trim() ?? out;
  const txt = /TEXT:\s*([\s\S]*)$/i.exec(out)?.[1]?.trim() ?? "";
  return { analysis: obs, ocr_text: txt && txt.toUpperCase() !== "NONE" ? txt : null, model: multimodalModel };
}
