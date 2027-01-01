import { CAMERA_PRESET_NAMES } from "../core/camera.ts";
import { shapes, intents } from "./annotations.ts";
import { artifactSummaryLimit } from "./workspace.ts";
// Tool schemas offered to the model, plus the DeepSeek web tools.

import type { AgentClient, SearchItem } from "./deepseek.ts";
import type { ToolResult } from "./session.ts";

export interface OpenAITool {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

const SEARCH_LIMIT = 12000;
const FETCH_LIMIT = 12000;

function fn(name: string, description: string, parameters: Record<string, unknown>): OpenAITool {
  return { type: "function", function: { name, description, parameters } };
}

export function buildToolSchemas(webEnabled: boolean, planningOnly = false): OpenAITool[] {
  const vector = { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 };
  const target = { oneOf: [{ type: "string", minLength: 1 }, vector] };
  const checks = {
    support: { type: "boolean", description: "Flag elevated placements without bottom contact. Opt in for grounded objects." },
    groundZ: { type: "number", description: "Ground plane in metres for support checks, default 0." },
    clearance: { type: "number", minimum: 0, description: "Optional minimum XY bounding-box gap in metres for placements overlapping vertically." },
    offset: { type: "integer", minimum: 0 },
  };
  const tools: OpenAITool[] = [
    fn("remember_instruction",
      "Suggest an explicit standing design instruction for future edits. Quote only the durable clause verbatim from the current user message. Never infer a preference from a temporary edit, example, plan, reference or previous message. Set replaceId only for an explicit supersession in the same scope. Pending until the player confirms in Instructions. Never claim it is saved.", {
        type:"object", additionalProperties:false, required:["quote","scope"], properties:{
          quote:{type:"string",maxLength:360},
          scope:{type:"string",description:"project, model:<existing object ID> or group:<existing group ID>"},
          replaceId:{type:"string"},
        },
      }),
    fn("read_history","Retrieve up to six earlier messages in this chat if a follow-up needs them. Offset counts messages backwards from the start of this turn.", {
      type:"object", additionalProperties:false, properties:{ offset:{type:"integer",minimum:0} },
    }),
    fn("scene_lighting","List fixtures by model, classify shared emitter regions or adjust a lighting preview. List with includeUnmatched for discovery, objectId for local details and sampled light escape at 0.5 m for the first placement (down is straight down, lower/upper are fractions of rays in each hemisphere with shadows). Classify replaces anchors of those models with named parts or inclusive local voxel boxes (one per bulb), or excludes a model. Adjust on/power by all, model or instance IDs. Preview only.", {
      type:"object",additionalProperties:false,required:["action"],properties:{
        action:{type:"string",enum:["list","classify","adjust"]},
        includeUnmatched:{type:"boolean"},offset:{type:"integer",minimum:0},
        objectId:{type:"string"},instanceIds:{type:"array",items:{type:"string"}},all:{type:"boolean"},
        on:{type:"boolean"},power:{type:"number",minimum:0,maximum:3},
        sky:{type:"number",minimum:0,maximum:1.5},sun:{type:"number",minimum:0,maximum:1.5},
        azimuth:{type:"number",minimum:0,maximum:360},elevation:{type:"number",minimum:5,maximum:90},
        shadows:{type:"boolean"},haze:{type:"number",minimum:0,maximum:1},
        bounce:{type:"number",minimum:0,maximum:2,description:"Indirect lamp fill within annotated room volumes. 1 is normal, 0 disables."},
        ceilings:{type:"boolean",description:"Fill missing ceilings over indoor Walk/Fly cameras. Display only."},
        environment:{type:"object",additionalProperties:false,
          description:"World sky. Hour sets fill, sun angle and strength, and haze before explicit overrides. Keep lamps independent. Clouds control coverage. Colours use #RRGGBB.",
          properties:{
            hour:{type:"number",minimum:0,maximum:24},visible:{type:"boolean"},
            clouds:{type:"number",minimum:0,maximum:1},cloudOpacity:{type:"number",minimum:0,maximum:1},
            cloudScale:{type:"number",minimum:.25,maximum:4},stars:{type:"number",minimum:0,maximum:1},
            seed:{type:"integer",minimum:0,maximum:65535},zenith:{type:"string"},horizon:{type:"string"},
          }},

        rules:{type:"array",maxItems:32,items:{type:"object",additionalProperties:false,required:["objectId"],properties:{
          objectId:{type:"string"},exclude:{type:"boolean"},parts:{type:"array",items:{type:"string"}},
          boxes:{type:"array",items:{type:"array",minItems:6,maxItems:6,items:{type:"integer",minimum:0}}},
        }}},
      },
    }),
    fn("validate_scene", "Compare draft to accepted geometry. Find duplicate placements and actual occupied voxel intersections. Advisory findings are introduced, existing or resolved. Use nextOffset to page.", {
      type: "object", additionalProperties: false,
      properties: { ...checks, scope: { type: "string", enum: ["changes", "targets", "scene"], description: "Default changes. For verification use targets plus models, instanceIds or groupId. Includes neighbours and protected volumes. scene checks everything." },
        models:{type:"array",items:{type:"string"}},instanceIds:{type:"array",items:{type:"string"}},groupId:{type:"string"},
        sinceRevision:{type:"integer",minimum:1,description:"Compare to this earlier revision, e.g. plan start. Defaults to current accepted world."} },
    }),
    fn("measure", "Measure a draft instance's axis-aligned bounds and size, or the shortest gap between two instance boxes or points [x,y,z] in metres. A zero gap does not prove a voxel collision.", {
      type: "object", additionalProperties: false, required: ["a"], properties: { a: target, b: target },
    }),
    fn("profile", "Cut an axis-aligned line through draft voxels in metres. Change one coordinate. Returns ascending runs {lo,hi,length,ids} along that axis. Instance ids empty for air, multiple for overlap. Max 128 runs. For repeated cuts use scene.profile(from,to,modelIds?) in calculate.", {
      type:"object",additionalProperties:false,required:["from","to"],
      properties:{from:vector,to:vector,modelIds:{type:"array",minItems:1,maxItems:64,items:{type:"string"}}},
    }),
    fn("probe", "Cast a ray in the draft to the first opaque voxel. Origin, maxDistance, returned position and distance use metres. Direction is normalized. For ground use [0,0,-1].", {
      type: "object", additionalProperties: false, required: ["origin", "direction", "maxDistance"],
      properties: { origin: vector, direction: vector, maxDistance: { type: "number", exclusiveMinimum: 0 } },
    }),
    fn("organize_scene", "Propose named regions or collections only when useful. Upsert replaces each supplied definition. Region bounds in metres include fully contained placements. Collections follow ids and include child collections. Parent must share the kind. Remove deletes only the named groups.", {
      type: "object", additionalProperties: false, properties: {
        promote: { type:"array", maxItems:24, description:"Stage candidates as new groups. Regions freeze in world space and nest in containing regions. Collections follow placements.", items:{
          type:"object", additionalProperties:false, required:["candidateId","id"], properties:{
            candidateId:{type:"string"}, id:{type:"string",pattern:"^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$"},
            label:{type:"string",maxLength:100}, purpose:{type:"string",maxLength:300},
          },
        } },
        upsert: { type: "array", maxItems: 24, items: {
          type: "object", additionalProperties: false, required: ["id","kind","label"],
          properties: {
            id: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$" },
            kind: { type: "string", enum: ["region","collection"] }, label: { type: "string", maxLength: 100 },
            purpose: { type: "string", maxLength: 300 }, parentId: { type: "string" },
            bounds: { type: "object", required: ["min","max"], properties: { min: vector, max: vector } },
            keepClear: { type: "boolean", description: "Region only. Flag occupied volume entering this area." },
            instanceIds: { type: "array", items: { type: "string" }, description: "Collection only. Direct placement ids." },
          },
        } },
        remove: { type: "array", items: { type: "string" }, maxItems: 24 },
      },
    }),
    fn("query_scene", "Page through draft placements, optionally filtering by model or an intersecting box in metres. Returns exact bounds and ground centres.", {
      type: "object", additionalProperties: false,
      properties: {
        objectId: { type: "string" },
        listGroups: { type: "boolean", description: "Page through group definitions and counts instead of placements." },
        suggestGroups: { type:"boolean", description:"Discover temporary group candidates with evidence. Combine only with offset." },
        candidateId: { type:"string", description:"Query members of a current suggestion without saving it." },
        groupId: { type: "string", description: "Restrict results to group members, including descendants." },
        bounds: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "[x0,y0,z0,x1,y1,z1] metres" },
        offset: { type: "integer", minimum: 0 },
      },
    }),
    fn("patch_script", "Make one precise edit to the current draft script. Match one unique literal substring, replace it, then rebuild with the same seed and density.", {
      type: "object", additionalProperties: false, required: ["objectId", "find", "replace"],
      properties: { objectId: { type: "string" }, find: { type: "string", minLength: 1 }, replace: { type: "string" } },
    }),
    fn(
      "run_script",
      "Create a new object, or replace an existing object, by running a JavaScript script in the deterministic sandbox. " +
        "The script body must `return s;` where `s = stack({ w, d, h })` is the object builder (coordinates are voxels; use the `DENSITY` global, voxels per metre, to lay out from metres: voxels = round(metres × DENSITY)). " +
        "Use `name` for a new object or `objectId` to replace an existing object (all its instances use the new version in the draft). " +
        "Choose density per object: 10 for building shells, 20 default for rooms/furniture (5 cm voxels), 40 for detailed hero rooms, 80–160 for tabletop props. Read the DSL reference in the system prompt.",
      {
        type: "object",
        additionalProperties: false,
        required: ["code"],
        properties: {
          code: { type: "string", description: "JavaScript function body ending with `return s;`" },
          name: { type: "string", description: "New object id (short slug). Omit when replacing via objectId." },
          objectId: { type: "string", description: "Existing object id to replace with a new version." },
          seed: { type: "integer", description: "Deterministic seed (default 0, or the replaced object's seed)." },
          density: {
            type: "number",
            description: "Voxels per metre for this object (default 20, or the replaced object's density).",
          },
        },
      },
    ),
    fn(
      "render_view",
      "Render an image you can see: `of:\"draft\"` (default, the working world), `of:\"base\"` (accepted world) or `of:\"object\"` with `objectId` (one object alone, transparent background). " +
        "Presets: iso, front, back, left, right, top, bottom. Or use yaw and elevation in degrees (-90 from below, 0 level, 90 from above). For world renders, `target` is [x,y,z] in metres and `clip` is [z0,z1] metres (only show geometry below z1) — use clip to inspect rooms without ceilings. For object renders, target is local voxels and clip is [z0,z1] layer indices. " +
        "Returns a PNG with actual width and height. Larger requests fit inside 640×640. Default 480×360.",
      {
        type: "object",
        additionalProperties: false,
        properties: {
          appearance: {type:"string",enum:["authored","environment"],description:"Default authored is unlit. Environment renders the current lighting preview, including sky in Walk/Fly, gradient in orbit, transparent top and isolated objects."},
          focus:{type:"object",additionalProperties:false,required:["kind"],description:"Highlight and frame instances, a group or a part on a placement.",properties:{
            kind:{type:"string",enum:["instances","group","part"]},instanceIds:{type:"array",items:{type:"string"},maxItems:16},
            groupId:{type:"string"},objectId:{type:"string"},instanceId:{type:"string"},partId:{type:"string"}}},
          widthMetres:{type:"number",description:"Override orbit scene width."},
          eye:{...vector,description:"Fly eye in metres. Aim at target/focus/selection or supply yaw and pitch. Zero faces -Y, positive yaw toward -X."},
          photoRef:{type:"string",description:"Use seen photo aspect for perspective. Supply eye and omit size."},
          focalMm:{type:"number",exclusiveMinimum:0,description:"35 mm equivalent focal length based on frame diagonal. With eye, instead of vertical fov in degrees."},
          pitch:{type:"number",minimum:-90,maximum:90},fov:{type:"number",minimum:10,maximum:150},
          camera: { type: "string", enum: ["user"], description: "Use the supplied viewport framing, including Walk/Fly perspective, for draft or base. Omit view, target and selection." },
          of: { type: "string", enum: ["draft", "base", "object"] },
          objectId: { type: "string" },
          view: { type: "string", enum: CAMERA_PRESET_NAMES },
          yaw: { type: "number" },
          elevation: { type: "number", minimum: -90, maximum: 90 },
          target: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          clip: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
          size: { type: "array", items: { type: "integer", minimum:64 }, minItems: 2, maxItems: 2, description:"[width,height] px. Prefer 640×480 or smaller. Aspect up to 10:1." },
          selection: {
            type: "string",
            description: 'Optional selection id or label (e.g. "sel-1" or "area 1"). Frames the camera tightly on that selection for world renders.',
          },
        },
      },
    ),
    fn("present_alignment","Invite side-by-side review when the user requests it or a spatial match needs their input. Supply a seen ref and previously inspected base viewId. Explain landmarks and uncertainty. For initial views pair 2–4 landmarks if possible. For corrections address all reviewed letters using pair. Each uses a mark ID or at:[x,y] in reference 0–1000 (top left), and instanceId (+ optional partId), groupId or worldMetres:[x,y,z]. Give a short note about agreement, difference or doubt. Avoid for style alone.",{
      type:"object",additionalProperties:false,required:["ref","viewId","title","reason"],properties:{
        landmarks:{type:"array",minItems:1,maxItems:12,items:{type:"object",additionalProperties:false,properties:{
          next:{type:"string",maxLength:170},sceneXY:{type:"array",items:{type:"number"},minItems:4,maxItems:4,description:"Optional subset of proposed scene target [minX,minY,maxX,maxY] metres, during correction review."},
          pair:{type:"string",description:"Preserve this input letter and user drawings. Use note for reasoning and next for the recommended action. Targets are separate suggestions."},mark:{type:"string"},at:{type:"array",items:{type:"number"},minItems:2,maxItems:2},
          instanceId:{type:"string"},partId:{type:"string"},groupId:{type:"string"},
          worldMetres:{type:"array",items:{type:"number"},minItems:3,maxItems:3},note:{type:"string",maxLength:170}
        }}},
        photoMatch:{type:"boolean",description:"Remember this inspected perspective as an approximate camera for this photo. Include uncertainty and explain the visual evidence in reason."},
        ref:{type:"string"},mark:{type:"string"},viewId:{type:"string"},title:{type:"string",maxLength:72},
        reason:{type:"string",maxLength:400},uncertainty:{type:"string",maxLength:240},question:{type:"string",maxLength:240}
      }
    }),
    fn("present_view","Offer a previously inspected accepted scene view in chat. First inspect render_view of base. Perspective preserves frame proportions. Explain what to look for. Up to four views, no automatic camera changes.",{
      type:"object",additionalProperties:false,required:["viewId","title","reason"],properties:{
        viewId:{type:"string"},title:{type:"string",maxLength:72},reason:{type:"string",maxLength:400}
      }
    }),
    fn(
      "inspect_object",
      "Read exact data about an object in the draft: voxel dims, density, physical metres, voxel/colour counts. " +
        "Pass `layer` (and optional `region` [x0,y0,x1,y1]) to get an ASCII map of one horizontal layer. Read-only; use when renders are not enough.",
      {
        type: "object",
        additionalProperties: false,
        required: ["objectId"],
        properties: {
          objectId: { type: "string" },
          layer: { type: "integer" },
          region: { type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4 },
        },
      },
    ),
    fn(
      "annotate_parts",
      "Record or update semantic parts for an object version so the user and you can select and refer to meaningful pieces (rooms, corridor, walls, doors, windows, furniture…). " +
        "Geometry is exact inclusive local voxel boxes [x0,y0,z0,x1,y1,z1] in the object's current draft version; use one or more tight boxes per part (a room volume can be a box spanning the room). " +
        "Metadata saves immediately by voxel hash. Reannotate a new hash. For recolours with identical occupancy and still valid labels, pass reuseBase:true instead of parts. " +
        "Upserts by id unless replace:true. Record parts even if the user did not ask explicitly — at least the main rooms/walls/doors/windows when working on buildings/interiors, and whatever the request refers to (e.g. after moving a door, update its part boxes).",
      {
        type: "object",
        additionalProperties: false,
        required: ["objectId"],
        properties: {
          reuseBase: {type:"boolean"},
          objectId: { type: "string" },
          replace: { type: "boolean", description: "Replace all existing agent parts of this object version instead of upserting." },
          parts: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              required: ["id", "kind", "boxes"],
              additionalProperties: false,
              properties: {
                id: { type: "string", description: "Stable part slug, e.g. door:bathroom or room:corridor" },
                kind: { type: "string", description: "Lowercase kind: room, wall, door, window, furniture, …" },
                label: { type: "string", description: "Human label shown to the user, e.g. 'Bathroom door'" },
                parentId: { type: "string" },
                boxes: {
                  type: "array",
                  minItems: 1,
                  items: {
                    type: "array",
                    items: { type: "integer" },
                    minItems: 6,
                    maxItems: 6,
                    description: "[x0,y0,z0,x1,y1,z1] inclusive local voxel coordinates",
                  },
                },
              },
            },
          },
        },
      },
    ),
    fn(
      "list_parts",
      "List semantic parts known for the draft object(s): ids, kinds, labels, parents, local voxel boxes and box volumes. Use it before selecting or moving a named piece.",
      {
        type: "object",
        additionalProperties: false,
        properties: { objectId: { type: "string" },of:{type:"string",enum:["base","draft"]} },
      },
    ),
    fn(
      "inspect_selection",
      "Inspect a selection group attached to this message (by id like \"sel-1\" or label like \"area 1\"): returns its exact world bounds, per-instance local voxel bounds and visible voxel counts against the original selection view. " +
        "Pass `layer` (and optional `instanceId` / `region` [x0,y0,x1,y1]) to print an ASCII map of the selected voxels on one layer of one instance (pin/area selections only).",
      {
        type: "object",
        additionalProperties: false,
        required: ["selection"],
        properties: {
          selection: { type: "string" },
          instanceId: { type: "string" },
          layer: { type: "integer" },
          region: { type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4 },
        },
      },
    ),
    fn(
      "read_object_script",
      "Read draft script. Large scripts are paged. Use find or offset for a 3200-character excerpt, then patch_script. Continue with nextOffset. Use full only for a complete rewrite.",
      {
        type: "object",
        additionalProperties: false,
        required: ["objectId"],
        properties: { objectId: { type: "string" },find:{type:"string"},offset:{type:"integer",minimum:0},full:{type:"boolean"} },
      },
    ),
    fn(
      "edit_scene",
      "Apply placement operations to the draft atomically. Move existing placements by instanceId to preserve identity. Each op is one of: " +
        "`{op:\"place\", objectId, at:[x,y,z] metres, yaw?:0|90|180|270, anchor?:\"ground-center\"|\"origin\" (default ground-center), id?}`; " +
        "`{op:\"move\", instanceId, at:[x,y,z] metres, yaw?}`; `{op:\"remove\", instanceId}`. " +
        "`at` is in metres; ground-center puts the rotated footprint's bottom centre at (x, y, z), so z is the floor height. All ops must succeed or none are applied.",
      {
        type: "object",
        additionalProperties: false,
        required: ["ops"],
        properties: {
          dryRun: { type: "boolean", description: "Simulate the complete batch and check against the current draft. No edits applied. Omit check options on real edits." },
          ...checks,
          ops: {
            type: "array",
            minItems: 1, maxItems: 60,
            items: {
              type: "object",
              required: ["op"],
              properties: {
                op: { type: "string", enum: ["place", "move", "remove"] },
                objectId: { type: "string" },
                count: { type: "integer", minimum: 1, maximum: 60, description: "place only. Repeat along spacing, omit id. Max 60 expanded ops." },
                spacing: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3, description: "Displacement [dx,dy,dz] per copy in metres." },
                instanceId: { type: "string" },
                id: { type: "string" },
                at: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
                yaw: { type: "integer", enum: [0, 90, 180, 270] },
                anchor: { type: "string", enum: ["ground-center", "origin"] },
              },
            },
          },
        },
      },
    ),
    fn(
      "read_reference",
      "List references or provide id for image, photo observations, camera estimates and paged marks. marksOnly skips the image. Pass mark alone for one mark, or find to search labels, notes and links across images.",
      {
        type: "object",
        additionalProperties: false,
        properties: { id:{type:"string"}, mark:{type:"string"}, find:{type:"string"}, marksOnly:{type:"boolean"}, offset:{type:"integer",minimum:0} },
      },
    ),
    fn("reference_geometry","Rotate a box (opposite corners) by a clockwise angle on a viewed image. For near-flat colours only, seeds fit an enclosing polygon and long axis (RGB(A) PNG, JPEG/WebP with Pillow). Trace complex photo silhouettes visually. All XY are 0–1000 per axis. Check fillFraction, edges and labels before suggesting.",{
      type:"object",additionalProperties:false,required:["ref"],properties:{
        ref:{type:"string"},angle:{type:"number"},tolerance:{type:"integer",minimum:0,maximum:48},
        ...Object.fromEntries(["seeds","box"].map(k=>[k,{type:"array",maxItems:k==="box"?2:6,
          items:{type:"array",minItems:2,maxItems:2,items:{type:"number",minimum:0,maximum:1000}}}])),
      }
    }),
    fn("compare_reference","Check marks against scene targets and candidate bounds (metres). Optional mark first, offset for more, view:true for a focused scene top image. XY offset = scene bounds centre minus projected mark centre. Name matches are uncertain.",{
      type:"object",additionalProperties:false,required:["ref"],properties:{
        ref:{type:"string"},mark:{type:"string"},offset:{type:"integer",minimum:0},view:{type:"boolean"},
        lens:{type:"object",additionalProperties:false,required:["viewId","anchors"],
          description:"Fit vertical FOV at fixed inspected base perspective. Use two separated visible points at [x,y] 0–1000 on photo, corresponding worldMetres and preferably a third independent check:true. Reports occluders and errors.",
          properties:{viewId:{type:"string"},anchors:{type:"array",minItems:2,maxItems:16,items:{
            type:"object",additionalProperties:false,required:["at","worldMetres"],properties:{
              at:{type:"array",minItems:2,maxItems:2,items:{type:"number",minimum:0,maximum:1000}},
              worldMetres:vector,check:{type:"boolean"}}}}}},
      }
    }),
    fn("suggest_marks","When asked to annotate or resolve an important ambiguity, append 1–12 hypotheses on a viewed image for user review. Image [x,y] 0–1000 per axis from top left. Whole 0 points, point 1, line/arrow/axis-aligned box 2, polygon 3–24. Use four polygon corners for a rotated rectangle. Optional peer is a mark ID on another image. Use only accepted scene targets.", {
      type:"object",additionalProperties:false,required:["ref","marks"],properties:{
        ref:{type:"string"},marks:{type:"array",minItems:1,maxItems:12,items:{
          type:"object",additionalProperties:false,required:["label","shape"],properties:{
            label:{type:"string",maxLength:80},note:{type:"string",maxLength:480},intent:{enum:intents,type:"string"},
            shape:{enum:shapes,type:"string"},points:{type:"array",maxItems:24,items:{
              type:"array",minItems:2,maxItems:2,items:{type:"number",minimum:0,maximum:1000}}},
            peer:{type:"string"},target:{type:"object",additionalProperties:false,properties:{
              instanceIds:{type:"array",items:{type:"string"}},objectId:{type:"string"},partId:{type:"string"},
              groupId:{type:"string"},worldMetres:vector,
            }},
          },
        }},
      },
    }),
    fn(
      "add_reference",
      "Download a direct image URL (PNG/JPEG/WebP/GIF, ≤5 MB) and add it to the project references, shown to the user in the chat and References panel. " +
        "Returns the image to you too. Use after web_search/web_fetch when the user asks for visual references. Direct image URLs only. Budget: 6 per turn.",
      {
        type: "object",
        additionalProperties: false,
        required: ["url"],
        properties: {
          url: { type: "string" },
          keepVariant: { type:"boolean", description:"Reuses duplicate web images and Commons sizes. Set true only when a distinct resolution is necessary." },
          title: { type: "string" },
          caption: { type: "string" },
        },
      },
    ),
  ];
  if (webEnabled) {
    tools.push(
      fn(
        "web_search",
        "Search the web with DeepSeek Search for references, styles, dimensions or facts the user asks for. Keep private project/draft content out of queries. Returns titles, URLs, snippets/summaries.",
        {
          type: "object",
          additionalProperties: false,
          required: ["query"],
          properties: {
            query: { type: "string" },
            count: { type: "integer", minimum: 1, maximum: 10 },
          },
        },
      ),
      fn(
        "web_fetch",
        "Fetch a web page as Markdown with DeepSeek Fetch. Use after web_search when the snippet is insufficient or to find direct image URLs for add_reference.",
        {
          type: "object",
          additionalProperties: false,
          required: ["url"],
          properties: { url: { type: "string" } },
        },
      ),
    );
  }
  tools.push(
    fn(
      "plan_tasks",
      planningOnly ? "Save a concise plan for user approval. Call alone." :
      "Propose a step-by-step plan for USER VALIDATION — use ADAPTIVELY only for genuinely large or multi-part tasks; simple single-object edits, questions and small follow-ups should be done directly without planning. Calling plan_tasks does NOT execute anything: it validates and saves a pending plan (goal + 2–12 independently reviewable steps, one detailed assembly per step) for the user to approve, reject, or request changes in the UI. " +
        "After the user approves, the subtasks run one at a time as separate focused turns, each producing its own proposal that the user accepts or rejects before the next step runs. " +
        "Use this for large or multi-part requests (many objects or furniture pieces, a whole room/building/terrain/scene, multiple references, anything that would need a huge reply or long script) before building anything; do not call it for single-object edits, small fixes, questions or reference lookups — handle those directly. " +
        "Call plan_tasks alone, before any edits, then finish the turn with a short message describing the plan and asking the user to approve, reject or request changes — do not start building or submit a proposal in the same turn. " +
        "Make each subtask self-contained and detailed (up to 6000 characters: exact dimensions, positions, colors, semantic parts), and group 2–3 related objects/elements per subtask rather than one per tiny object. " +
        "If a step should see a specific reference image, mention its id (e.g. ref-0005) in that subtask's instruction — the harness attaches that image to the step's context when it runs.",
      {
        type: "object",
        additionalProperties: false,
        required: ["goal", "subtasks"],
        properties: {
          goal: { type: "string", maxLength: 2000, description: "One-line goal of the whole plan." },
          subtasks: {
            type: "array",
            minItems: planningOnly ? 2 : 1,
            maxItems: 12,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["title", "instruction"],
              properties: {
                id: { type: "string", description: "Optional short id (e.g. sofa or t1); auto-assigned when omitted." },
                title: { type: "string", maxLength: 200, description: "Short human-readable task title." },
                instruction: {
                  type: "string",
                  maxLength: 6000,
                  description: planningOnly ? "Short task, relevant reference IDs and checks. Measure at execution time." :
                    "Self-contained instruction for the step (up to 6000 chars): what to build/place/annotate, exact sizes/positions/colors, which reference ids to attach, what to check.",
                },
                doneWhen: { type: "string", maxLength: 600, description: "Optional completion criterion." },
              },
            },
          },
        },
      },
    ),
    fn(
      "submit_proposal",
      "Turn the current draft diff into a pending proposal for human review. Before/after previews are generated automatically. " +
        "Preserve placement IDs with moves whenever possible. Link genuine swaps via replacements for joint review; nothing changes in the accepted world until accepted. " +
        "Call at most once, then finish the turn with a short final message.",
      {
        type: "object",
        additionalProperties: false,
        required: ["summary"],
        properties: {
          findings: {
            type:"array", maxItems:16, description:"For visual edits, give a short observation or remaining mismatch per key subject. Link an inspected final draft render via reviewViewId and a relevant reference when available.",
            items:{type:"object",additionalProperties:false,required:["target","finding"],properties:{
              target:{type:"string",description:"object:id or instance:id of a changed target"},
              finding:{type:"string",maxLength:320},viewId:{type:"string"},ref:{type:"string"}
            }}
          },
          replacements: {
            type: "array", description: "One-to-one swaps of a removed placement for a newly added placement. Use instance IDs.",
            items: { type: "object", additionalProperties: false, required: ["from", "to"],
              properties: { from: { type: "string" }, to: { type: "string" } } },
          },
          summary: { type: "string", description: "One short paragraph explaining the proposal, assumptions and dimensions to the user." },
        },
      },
    ),
  );
  if (planningOnly) return tools.filter(t =>
    ["plan_tasks","remember_instruction","read_history","read_reference"].includes(t.function.name));
  return webEnabled ? tools : tools.filter(t=>t.function.name!=="add_reference");
}

