import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DeepSeekClient, configuredDeepSeekModel, modelSupportsVision } from "../src/agent/deepseek.ts";
import { runAgentTurn } from "../src/agent/harness.ts";
import { ProjectStore } from "../src/store/project.ts";

const BOX_SCRIPT = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;

interface FakeServer {
  baseUrl: string;
  requests: Array<{ path: string; body: Record<string, unknown> }>;
  close(): Promise<void>;
}

function sseEvent(res: http.ServerResponse, payload: unknown): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}
function sseChunk(delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> {
  return { choices: [{ index: 0, delta, finish_reason: finish }] };
}

async function startFakeDeepSeek(): Promise<FakeServer> {
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: Record<string, unknown> = {};
      try {
        body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {
        body = {};
      }
      requests.push({ path: req.url ?? "", body });
      if (req.headers.authorization==="Bearer rejected-fixture") {
        res.writeHead(401);
        res.end(JSON.stringify({error:{message:"Invalid key rejected-fixture"}}));
        return;
      }
      if (req.url === "/api") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("ok");
        return;
      }
      if (req.url === "/v1/tools/search") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            results: [
              { title: "Search title", url: "https://example.com/a", snippet: "A snippet", summary: "A summary" },
            ],
          }),
        );
        return;
      }
      if (req.url === "/v1/tools/fetch") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ title: "Fetched page", content: "# Heading\nmarkdown body" }));
        return;
      }
      if (req.url === "/chat/completions") {
        const messages = (body.messages as Array<Record<string, unknown>>) ?? [];
        let lastUser = -1;
        for (let i = messages.length - 1; i >= 0; i--) {
          if (messages[i].role === "user") {
            lastUser = i;
            break;
          }
        }
        const userContent = messages[lastUser]?.content;
        const userText =
          typeof userContent === "string"
            ? userContent
            : Array.isArray(userContent)
              ? String((userContent[0] as Record<string, unknown>)?.text ?? "")
              : "";
        const after = lastUser >= 0 ? messages.slice(lastUser + 1) : [];
        const toolCount = after.filter((m) => m.role === "tool").length;
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
        if (userText.includes("PING")) {
          sseEvent(res, sseChunk({ content: "po" }));
          sseEvent(res, sseChunk({ content: "ng" }));
          sseEvent(res, sseChunk({}, "stop"));
          sseEvent(res, { choices: [], usage: { prompt_tokens: 12, completion_tokens: 2 } });
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }
        const toolStep = (name: string, args: unknown, step: number): void => {
          const argText = JSON.stringify(args);
          // split the function name and arguments across chunks to test accumulation
          sseEvent(res, sseChunk({ tool_calls: [{ index: 0, id: `call_${step}`, type: "function", function: { name: name.slice(0, 4), arguments: "" } }] }));
          sseEvent(res, sseChunk({ tool_calls: [{ index: 0, function: { name: name.slice(4), arguments: argText.slice(0, 17) } }] }));
          sseEvent(res, sseChunk({ tool_calls: [{ index: 0, function: { arguments: argText.slice(17) } }] }));
          sseEvent(res, sseChunk({}, "tool_calls"));
          res.write("data: [DONE]\n\n");
          res.end();
        };
        if (toolCount === 0) return toolStep("run_script", { name: "box", code: BOX_SCRIPT }, 1);
        if (toolCount === 1) return toolStep("edit_scene", { ops: [{ op: "place", objectId: "box", id: "box#1", at: [1.5, 2, 0] }] }, 2);
        if (toolCount === 2) return toolStep("submit_proposal", { summary: "Add a red box and place it." }, 3);
        sseEvent(res, sseChunk({ content: "Done — " }));
        sseEvent(res, sseChunk({ content: "the box is proposed." }));
        sseEvent(res, sseChunk({}, "stop"));
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close(): Promise<void> {
      return new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
    },
  };
}

