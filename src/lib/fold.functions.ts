import { createServerFn } from "@tanstack/react-start";
import { parseScoreText, type FoldScore } from "@/lib/fold-score";

const SYSTEM = `You compose a kaleidoscope performance. Reply with JSON only, no markdown.
Shape:
{"title":"2 to 4 words","line":"one short sentence","segments":6,"mode":"jewel","strokes":[{"freq":2,"sweep":0.8,"start":0.1,"drift":0.2,"phase":1.2,"scale":0.9,"hue":32}]}
segments is an integer 3-12. mode is one of spectrum, jewel, aurora, ember, prism.
Include 2 or 3 strokes. freq is 1-5, sweep 0.3-1.4, start -0.8 to 0.8, drift -0.6 to 0.6, phase 0 to 6.2, scale 0.4-1, hue 0-360.
Match the mood: cold scenes use aurora or prism and cool hues; heat uses ember; ceremony uses jewel.`;

type FoldResult =
  | { ok: true; score: FoldScore }
  | { ok: false; error: string };

async function complete(apiKey: string, prompt: string, model: string): Promise<Response> {
  return fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.9,
      max_tokens: 420,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: prompt },
      ],
    }),
  });
}

export const foldWithGrok = createServerFn({ method: "POST" })
  .validator((input: { prompt: string }) => {
    const prompt = input.prompt.trim();
    if (prompt.length < 1 || prompt.length > 160) {
      throw new Error("Describe the fold in a few words.");
    }
    return { prompt };
  })
  .handler(async ({ data }): Promise<FoldResult> => {
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) return { ok: false, error: "Grok isn't available here yet." };

    let res = await complete(apiKey, data.prompt, "grok-4.5");
    if (res.status === 400 || res.status === 404) {
      res = await complete(apiKey, data.prompt, "grok-4");
    }
    if (!res.ok) return { ok: false, error: "Grok couldn't fold that just now." };

    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = body.choices?.[0]?.message?.content ?? "";
    const score = parseScoreText(text);
    if (!score) return { ok: false, error: "Grok answered in a shape I couldn't fold." };
    return { ok: true, score };
  });
