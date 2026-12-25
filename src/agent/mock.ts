// A deterministic scripted client for tests and keyless demos: it "plays" an
// agent building a 4 m × 3 m bedroom with a bed from a layout request.

import type { AgentClient, ModelMessage, ModelReply, SearchItem } from "./deepseek.ts";

export const MOCK_BEDROOM_SCRIPT = `// 4 m × 3 m cutaway bedroom at DENSITY vox/m
const W = Math.round(4 * DENSITY);
const D = Math.round(3 * DENSITY);
const H = Math.round(2.5 * DENSITY);
const T = Math.max(1, Math.round(0.15 * DENSITY));
const s = stack({ w: W, d: D, h: H });
const floors = ["#4a3220", "#5e4129", "#725033", "#83603d", "#946f49"];
const walls = ["#2f5259", "#385f67", "#437078", "#4f7f88"];
const trim = ["#6b4a29", "#8a6438", "#a37c4d", "#c9a271"];
function pick(p, t) {
  return p[Math.round(Math.max(0, Math.min(1, t)) * (p.length - 1))];
}
// plank floor
for (let z = 0; z < T; z++) {
  for (let y = 0; y < D; y++) {
    for (let x = 0; x < W; x++) {
      const band = Math.floor(y / 4);
      const n = noise2D(x * 0.25, band * 3.7);
      let c = pick(floors, 0.3 + 0.4 * n + 0.08 * (y % 2));
      if (y % 4 === 0) c = floors[0];
      s.set(x, y, z, c);
    }
  }
}
// walls: back (north, y 0..T-1) and left (west, x 0..T-1)
for (let z = T; z < H; z++) {
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < W; x++) s.set(x, y, z, pick(walls, 0.35 + 0.3 * (noise2D(x * 0.3, z * 0.6) - 0.5)));
  }
  for (let x = 0; x < T; x++) {
    for (let y = 0; y < D; y++) s.set(x, y, z, pick(walls, 0.35 + 0.3 * (noise2D(y * 0.3, z * 0.6) - 0.5)));
  }
}
// wainscot and chair rail
const wainTop = Math.min(H - 1, T + Math.round(0.9 * DENSITY));
for (let z = T; z < wainTop; z++) {
  for (let y = 0; y < T; y++) for (let x = 0; x < W; x++) s.set(x, y, z, pick(trim, 0.45 + 0.15 * (noise2D(x * 0.5, z * 0.8) - 0.5)));
  for (let x = 0; x < T; x++) for (let y = 0; y < D; y++) s.set(x, y, z, pick(trim, 0.45 + 0.15 * (noise2D(y * 0.5, z * 0.8) - 0.5)));
}
for (let y = 0; y < T; y++) for (let x = 0; x < W; x++) s.set(x, y, wainTop, pick(trim, 0.85));
for (let x = 0; x < T; x++) for (let y = 0; y < D; y++) s.set(x, y, wainTop, pick(trim, 0.85));
// window on the back wall (a real opening through the wall)
const wx0 = Math.round(0.7 * DENSITY);
const wx1 = Math.round(1.7 * DENSITY);
const wz0 = wainTop + Math.round(0.15 * DENSITY);
const wz1 = Math.min(H - 2, wz0 + Math.round(1.0 * DENSITY));
for (let z = wz0; z <= wz1; z++) {
  for (let x = wx0; x <= wx1; x++) {
    for (let y = 0; y < T; y++) s.clear(x, y, z);
    s.set(x, 0, z, pick(["#5d95b2", "#71a8c2", "#8abdd2", "#cfe9ef"], (z - wz0) / Math.max(1, wz1 - wz0)));
  }
}
for (let z = wz0 - 1; z <= wz1 + 1; z++) {
  for (let x = wx0 - 1; x <= wx1 + 1; x++) {
    if (x === wx0 - 1 || x === wx1 + 1 || z === wz0 - 1 || z === wz1 + 1) s.set(x, T - 1, z, trim[0]);
  }
}
for (let z = wz0; z <= wz1; z++) s.set(Math.round((wx0 + wx1) / 2), T - 1, z, trim[1]);
return s;
`;

export const MOCK_BED_SCRIPT = `// 2 m × 1.5 m double bed at DENSITY vox/m
const W = Math.round(2 * DENSITY);
const D = Math.round(1.5 * DENSITY);
const H = Math.round(0.5 * DENSITY);
const s = stack({ w: W, d: D, h: H });
const frame = ["#3d2814", "#4f341b", "#624123", "#77512c"];
const blanket = ["#7a2f35", "#8f3a3e", "#a84a4d", "#c1625c"];
function pick(p, t) {
  return p[Math.round(Math.max(0, Math.min(1, t)) * (p.length - 1))];
}
const frameH = Math.max(1, Math.round(0.15 * DENSITY));
const mattressH = Math.max(1, Math.round(0.18 * DENSITY));
for (let y = 0; y < D; y++) {
  for (let x = 0; x < W; x++) {
    for (let z = 0; z < frameH; z++) s.set(x, y, z, pick(frame, 0.35 + 0.25 * noise2D(x * 0.3, y * 0.3)));
    for (let z = frameH; z < Math.min(H, frameH + mattressH); z++) s.set(x, y, z, "#e8dcc4");
  }
}
// blanket over the south two thirds
const by0 = Math.round(D * 0.3);
for (let y = by0; y < D; y++) {
  for (let x = 0; x < W; x++) {
    for (let z = frameH + mattressH; z < Math.min(H, frameH + mattressH + Math.max(1, Math.round(0.06 * DENSITY))); z++) {
      s.set(x, y, z, pick(blanket, 0.35 + 0.45 * noise2D(x * 0.4, y * 0.5)));
    }
  }
}
// pillows at the north end
const py0 = Math.round(D * 0.04);
const py1 = Math.max(py0 + 1, Math.round(D * 0.24));
const px0 = Math.round(W * 0.08);
const px1 = Math.round(W * 0.92);
const pillowBase = Math.min(H - 1, frameH + mattressH);
for (let y = py0; y <= py1; y++) {
  for (let x = px0; x <= px1; x++) {
    s.set(x, y, pillowBase, "#f4f0e6");
    if (pillowBase + 1 < H) s.set(x, y, pillowBase + 1, "#f4f0e6");
  }
}
return s;
`;

