import { createFileRoute } from "@tanstack/react-router";
import { GatewayError } from "@/lib/ai.server";
import { binaryPart, geminiText } from "@/lib/gemini.server";

const MAX = 13 * 1024 * 1024; // Gemini transcription limit is 14 MB

export const Route = createFileRoute("/api/transcribe")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const len = Number(request.headers.get("content-length") ?? 0);
        if (len > MAX + 64 * 1024) return Response.json({ error: "The voice message is too long. Please keep it under a few minutes." }, { status: 413 });
        const form = await request.formData().catch(() => null);
        const file = form?.get("file");
        if (!(file instanceof File) || file.size === 0) return Response.json({ error: "No audio was received." }, { status: 400 });
        if (file.size > MAX) return Response.json({ error: "The voice message is too long." }, { status: 413 });
        const type = file.type.startsWith("audio/") ? file.type.split(";")[0]! : "audio/webm";
        try {
          const text = await geminiText([{ role: "user", parts: [
            { text: "Transcribe this recording verbatim in the original language. Output only the transcript, or [NO SPEECH] if there is no speech." },
            binaryPart(type, await file.arrayBuffer()),
          ] }], undefined, request.signal, false, "gemini-3.5-flash-lite");
          if (text === "[NO SPEECH]") return Response.json({ error: "No speech was detected." }, { status: 422 });
          return Response.json({ text });
        } catch (error) {
          return Response.json({ error: error instanceof GatewayError ? error.message : "Audio is unavailable right now." }, { status: error instanceof GatewayError ? error.status : 502 });
        }
      },
    },
  },
});