const OBJECT_EDIT_TOOL_NAMES = new Set([
  "read_history",
  "patch_script",
  "run_script",
  "render_view",
  "inspect_object",
  "annotate_parts",
  "list_parts",
  "read_object_script",
  "read_reference",
  "suggest_marks",
  "reference_geometry",
  "add_reference",
  "web_search",
  "web_fetch",
]);

/** Tool subset for the sandboxed Object-edit tab: model edits only, plus propose_object_edit. */
export function buildObjectEditToolSchemas(webEnabled: boolean): OpenAITool[] {
  const tools = buildToolSchemas(webEnabled).filter((t) => OBJECT_EDIT_TOOL_NAMES.has(t.function.name));
  tools.push(
    fn(
      "propose_object_edit",
      "Record the outcome of this object-edit turn for the review panel: write a concise summary of the candidate change, and suggest a human name and id for saving the candidate as a NEW object (the user can still choose to update the current model for all its placements instead). " +
        "The candidate version is whatever run_script(objectId) produced in this object-edit sandbox; call this once when the candidate is ready for the user to review.",
      {
        type: "object",
        additionalProperties: false,
        required: ["summary"],
        properties: {
          summary: { type: "string", maxLength: 2000, description: "One short paragraph describing what changed in the model and any assumptions." },
          suggestedName: { type: "string", maxLength: 120, description: "Human-friendly name for saving as a new object, e.g. 'Low oak bed'." },
          suggestedId: { type: "string", maxLength: 48, description: "Short slug id for saving as a new object, e.g. bed-low." },
        },
      },
    ),
  );
  return tools;
}

