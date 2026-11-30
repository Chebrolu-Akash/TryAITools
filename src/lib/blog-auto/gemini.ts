// SERVER ONLY. Google Gemini for blog automation: free tier, Flash-Lite and Flash text models only, no paid fallback.
// The key is the Worker secret BLOG_GEMINI_API_KEY from its OWN Google AI Studio project without billing (separate from
// the AI News key, so the two never share a quota). Raw HTTP to generateContent, as src/lib/news/summarize.ts does.
//
// Quota protection:
//   - only gemini-<version>-flash and -flash-lite names are accepted (anything else falls back to the default);
//   - at most `maxCalls` calls per client (one client per run invocation) and at least `minIntervalMs` between calls;
//   - 429 (rate limit or daily quota), 400/401/403/404 (key, model or request problem): `stop` is set and NO further
//     call is made by this client; the run ends as failed: quota/config and nothing retries until the next slot;
//   - a 5xx or network error is retried once after 2 s, then reported (transient, the run may resume later).

export const DEFAULT_BLOG_MODEL = "gemini-3.5-flash-lite";
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
// Free-tier text models only: Flash-Lite (topic pick; default) and Flash (writer and editor, owner-approved 2026-11-30).
// Pro, image, TTS and preview models are refused and fall back to the default.
const FREE_TEXT = /^gemini-\d+(\.\d+)?-flash(-lite)?$/;

export const pickModel = (m: unknown) =>
  typeof m === "string" && FREE_TEXT.test(m.trim()) ? m.trim() : DEFAULT_BLOG_MODEL;
/** Spacing between calls: Flash's free tier allows 5 requests per minute (AI Studio, 2026-11-26), Flash-Lite 15. */
export const intervalFor = (model: string) => (/-lite$/.test(model) ? 5_000 : 13_000);

export type Usage = { inputTokens: number; outputTokens: number };
export type GeminiFailure = {
  ok: false;
  /** quota: Google 429. limit: our own call cap. config: bad key, model or request. transient: 5xx/network.
   * refusal: blocked. invalid: bad JSON. Only `quota` blocks new runs for the rest of the Pacific day. */
  kind: "quota" | "limit" | "config" | "transient" | "refusal" | "invalid";
  message: string;
  /** No more calls from this run. */
  stop: boolean;
};
export type GeminiResult<T> = { ok: true; data: T; usage: Usage } | GeminiFailure;

export type GeminiOptions = {
  apiKey: string;
  model?: string;
  fetch?: typeof fetch;
  maxCalls?: number;
  minIntervalMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Used for the one retry when the model answers 5xx (overloaded), e.g. gemini-3.6-flash for gemini-3.8-flash. */
  fallbackModel?: string;
  /** Streamed answers: give up when nothing arrives for this long (default STREAM_IDLE_MS). */
  streamIdleMs?: number;
};

export type Gemini = ReturnType<typeof createGemini>;

/**
 * Whole-request time limit. Flash answers are streamed (see `streams`): a long article keeps arriving in pieces, so the
 * limit is generous, and a stream that stops sending for STREAM_IDLE_MS is abandoned instead. Flash-Lite answers are short.
 */
export const timeoutFor = (model: string) => (/-lite$/.test(model) ? 60_000 : 480_000);
/** A streamed answer that sends nothing for this long is abandoned (overloaded or stuck). */
export const STREAM_IDLE_MS = 90_000;
/** Flash (writer/editor) answers are streamed (server-sent events); Flash-Lite answers are fetched whole. */
export const streams = (model: string) => !/-lite$/.test(model);

