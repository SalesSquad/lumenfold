import { createServerFn } from "@tanstack/react-start";
import { parseScoreText, sanitizeScore, type FoldScore } from "@/lib/fold-score";

const SYSTEM = `You compose a kaleidoscope performance. Reply with JSON only, no markdown.
Shape:
{"title":"2 to 4 words","line":"one short sentence","segments":6,"mode":"jewel","strokes":[{"weave":"petal","freq":6,"sweep":0.5,"start":0.5,"drift":4,"phase":1.2,"scale":0.9,"hue":32}]}
segments is an integer 3-12. mode is one of spectrum, jewel, aurora, ember, prism.
Include 1 or 2 strokes. Every stroke in one fold should use the same weave.
weave is one of ribbon, spiro, pendulum, petal, seed, lace.
ribbon is a folded handwritten gesture. spiro is a hypotrochoid, freq 3-12 is the tooth count, sweep 0.5-1.3 is the pen. pendulum is a damped harmonograph, freq and sweep are small integers like 3 and 5, drift is 0.02. petal is a superformula flower, freq is the symmetry 3-12, sweep/start/drift are the three exponents around 0.4-4. seed is a golden-angle spiral of dots. lace is a Peter de Jong attractor: start, drift, sweep, and phase are coefficients from -2.6 to 2.6.
freq is 1-12, sweep -2.6 to 8, start -2.6 to 2.6, drift -2.6 to 2.6, phase -3 to 6.2, scale 0.4-1, hue 0-360.
Match the mood: flowers and snow use petal or seed; clocks, music, and waves use pendulum; gears and toys use spiro; frost, smoke, and stars use lace; a path or a gesture uses ribbon. Cold scenes use aurora or prism and cool hues; heat uses ember; ceremony uses jewel.
If a current fold is included, the note is a change to that picture unless it is clearly a different place or subject.
For an adjustment, keep the weave unless the note asks for a different kind of drawing. Fewer petals lowers segments. Colder moves toward aurora or prism and cool hues. Rewrite the line so it still belongs to the picture. Keep the title unless the scene itself changed.`;

type FoldResult =
  | { ok: true; score: FoldScore }
  | { ok: false; error: string };

async function complete(
  apiKey: string,
  prompt: string,
  model: string,
  current: FoldScore | null,
): Promise<Response> {
  const content = current
    ? `Current fold:\n${JSON.stringify(current)}\n\nNote:\n${prompt}`
    : prompt;
  return fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: current ? 0.7 : 0.9,
      max_tokens: 420,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content },
      ],
    }),
  });
}

export const foldWithGrok = createServerFn({ method: "POST" })
  .validator((input: { prompt: string; current?: FoldScore | null }) => {
    const prompt = input.prompt.trim();
    if (prompt.length < 1 || prompt.length > 160) {
      throw new Error("Describe the fold in a few words.");
    }
    const current = input.current ? sanitizeScore(input.current) : null;
    return { prompt, current };
  })
  .handler(async ({ data }): Promise<FoldResult> => {
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) return { ok: false, error: "Grok isn't available here yet." };

    let res = await complete(apiKey, data.prompt, "grok-4.5", data.current);
    if (res.status === 400 || res.status === 404) {
      res = await complete(apiKey, data.prompt, "grok-4", data.current);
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
