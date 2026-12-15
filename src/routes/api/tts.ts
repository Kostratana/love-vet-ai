import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { GatewayError } from "@/lib/ai.server";
import { gemini } from "@/lib/gemini.server";

const Body = z.object({ text: z.string().min(1).max(4000) });

/** Reads an assistant reply aloud. Returns a complete WAV file (user-initiated playback only). */
export const Route = createFileRoute("/api/tts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const parsed = Body.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ error: "Nothing to read aloud." }, { status: 400 });
        // Strip markdown markers so they are not spoken.
        const text = parsed.data.text.replace(/\*\*|__|`|^#+\s*/gm, "").replace(/^\s*[-*]\s+/gm, "").trim();
        try {
          const result = await gemini("gemini-3.8-flash-tts", "generateContent", {
            contents: [{ role: "user", parts: [{ text: `Read this aloud clearly in its original language:\n\n${text}` }] }],
            generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } } },
          }, request.signal);
          const audio = result.candidates?.[0]?.content?.parts?.find((p: { inlineData?: object }) => p.inlineData)?.inlineData;
          if (!audio?.data) throw new GatewayError(502, "No audio was returned.");
          const pcm = Buffer.from(audio.data, "base64");
          if (pcm.toString("ascii", 0, 4) === "RIFF" && pcm.toString("ascii", 8, 12) === "WAVE") {
            return new Response(new Uint8Array(pcm), { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-cache" } });
          }
          if (!/^audio\/(L16|pcm|raw)(?:;|$)/i.test(audio.mimeType)) {
            console.error("Unexpected Gemini speech format", audio.mimeType);
            throw new GatewayError(502, "No supported audio was returned.");
          }
          const rate = Number(/rate=(\d+)/i.exec(audio.mimeType)?.[1] ?? 24000);
          const wav = Buffer.alloc(44 + pcm.length);
          wav.write("RIFF"); wav.writeUInt32LE(36 + pcm.length, 4);
          wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
          wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
          wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
          wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
          wav.write("data", 36); wav.writeUInt32LE(pcm.length, 40);
          pcm.copy(wav, 44);
          return new Response(new Uint8Array(wav), { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-cache" } });
        } catch (error) {
          return Response.json({ error: error instanceof GatewayError ? error.message : "Audio is unavailable right now." }, { status: error instanceof GatewayError ? error.status : 502 });
        }
      },
    },
  },
});