export async function runWebSearch(
  client: AgentClient,
  args: Record<string, unknown>,
  enabled: boolean,
): Promise<ToolResult> {
  if (!enabled) return { text: "Error: Web search is disabled for this session.", error: true };
  if (!client.search) return { text: "Error: this backend has no web search.", error: true };
  const query = args.query;
  if (typeof query !== "string" || !query.trim() || query.length > 10000) {
    return { text: "Error: web_search needs a non-empty `query` string.", error: true };
  }
  const count = args.count === undefined ? 5 : args.count;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 10) {
    return { text: "Error: web_search `count` must be an integer between 1 and 10.", error: true };
  }
  let items: SearchItem[];
  try {
    items = await client.search(query.trim(), count);
  } catch (e) {
    return { text: `Error: web search failed: ${e instanceof Error ? e.message : String(e)}`, error: true };
  }
  const cleaned: Array<Record<string, unknown>> = [];
  for (const item of items.slice(0, count)) {
    if (typeof item !== "object" || item === null) continue;
    const entry: Record<string, unknown> = {};
    for (const key of ["title", "url", "snippet", "summary", "date", "site_name", "rerank_score", "authority"]) {
      const v = item[key];
      if (v !== undefined && v !== null && v !== "") entry[key] = v;
    }
    if (typeof entry.summary === "string") entry.summary = entry.summary.slice(0, 1500);
    if (typeof entry.snippet === "string") entry.snippet = entry.snippet.slice(0, 500);
    cleaned.push(entry);
  }
  const result: Record<string, unknown> = { query, results: cleaned };
  while (cleaned.length > 0 && JSON.stringify(result).length > SEARCH_LIMIT) {
    cleaned.pop();
    result.truncated = true;
  }
  return { text: JSON.stringify(result) };
}

