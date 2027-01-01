// DeepSeek thin-harness client: streaming Chat Completions with tool calls,
// plus the DeepSeek Search / Fetch tools.

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ModelReply {
  content: string;
  toolCalls: ToolCall[];
  finish: string | null;
  requestBytes?: number;
  usage?: Record<string, number>;
}

export type ModelMessage = Record<string, unknown>;

export interface SearchItem {
  title?: string;
  url?: string;
  snippet?: string;
  summary?: string;
  date?: string;
  site_name?: string;
  [key: string]: unknown;
}

export interface ProviderDiagnostics {
  failure?:"idle"|"deadline"|"transport"|"provider"|"authorization"|"protocol";
  idleMs?:number;
  lastTool?:string;
  retries?:number;
  lastRetry?:string;
  providerCode?:string;
  limits?:Partial<Record<"primary"|"secondary",{usedPercent:number;resetsAt?:number;windowDurationMins?:number}>>;
}

export interface AgentClient {
  readonly diagnostics?:ProviderDiagnostics;
  readonly model: string;
  readonly backend: string;
  /** A stateful client owns a single native tool session per agent run. */
  readonly nativeTools?: boolean;
  readonly effort?: string;
  cancel?():void;
  close?():void;
  chat(messages: ModelMessage[], tools: unknown[], remainingMs?:number): Promise<ModelReply>;
  search?(query: string, count: number): Promise<SearchItem[]>;
  fetchPage?(url: string): Promise<{ title: string; content: string }>;
}

/**
 * DeepSeek's canonical model id for the latest Flash family (currently V4.1
 * Flash). Flash is the vision-capable model and is the default for every
 * model call Ash makes (chat completions); Search/Fetch tools take no model.
 */
export const DEFAULT_DEEPSEEK_MODEL = "deepseek-flash";

/** The DeepSeek model configured for this process (latest Flash by default). */
export function configuredDeepSeekModel(): string {
  const raw = (process.env.DEEPSEEK_MODEL ?? "").trim();
  if (!raw) return DEFAULT_DEEPSEEK_MODEL;
  const lower = raw.toLowerCase();
  if (lower === "flash" || lower === "latest" || lower === "latest-flash") return DEFAULT_DEEPSEEK_MODEL;
  return raw;
}

/**
 * DeepSeek vision (image input: uploaded references, render_view images) is
 * supported by the Flash family (`deepseek-flash` / legacy vision aliases).
 * Pro/reasoner/chat models are text-only and silently ignore image parts.
 */
export function modelSupportsVision(model: string): boolean {
  const m = model.toLowerCase();
  if (/(v4-pro|deepseek-pro|reasoner|deepseek-chat)/.test(m)) return false;
  return true;
}

export function webToolsEnabledFromEnv(): boolean {
  const value = (process.env.DEEPSEEK_WEB_TOOLS ?? "1").trim().toLowerCase();
  return !["0", "false", "off", "no"].includes(value);
}

export interface DeepSeekOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  /** Abort when the stream is silent for this long (default 5 minutes). */
  idleMs?: number;
  /** Overall request cap (default 20 minutes). */
  totalMs?: number;
}