export function createGemini(opts: GeminiOptions) {
  const model = pickModel(opts.model);
  const doFetch = opts.fetch ?? ((i: RequestInfo | URL, init?: RequestInit) => fetch(i, init));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxCalls = opts.maxCalls ?? 6;
  const minInterval = opts.minIntervalMs ?? intervalFor(model);
  const timeout = opts.timeoutMs ?? timeoutFor(model);
  const stream = streams(model);
  const urlFor = (m: string) =>
    `${API_BASE}/${encodeURIComponent(m)}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
  const url = urlFor(model);
  const fallback = opts.fallbackModel ? pickModel(opts.fallbackModel) : null;
  const fallbackUrl = fallback && fallback !== model ? urlFor(fallback) : null;
  let calls = 0;
  let lastAt = 0;
  let stopped: GeminiFailure | null = null;
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };

  async function post(body: unknown): Promise<Response | GeminiFailure> {
    let last: GeminiFailure | null = null;
    let target = url;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await sleep(2_000);
      const wait = lastAt + minInterval - Date.now();
      if (lastAt && wait > 0) await sleep(wait);
      lastAt = Date.now();
      calls++;
      let res: Response;
      try {
        res = await doFetch(target, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": opts.apiKey },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeout),
        });
      } catch (e) {
        last = { ok: false, kind: "transient", message: `network: ${errText(e)}`, stop: false };
        // A timeout is not retried at once: another long wait would spend quota for nothing.
        if (
          calls >= maxCalls ||
          /timeout|abort/i.test((e as { name?: string })?.name ?? "") ||
          /timed? ?out/i.test(errText(e))
        )
          break;
        continue;
      }
      if (res.ok) return res;
      const detail = await errorDetail(res);
      if (res.status === 429)
        return {
          ok: false,
          kind: "quota",
          message: `Gemini 429 ${detail} (free-tier quota)`,
          stop: true,
        };
      if ([400, 401, 403, 404].includes(res.status))
        return { ok: false, kind: "config", message: `Gemini ${res.status} ${detail}`, stop: true };
      last = {
        ok: false,
        kind: "transient",
        message: `Gemini ${res.status} ${detail}`,
        stop: false,
      };
      if (res.status < 500 || calls >= maxCalls) break;
      // Overloaded (5xx): the one retry goes to the fallback model when there is one.
      if (fallbackUrl) target = fallbackUrl;
    }
    return last!;
  }

  return {
    model,
    usage,
    get calls() {
      return calls;
    },
    /** One structured call. `schema` is a JSON schema; `parse` validates the answer. */
    async json<T>(
      system: string,
      user: string,
      schema: unknown,
      parse: (v: unknown) => T | null,
    ): Promise<GeminiResult<T>> {
      if (stopped) return stopped;
      if (calls >= maxCalls)
        return (stopped = {
          ok: false,
          kind: "limit",
          message: `call cap reached (${maxCalls} per run)`,
          stop: true,
        });
      const res = await post({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          maxOutputTokens: 16_384,
          ...(/^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
        },
      });
      if (!(res instanceof Response)) {
        if (res.stop) stopped = res;
        return res;
      }
      let body: GenerateResponse;
      try {
        body = stream
          ? await readStream(res, opts.streamIdleMs ?? STREAM_IDLE_MS)
          : ((await res.json()) as GenerateResponse);
      } catch (e) {
        return stream
          ? { ok: false, kind: "transient", message: `stream: ${errText(e)}`, stop: false }
          : { ok: false, kind: "invalid", message: "response was not JSON", stop: false };
      }
      const u = body.usageMetadata ?? {};
      usage.inputTokens += u.promptTokenCount ?? 0;
      usage.outputTokens += (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
      const c = body.candidates?.[0];
      if (body.promptFeedback?.blockReason || (c?.finishReason && c.finishReason !== "STOP"))
        return {
          ok: false,
          kind: "refusal",
          message: `blocked: ${body.promptFeedback?.blockReason ?? c?.finishReason}`,
          stop: false,
        };
      const text = (c?.content?.parts ?? [])
        .filter((p) => !p.thought)
        .map((p) => p.text ?? "")
        .join("");
      let parsed: T | null = null;
      try {
        parsed = parse(JSON.parse(text));
      } catch {
        parsed = null;
      }
      if (parsed === null)
        return {
          ok: false,
          kind: "invalid",
          message: "answer did not match the schema",
          stop: false,
        };
      return { ok: true, data: parsed, usage: { ...usage } };
    },
  };
}

type GenerateResponse = {
  promptFeedback?: { blockReason?: string };
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
};

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

async function errorDetail(res: Response): Promise<string> {
  try {
    const b = (await res.json()) as { error?: { status?: string; message?: string } };
    return `${b.error?.status ?? ""} ${b.error?.message ?? ""}`.trim().slice(0, 200);
  } catch {
    return res.statusText.slice(0, 100);
  }
}

/**
 * Reads a streamed answer (server-sent events, one GenerateContentResponse per `data:` line) into one response: the
 * text parts in order, the last finish reason and usage, any block reason. Throws when the stream ends without a
 * finish reason or sends nothing for `idleMs`.
 */
export async function readStream(res: Response, idleMs: number): Promise<GenerateResponse> {
  const reader = res.body?.getReader();
  if (!reader) throw new Error("empty stream");
  const decoder = new TextDecoder();
  const parts: { text?: string; thought?: boolean }[] = [];
  const out: GenerateResponse = {};
  let finishReason: string | undefined;
  let buffer = "";
  const take = (line: string) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    const chunk = JSON.parse(data) as GenerateResponse;
    const c = chunk.candidates?.[0];
    parts.push(...(c?.content?.parts ?? []));
    if (c?.finishReason) finishReason = c.finishReason;
    if (chunk.usageMetadata) out.usageMetadata = chunk.usageMetadata;
    if (chunk.promptFeedback?.blockReason) out.promptFeedback = chunk.promptFeedback;
  };
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const idle = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`no data for ${Math.round(idleMs / 1000)} s`)),
        idleMs,
      );
    });
    let step: ReadableStreamReadResult<Uint8Array>;
    try {
      step = await Promise.race([reader.read(), idle]);
    } catch (e) {
      await reader.cancel().catch(() => {});
      throw e;
    } finally {
      clearTimeout(timer);
    }
    if (step.done) break;
    buffer += decoder.decode(step.value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    lines.forEach(take);
  }
  take(buffer);
  if (!finishReason && !out.promptFeedback)
    throw new Error("stream ended before the answer was complete");
  out.candidates = [{ ...(finishReason ? { finishReason } : {}), content: { parts } }];
  return out;
}