export async function runWebFetch(
  client: AgentClient,
  args: Record<string, unknown>,
  enabled: boolean,
): Promise<ToolResult> {
  if (!enabled) return { text: "Error: Web fetch is disabled for this session.", error: true };
  if (!client.fetchPage) return { text: "Error: this backend has no web fetch.", error: true };
  const raw = args.url;
  if (typeof raw !== "string" || raw.length > 8192) {
    return { text: "Error: web_fetch needs an http/https `url`.", error: true };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { text: "Error: invalid URL.", error: true };
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname || url.username || url.password) {
    return { text: "Error: use an http/https URL without credentials.", error: true };
  }
  try {
    const page = await client.fetchPage(url.toString());
    const content = page.content.slice(0, FETCH_LIMIT);
    const result: Record<string, unknown> = {
      url: raw,
      title: page.title,
      content,
      length: page.content.length,
    };
    if (page.content.length > FETCH_LIMIT) result.truncated = true;
    return { text: JSON.stringify(result) };
  } catch (e) {
    return { text: `Error: web fetch failed: ${e instanceof Error ? e.message : String(e)}`, error: true };
  }
}

// Available only inside approved plan steps. Independent requests pay no
// schema or catalog cost.
export function finishStepTool() {
  return fn("finish_step","Call alone for a step without scene edits. Use done only after verifying all required evidence and checks. Use blocked for missing prerequisites. Say what is missing and how to resume. Ends the step.",{
    type:"object",additionalProperties:false,required:["status","summary"],properties:{
      status:{type:"string",enum:["done","blocked"]},
      summary:{type:"string",minLength:1,maxLength:2000,description:"Short report in the user's language. Lead with the evidence IDs or missing input."}
    }
  });
}