export function deepSeekKeyProblem(value=process.env.DEEPSEEK_API_KEY):string|undefined {
  const key=value?.trim();
  if(!key)return "Set DEEPSEEK_API_KEY in the shell launching Ash, then restart the server.";
  if(/^(?:sk-)?(?:your[-_ ]?)?(?:deepseek[-_ ]?)?(?:api[-_ ]?)?key$/i.test(key.replace(/[<>"'${}]/g,"")) ||
    /^(?:bearer\s|\$|\*{3}|<)/i.test(key))
    return "DEEPSEEK_API_KEY looks like a placeholder or variable name. Export the actual API key without a Bearer prefix and restart Ash.";
}

export const deepSeekAuthError="DeepSeek rejected DEEPSEEK_API_KEY (401). Check the API key in the shell launching Ash and restart the server.";

function abortMessage(controller: AbortController, fallback: string): string {
  const reason: unknown = controller.signal.reason;
  if (reason instanceof Error && reason.message) return reason.message;
  if (typeof reason === "string" && reason) return reason;
  return fallback;
}

export class DeepSeekClient implements AgentClient {
  readonly model: string;
  readonly backend = "deepseek-thin";
  private readonly cancellation=new AbortController();
  cancel(){ this.cancellation.abort(); }
  private readonly apiKey: string;
  private readonly base: string;
  private readonly idleMs: number;
  private readonly totalMs: number;

  constructor(opts: DeepSeekOptions = {}) {
    this.apiKey = (opts.apiKey ?? process.env.DEEPSEEK_API_KEY ?? "").trim();
    let base = (opts.baseUrl ?? process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com").trim().replace(/\/+$/, "");
    if (base.endsWith("/v1")) base = base.slice(0, -3);
    this.base = base;
    this.model = (opts.model ?? "").trim() || configuredDeepSeekModel();
    this.idleMs = opts.idleMs ?? 5 * 60_000;
    this.totalMs = opts.totalMs ?? 20 * 60_000;
  }

  private async postJson(path: string, payload: unknown, timeoutMs = 60_000): Promise<unknown> {
    const problem=deepSeekKeyProblem(this.apiKey);
    if(problem)throw Error(problem);
    let res: Response;
    try {
      res = await fetch(this.base + path, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.any([this.cancellation.signal,AbortSignal.timeout(timeoutMs)]),
      });
    } catch (e) {
      if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
        throw new Error("DeepSeek did not finish responding. Try again.");
      }
      throw new Error("Could not reach DeepSeek. Check your connection and retry.");
    }
    if(res.status===401) {
      await res.body?.cancel().catch(()=>{});
      throw Error(deepSeekAuthError);
    }
    const raw = await res.text().catch(() => "");
    if (!res.ok) {
      let detail = "";
      try {
        const body = JSON.parse(raw) as { error?: { message?: string; code?: string } };
        detail = String(body.error?.message ?? body.error?.code ?? "");
      } catch {
        // ignore
      }
      throw new Error(`DeepSeek request failed (${res.status}).${detail ? " " + detail.slice(0, 200) : ""}`);
    }
    try {
      return JSON.parse(raw);
    } catch {
      throw new Error("DeepSeek returned an invalid response.");
    }
  }

  async chat(messages: ModelMessage[], tools: unknown[], remainingMs?:number): Promise<ModelReply> {
    const problem=deepSeekKeyProblem(this.apiKey);
    if(problem)throw Error(problem);
    const controller = new AbortController();
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const armIdle = (): void => {
      if (idleTimer !== undefined) clearTimeout(idleTimer);
      idleTimer = setTimeout(
        () => controller.abort(new Error("No DeepSeek activity for 5 minutes.")),
        this.idleMs,
      );
    };
    const totalTimer = setTimeout(
      () => controller.abort(new Error(remainingMs!==undefined && remainingMs<=this.totalMs
        ? "Ash reached the request time limit." : "DeepSeek reached the model call time limit.")),
      Math.min(this.totalMs,remainingMs??Infinity),
    );
    armIdle();

    try {
      let res: Response;
      const body = JSON.stringify({ model: this.model, messages, tools, stream: true });
      try {
        res = await fetch(this.base + "/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          },
          body,
          signal: AbortSignal.any([this.cancellation.signal,controller.signal]),
        });
      } catch (e) {
        if (controller.signal.aborted) throw new Error(abortMessage(controller, "DeepSeek request timed out."));
        throw new Error("Could not reach DeepSeek. Check your connection and retry.");
      }
      if(res.status===401) {
        await res.body?.cancel().catch(()=>{});
        throw Error(deepSeekAuthError);
      }
      if (!res.ok) {
        const raw = await res.text().catch(() => "");
        let detail = "";
        try {
          const body = JSON.parse(raw) as { error?: { message?: string; code?: string } };
          detail = String(body.error?.message ?? body.error?.code ?? "");
        } catch {
          // ignore
        }
        throw new Error(`DeepSeek request failed (${res.status}).${detail ? " " + detail.slice(0, 200) : ""}`);
      }
      if (!res.body) throw new Error("DeepSeek returned an empty stream.");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const content: string[] = [];
      const toolCalls = new Map<number, ToolCall>();
      let finish: string | null = null;
      let usage: Record<string, number> | undefined;
      let buffer = "";
      let done = false;

      const handleLine = (rawLine: string): void => {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) return;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          done = true;
          return;
        }
        let chunk: Record<string, unknown>;
        try {
          chunk = JSON.parse(data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (chunk.usage && typeof chunk.usage === "object") {
          usage = Object.fromEntries(Object.entries(chunk.usage).filter(([, value]) => typeof value === "number"));
        }
        const choices = Array.isArray(chunk.choices) ? (chunk.choices as Array<Record<string, unknown>>) : [];
        if (choices.length === 0) return;
        const choice = choices[0];
        const delta = (choice.delta ?? {}) as Record<string, unknown>;
        if (typeof delta.content === "string") content.push(delta.content);
        const parts = delta.tool_calls;
        if (Array.isArray(parts)) {
          for (const partRaw of parts) {
            if (typeof partRaw !== "object" || partRaw === null) continue;
            const part = partRaw as Record<string, unknown>;
            const index = typeof part.index === "number" ? part.index : 0;
            let entry = toolCalls.get(index);
            if (!entry) {
              entry = { id: "", type: "function", function: { name: "", arguments: "" } };
              toolCalls.set(index, entry);
            }
            if (typeof part.id === "string" && part.id) entry.id = part.id;
            const fn = (part.function ?? {}) as Record<string, unknown>;
            if (typeof fn.name === "string") entry.function.name += fn.name;
            if (typeof fn.arguments === "string") entry.function.arguments += fn.arguments;
          }
        }
        if (typeof choice.finish_reason === "string") finish = choice.finish_reason;
      };

      while (!done) {
        let read: ReadableStreamReadResult<Uint8Array>;
        try {
          read = await reader.read();
        } catch (e) {
          if (controller.signal.aborted) throw new Error(abortMessage(controller, "DeepSeek request timed out."));
          throw new Error("Could not finish DeepSeek response. Check your connection and retry.");
        }
        armIdle();
        if (read.done) break;
        buffer += decoder.decode(read.value, { stream: true });
        let nl = buffer.indexOf("\n");
        while (nl >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          handleLine(line);
          if (done) break;
          nl = buffer.indexOf("\n");
        }
      }
      if (!done && buffer.trim()) handleLine(buffer);

      if (finish === "length") {
        throw new OutputLengthError("DeepSeek's reply hit its output-length limit. Retry in smaller parts.", {
          requestBytes:Buffer.byteLength(body),usage
        });
      }
      if (finish === "content_filter") throw new Error("DeepSeek could not complete this request.");
      if (finish === "insufficient_system_resource" || finish === "aborted") {
        throw new Error("DeepSeek could not finish. Check your connection and account and retry.");
      }
      return {
        content: content.join(""),
        requestBytes: Buffer.byteLength(body),
        ...(usage ? { usage } : {}),
        toolCalls: [...toolCalls.keys()].sort((a, b) => a - b).map((k) => toolCalls.get(k)!),
        finish,
      };
    } finally {
      if (idleTimer !== undefined) clearTimeout(idleTimer);
      clearTimeout(totalTimer);
    }
  }

  async search(query: string, count: number): Promise<SearchItem[]> {
    const data = await this.postJson("/v1/tools/search", { query, count, need_content: false });
    const results = (data as { results?: unknown }).results;
    if (!Array.isArray(results)) throw new Error("DeepSeek search returned an invalid response.");
    return results as SearchItem[];
  }

  async fetchPage(url: string): Promise<{ title: string; content: string }> {
    const data = await this.postJson("/v1/tools/fetch", { url });
    if (typeof data !== "object" || data === null) throw new Error("DeepSeek fetch returned an invalid response.");
    const rec = data as Record<string, unknown>;
    return {
      title: typeof rec.title === "string" ? rec.title : "",
      content: typeof rec.content === "string" ? rec.content : "",
    };
  }
}

export class OutputLengthError extends Error {
  readonly metrics?: Pick<ModelReply,"requestBytes"|"usage">;
  constructor(message:string,metrics?:Pick<ModelReply,"requestBytes"|"usage">) {
    super(message);
    this.metrics = metrics;
  }
}