test("DeepSeek defaults to the vision-capable model and flags text-only ones", () => {
  const saved = process.env.DEEPSEEK_MODEL;
  delete process.env.DEEPSEEK_MODEL;
  try {
    assert.equal(configuredDeepSeekModel(), "deepseek-flash");
    const client = new DeepSeekClient({ apiKey: "test-key" });
    assert.equal(client.model, "deepseek-flash");
    assert.equal(modelSupportsVision("deepseek-flash"), true);
    assert.equal(modelSupportsVision("deepseek-v4-flash-vision-exp"), true);
    assert.equal(modelSupportsVision("deepseek-v4-pro"), false);
    assert.equal(modelSupportsVision("deepseek-reasoner"), false);
    process.env.DEEPSEEK_MODEL = "deepseek-v4-pro";
    assert.equal(configuredDeepSeekModel(), "deepseek-v4-pro");
    assert.equal(modelSupportsVision(configuredDeepSeekModel()), false);
  } finally {
    if (saved === undefined) delete process.env.DEEPSEEK_MODEL;
    else process.env.DEEPSEEK_MODEL = saved;
  }
});

test("DeepSeek thin client: SSE streaming, split tool calls, search and fetch", async () => {
  const fake = await startFakeDeepSeek();
  try {
    // with no model configured, every call uses the latest Flash by default
    const savedEnv = process.env.DEEPSEEK_MODEL;
    delete process.env.DEEPSEEK_MODEL;
    try {
      const defaultClient = new DeepSeekClient({ apiKey: "test-key", baseUrl: fake.baseUrl });
      await defaultClient.chat([{ role: "user", content: "PING" }], []);
      const defaultReq = fake.requests.filter((r) => r.path === "/chat/completions").pop()!;
      assert.equal(defaultReq.body.model, "deepseek-flash");
    } finally {
      if (savedEnv !== undefined) process.env.DEEPSEEK_MODEL = savedEnv;
    }

    // base URL with /v1 suffix is normalised; model comes from options
    const client = new DeepSeekClient({ apiKey: "test-key", baseUrl: fake.baseUrl + "/v1", model: "test-model" });
    assert.equal(client.model, "test-model");
    const reply = await client.chat([{ role: "user", content: "PING" }], []);
    assert.equal(reply.usage?.prompt_tokens, 12);
    assert.ok(reply.requestBytes! > 0);
    assert.equal(reply.content, "pong");
    assert.equal(reply.toolCalls.length, 0);
    assert.equal(reply.finish, "stop");
    const chatReq = fake.requests.filter((r) => r.path === "/chat/completions").pop()!;
    assert.equal(chatReq.body.model, "test-model");
    assert.equal(chatReq.body.stream, true);

    // tool call name + arguments split over SSE chunks are reassembled
    const reply2 = await client.chat([{ role: "user", content: "build" }], []);
    assert.equal(reply2.toolCalls.length, 1);
    assert.equal(reply2.toolCalls[0].function.name, "run_script");
    assert.equal(JSON.parse(reply2.toolCalls[0].function.arguments).name, "box");

    const results = await client.search("bedroom", 2);
    assert.equal(results[0].title, "Search title");
    assert.deepEqual(fake.requests.find((r) => r.path === "/v1/tools/search")!.body, {
      query: "bedroom",
      count: 2,
      need_content: false,
    });
    const page = await client.fetchPage("https://example.com/a");
    assert.equal(page.title, "Fetched page");
    assert.match(page.content, /markdown body/);
    assert.deepEqual(fake.requests.find((r) => r.path === "/v1/tools/fetch")!.body, { url: "https://example.com/a" });
  } finally {
    await fake.close();
  }
});