export function planTools(splittable:boolean) {
  const name = {type:"string",maxLength:63};
  const save = {
    id:name,summary:{type:"string",maxLength:artifactSummaryLimit,description:"Aim for 240 characters. Only the beginning appears in the index. Lead with risks and decisions."},
    models:{type:"array",maxItems:100,items:{type:"string"},description:"Shared model dependencies for every row. Omit for the whole snapshot."},
    rowModels:{type:"object",additionalProperties:{type:"array",items:{type:"string"}},
      description:"Instead of models, list complete model dependencies per independent row, e.g. {seat:['chair'],gap:['chair','table']}. Omitted rows depend on the whole snapshot. Max 100 model references."}
  };
  const tools = [
    fn("read_artifact","{} lists plan artifacts and follow-ups. find filters the index including row contents. Use id for full summary and rows, keys or find for specific rows. Use step or runId to search a prior report or linked follow-up. Continue with the same filters and offset=nextOffset.",{
      type:"object",additionalProperties:false,properties:{id:name,keys:{type:"array",items:{type:"string"}},step:name,runId:name,find:{type:"string"},offset:{type:"integer",minimum:0}}
    }),
    fn("save_artifact","Save keyed JSON rows BEFORE editing for later calculations. After edits or during proposal revision saves are provisional notes only, never calculation inputs or proof of acceptance. Still submit the proposal. Use a fresh ID, units and sources. 5 KB per row, 48 KB total.",{
      type:"object",additionalProperties:false,required:["id","summary","rows"],properties:{...save,rows:{type:"object",additionalProperties:true}}
    }),
  ];
  if (splittable) tools.push(fn("refine_step","Call alone BEFORE editing to divide this step into 2–4 sequential reviewable parts. Keep the approved scope, constraints, reference IDs and checks. Ends the turn. No other steps change.",{
    type:"object",additionalProperties:false,required:["reason","subtasks"],properties:{
      reason:{type:"string",maxLength:300},subtasks:{type:"array",minItems:2,maxItems:4,items:{
        type:"object",additionalProperties:false,required:["title","instruction"],properties:{
          title:{type:"string",maxLength:200},instruction:{type:"string",maxLength:1000},doneWhen:{type:"string",maxLength:600}
        }
      }}
    }
  }));
  return tools;
}