const MOCK_BEDROOM_PARTS = [
  { id: "room:bedroom", kind: "room", label: "Bedroom", boxes: [[4, 4, 3, 79, 59, 49]] },
  { id: "wall:north", kind: "wall", label: "North wall", parentId: "room:bedroom", boxes: [[0, 0, 0, 79, 2, 49]] },
  { id: "wall:west", kind: "wall", label: "West wall", parentId: "room:bedroom", boxes: [[0, 0, 0, 2, 59, 49]] },
  { id: "window:north", kind: "window", label: "North window", parentId: "room:bedroom", boxes: [[14, 0, 24, 34, 2, 44]] },
];

const MOCK_BED_PARTS = [{ id: "bed:main", kind: "furniture", label: "Double bed", boxes: [[0, 0, 0, 39, 29, 8]] }];

export class MockDeepSeekClient implements AgentClient {
  readonly model = "mock-apartment";
  readonly backend = "mock";

  async chat(messages: ModelMessage[], _tools: unknown[]): Promise<ModelReply> {
    let lastUser = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        lastUser = i;
        break;
      }
    }
    const after = lastUser >= 0 ? messages.slice(lastUser + 1) : messages;
    const toolCount = after.filter((m) => m.role === "tool").length;
    const lastUserContent = lastUser >= 0 ? messages[lastUser].content : "";
    const userText =
      typeof lastUserContent === "string"
        ? lastUserContent
        : Array.isArray(lastUserContent)
          ? lastUserContent
              .filter((part) => typeof part === "object" && part !== null && (part as Record<string, unknown>).type === "text")
              .map((part) => String((part as Record<string, unknown>).text ?? ""))
              .join("\n")
          : "";
    const systemText = typeof messages[0]?.content === "string" ? messages[0].content : "";
    if (toolCount === 0 && systemText.includes("OBJECT EDIT TAB MODE")) {
      return {
        content:
          "The scripted demo backend cannot edit object candidates — run with DeepSeek for real object edits.",
        toolCalls: [],
        finish: "stop",
      };
    }
    if (toolCount === 0 && /USER COMMENT ON PENDING PLAN/.test(userText)) {
      return {
        content:
          "Thanks for the plan feedback. (The scripted demo backend cannot actually revise plans — run with DeepSeek to have it revised.)",
        toolCalls: [],
        finish: "stop",
      };
    }
    if (toolCount === 0 && /REVIEW COMMENT ON PENDING PROPOSAL/.test(userText)) {
      return {
        content:
          "Thanks for the review comment. (The scripted demo backend cannot actually revise a proposal — run with DeepSeek to have it revised.)",
        toolCalls: [],
        finish: "stop",
      };
    }
    if (toolCount === 0 && /SELECTION GROUPS/.test(userText)) {
      return {
        content:
          "I see the selected item(s) in this message. (The scripted demo backend does not inspect selections further — run with DeepSeek for real reasoning.)",
        toolCalls: [],
        finish: "stop",
      };
    }
    const call = (name: string, args: unknown): ModelReply => ({
      content: "",
      toolCalls: [
        {
          id: `call_${toolCount}_${name}`,
          type: "function",
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
      finish: "tool_calls",
    });
    switch (toolCount) {
      case 0:
        return call("run_script", { name: "bedroom", code: MOCK_BEDROOM_SCRIPT, seed: 1 });
      case 1:
        return call("run_script", { name: "bed", code: MOCK_BED_SCRIPT, seed: 2 });
      case 2:
        return call("annotate_parts", { objectId: "bedroom", parts: MOCK_BEDROOM_PARTS });
      case 3:
        return call("annotate_parts", { objectId: "bed", parts: MOCK_BED_PARTS });
      case 4:
        return call("edit_scene", {
          ops: [
            { op: "place", objectId: "bedroom", id: "bedroom", at: [0, 0, 0], anchor: "origin" },
            { op: "place", objectId: "bed", id: "bed", at: [2.1, 1.1, 0.15], yaw: 0 },
          ],
        });
      case 5:
        return call("render_view", { of: "draft", view: "iso", size: [480, 360] });
      case 6:
        return call("submit_proposal", {
          summary: "Builds a 4 m × 3 m cutaway bedroom at 20 voxels/m with a window and places a 2 m × 1.5 m double bed.",
        });
      default:
        return {
          content:
            "I built the 4 m × 3 m bedroom (80 × 60 × 50 voxels at 20 vox/m) and placed the double bed. The proposal is ready for review — accept the changes to add them to the apartment.",
          toolCalls: [],
          finish: "stop",
        };
    }
  }

  async search(query: string, count: number): Promise<SearchItem[]> {
    return [
      { title: "Mock reference", url: "https://example.com/reference", snippet: `Mock search result for: ${query}` },
    ].slice(0, Math.max(1, count));
  }

  async fetchPage(url: string): Promise<{ title: string; content: string }> {
    return { title: "Mock page", content: `Mock page content for ${url}` };
  }
}