test("DeepSeek thin harness: full fake-API turn builds a proposal with real streaming client", async () => {
  const fake = await startFakeDeepSeek();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ash-deepseek-test-"));
  const store = ProjectStore.open(dir, { createIfMissing: true, name: "fake-api" });
  try {
    const client = new DeepSeekClient({ apiKey: "test-key", baseUrl: fake.baseUrl, model: "test-model" });
    const res = await runAgentTurn({
      store,
      userText: "Make a box and place it at 1.5, 2 m.",
      client,
      webEnabled: true,
    });
    assert.equal(res.run.status, "ok", res.run.error);
    assert.equal(res.run.model, "test-model");
    assert.equal(res.run.backend, "deepseek-thin");
    assert.equal(res.answer, "Done — the box is proposed.");
    assert.ok(res.proposalId);
    assert.equal(res.run.toolCalls.length, 3);
    assert.equal(res.run.toolCalls[0].error, undefined, JSON.stringify(res.run.toolCalls[0]));
    assert.equal(res.run.toolCalls[1].error, undefined, JSON.stringify(res.run.toolCalls[1]));
    assert.equal(res.run.toolCalls[2].error, undefined, JSON.stringify(res.run.toolCalls[2]));
    const p = store.getProposal(res.proposalId!) as unknown as { status: string; changes: Array<{ kind: string; lock: { id: string } }> };
    assert.equal(p.status, "pending");
    assert.deepEqual(p.changes.map((c) => c.kind), ["add_object", "add_instance"]);
    assert.equal(p.changes[1].lock.id, "box#1");
    // the model received real tool schemas (including web tools) on every call
    const chatBodies = fake.requests.filter((r) => r.path === "/chat/completions").map((r) => r.body);
    assert.equal(chatBodies.length, 4);
    const toolNames = (chatBodies[0].tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
    for (const name of ["run_script", "render_view", "inspect_object", "edit_scene", "plan_tasks", "read_reference", "add_reference", "web_search", "web_fetch", "submit_proposal"]) {
      assert.ok(toolNames.includes(name), `tools include ${name}`);
    }
    // the system message carries the DSL reference and the web guidance
    const system = String((chatBodies[0].messages as Array<{ role: string; content: string }>)[0].content);
    assert.match(system, /OBJECT DSL REFERENCE/);
    assert.match(system, /web_search/);
  } finally {
    await fake.close();
  }
});

test("direct DeepSeek detects placeholders before sending and hides rejected keys",async()=>{
  const fake=await startFakeDeepSeek();
  try {
    for(const apiKey of ["DEEPSEEK_API_KEY","YOUR_API_KEY","$DEEPSEEK_API_KEY","<your DeepSeek API Key>"]) {
      const client=new DeepSeekClient({apiKey,baseUrl:fake.baseUrl});
      await assert.rejects(client.chat([],[]),/placeholder/);
    }
    assert.equal(fake.requests.length,0);
    const client=new DeepSeekClient({apiKey:"rejected-fixture",baseUrl:fake.baseUrl});
    for(const action of [()=>client.chat([],[]),()=>client.search("street",1)])
      await assert.rejects(action(),(e:Error)=>e.message.includes("401") && !e.message.includes("rejected-fixture"));
  } finally {await fake.close()}
});

test("the remaining Hybrid deadline interrupts an in-flight model request",async t=>{
  const server=http.createServer((_req,res)=>{
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    res.write(": still waiting\n\n");
  });
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>{server.closeAllConnections();server.close()});
  const address=server.address();
  assert(address && typeof address!=="string");
  const client=new DeepSeekClient({apiKey:"local-test-fixture",baseUrl:"http://127.0.0.1:"+address.port,totalMs:3000});
  await assert.rejects(client.chat([{role:"user",content:"test"}],[],100),/request time limit/);
});

test("player cancellation interrupts a streaming DeepSeek reply",async t=>{
  let ready!:()=>void;
  const clientReady=new Promise<void>(resolve=>{ready=resolve});
  const server=http.createServer((_req,res)=>{
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    res.write(": still waiting\n\n");
    ready();
  });
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>{server.closeAllConnections();server.close()});
  const address=server.address();
  assert(address && typeof address!=="string");
  const client=new DeepSeekClient({apiKey:"local-test-fixture",baseUrl:"http://127.0.0.1:"+address.port,totalMs:5000});
  const request=client.chat([{role:"user",content:"test"}],[]);
  await clientReady;
  client.cancel();
  await assert.rejects(request,e=>e instanceof Error && !/time limit/.test(e.message));
});