export function procedureTools(plan:boolean,inspection=false) {
  const str={type:"string"};
  const scratch={code:{...str,maxLength:12000},params:{type:"object"},compact:{type:"boolean"},
    models:{type:"array",items:str}};
  const guide="Sync JS body, return finite JSON (64 KB, 5 KB inline). Metres, Z up. First surface scene.probe(origin,dir,maxMetres,modelIds?), check hit before position. Axis intervals scene.profile(from,to,modelIds?).runs. Local plane scene.slice(modelId,axis,index).rows (# solid). scene.instances(modelId?) gives id,objectId,yaw,min,max,center. placements holds instances for models. Also measure,contacts,models,groups,parts,sample,fitLens,mark,result. procedures({action:'api',topic:'probe'}) for example, omit topic for index. Check scene.remaining() per row (1,024 queries, 12 contacts). Return a cursor early. Reuse compact:true via scene.result(resultId) this turn.";
  if(inspection)return [
    fn("calculate",guide,{type:"object",additionalProperties:false,required:["code"],properties:scratch}),
    fn("procedures","Read calculation help only.",{type:"object",additionalProperties:false,required:["action"],
      properties:{action:{type:"string",enum:["api"]},topic:str}})
  ];
  return [
    fn("calculate",guide+" use calls name@version. Declare uses for scene.call(id,params). batch simulates ≤512 edit_scene ops. check returns issue strings ([] passes). saveAs + summary stores in "+(plan ? "plan. input loads rows. id + summary saves keyed rows before edits (5 KB each, 48 KB total)." : "project."),{
      type:"object",additionalProperties:false,properties:{
        ...scratch,use:str,uses:{type:"array",items:str},kind:{type:"string",enum:["value","batch","check"]},
        saveAs:str,summary:plan ? {...str,maxLength:artifactSummaryLimit,description:"Procedure 240 chars. Scratch 160 flags method for next step."} : {...str,maxLength:240},
        ...(plan ? {id:{type:"string"},input:{type:"string"},inputKeys:{type:"array",items:{type:"string"},
          description:"Select fresh rows if mixed."}} : {})
      }
    }),
    fn("procedures","api for help. list by method topic for helpers/examples. read name@version or repeat ID. refine by unique find/replace or code. Defaults + cases (up to 3 extra params objects, replaces inherited set). Equal saves new version. Review changes before save_revision. test reruns vs parent. Promote to project. Watch checks.",{
      type:"object",additionalProperties:false,properties:{
        action:{type:"string",enum:["api","list","read","dependencies","refine","test","save_revision","promote","watch","unwatch"]},
        topic:str,id:str,offset:{type:"integer",minimum:0},find:str,replace:str,code:str,summary:str,uses:{type:"array",items:str},
        cases:{type:"array",items:{type:"object"},maxItems:3}
      }
    }),
    fn("apply_batch","Stage last simulation on unchanged draft. Validate and submit_proposal.",{
      type:"object",additionalProperties:false,required:["batchId"],properties:{batchId:{type:"string"}}
    })
  ];
}

