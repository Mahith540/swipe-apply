// Free drafting through Groq's OpenAI-compatible chat API (console.groq.com: free tier, no card).
// Free limits are per model and Groq retires models now and then, so a draft tries each model in turn and
// moves on when one is busy (429), retired or unknown (400/404), or down (5xx).

export const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

/** Best writer first. GROQ_MODEL (a secret) goes in front when set. */
export const GROQ_MODELS = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'];

/** A model that hasn't answered by now is stuck: move on while the student is still waiting. */
const TIMEOUT_MS = 25_000;

export class DraftError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Reasoning models can put their thinking in the text; drafts keep only the answer. */
export const cleanDraft = (text: string) => text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

export async function groqDraft(
  apiKey: string,
  system: string,
  user: string,
  opts: { models?: string[]; fetcher?: Fetch } = {},
): Promise<{ text: string; model: string }> {
  const models = [...new Set(opts.models ?? GROQ_MODELS)];
  const fetcher = opts.fetcher ?? fetch;
  let busy = false;
  for (const model of models) {
    let res: Response;
    try {
      res = await fetcher(GROQ_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0.7,
          max_completion_tokens: 4096,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });
    } catch (e) {
      console.warn(`groq ${model}: ${(e as Error).name}`);
      continue; // too slow or unreachable: next model
    }
    if (res.status === 401 || res.status === 403) throw new DraftError('bad GROQ_API_KEY', 401);
    if (!res.ok) {
      if (res.status === 429) busy = true;
      console.warn(`groq ${model}: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
      continue; // busy, retired or down: next model
    }
    const data = await res.json();
    const text = cleanDraft(String(data?.choices?.[0]?.message?.content ?? ''));
    if (text) return { text, model };
  }
  throw new DraftError(busy ? 'busy' : 'no model answered', busy ? 429 : 502);
}