export function correctionTool() {
  return fn("revise_mark","Return just the changed fields for the current mark. For geometry provide the full replacement points. Use a four-corner polygon for a rotated box.",{
    type:"object",additionalProperties:false,properties:{
      label:{type:"string",maxLength:80},note:{type:"string",maxLength:480},
      shape:{type:"string",enum:shapes},points:{type:"array",maxItems:24,items:{
        type:"array",minItems:2,maxItems:2,items:{type:"number",minimum:0,maximum:1000}}},
    }
  });
}

// Keep geographic schemas out of unrelated modelling turns.
export function geographicTools(online:boolean) {
  const map={type:"string",description:"Project map ID"};
  const xy={type:"array",items:{type:"number"},minItems:2,maxItems:2};
  const items=[
    fn("query_map","No arguments lists maps. With map returns typed features. Local mapXY is box centre in east,south metres. Bounds [minX,minY,maxX,maxY]. geometry adds paths, holes and aligned scenePaths. block filters by feature box centre inside a derived street block.",{
      type:"object",additionalProperties:false,properties:{map,audit:{type:"boolean",description:"Read latest fitted audit with its own anchors. Page report by offset. Verify older evidence."},id:{type:"string"},find:{type:"string"},block:{type:"string"},anchors:{type:"boolean",description:"Inspect saved or preview control points."},
        kind:{type:"string",enum:["junction","street","path","building","space","water","block"]},
        geometry:{type:"boolean"},offset:{type:"integer",minimum:0}}
    }),
    fn("align_map","Fit neighbourhood rotation and translation, no rescaling. Use junction node IDs or mapXY with matching sceneXY metres. Include independent points with check:true. Preview applies to this turn. Save a reliable frame for reuse only when wanted. replace required to overwrite.",{
      type:"object",additionalProperties:false,required:["map"],properties:{map,reusePreview:{type:"boolean",description:"Instead of anchors, reuse the latest fit on this same map and scene snapshot."},save:{type:"boolean"},replace:{type:"boolean"},
        anchors:{type:"array",minItems:2,maxItems:16,items:{type:"object",additionalProperties:false,required:["sceneXY"],
          properties:{junction:{type:"string"},mapXY:xy,sceneXY:xy,check:{type:"boolean"}}}}}
    }),
    fn("compare_map","Audit projected OSM feature extents against draft group, placements or one placement part. Use specific way IDs for street segments. Reports centre offsets, bounds IoU and sampled voxel silhouette IoU for building placements.",{
      type:"object",additionalProperties:false,required:["map","pairs"],properties:{map,pairs:{type:"array",minItems:1,maxItems:12,
        items:{type:"object",required:["id"],additionalProperties:false,properties:{id:{type:"string"},groupId:{type:"string"},
          partId:{type:"string"},instanceIds:{type:"array",items:{type:"string"}}}}}}
    })
  ];
  if(online)items.push(fn("load_map","Cache one public OpenStreetMap neighbourhood. bbox [west,south,east,north] longitude/latitude, max 2 km per side. Use known coordinates for a public real place, never private locations. Check project maps first. Include streets around the perimeter.",{
    type:"object",additionalProperties:false,required:["bbox"],properties:{bbox:{type:"array",items:{type:"number"},minItems:4,maxItems:4}}
  }));
  return items;
}
