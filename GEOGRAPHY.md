# Geographic audits

## Why this layer exists

During the Saint-Louis cathedral work, Ash spent multiple calls looking up street names, copied coordinate lists into scripts, and derived a local orientation repeatedly. The generic page reader has a 12,000-character limit. A small urban extract can exceed a megabyte. Hiding incomplete inputs behind precise-looking measurements was especially harmful when a place name meant both a pedestrian area and a service road.

Keep geographic data outside the voxel scene. Use it for plan geometry and connectivity. Use images for visible coverage and appearance. Respect the user's chosen frame, intended differences, and corrections. For loose inspiration there is no need to fit a geographic frame. A discrepancy can be caused by feature identity, date, incomplete mapping, registration, intentional simplification, or the build itself.

## Tools

| Tool | Purpose |
| --- | --- |
| `load_map` | With web enabled, fetch a public neighbourhood by [west, south, east, north] in degrees. Up to 2 km per side, two new requests per turn. Identical bounding boxes reuse a project record. |
| `query_map` | List maps with no arguments. Supply map ID, kind, words in `find`, feature ID, block or page offset. Use `geometry:true` for full paths and holes. Use `anchors:true` to review frame control points. |
| `align_map` | Fit a rigid map-to-scene transform from 2–16 corresponding points. Use a junction ID or mapXY and a sceneXY in metres. Include separate check points. The preview applies for the turn. Use `reusePreview:true` instead of new anchors to recall the latest preview for this map on the same scene snapshot. Saving requires `save:true`, and intentional replacement also requires `replace:true`. |
| `compare_map` | Supply pairs of feature ID and scene group ID, instance IDs, or a semantic part on one placement. Returns scene minus projected map centre offsets, bounds and overlap measures. |
| `calculate` | In a scratch calculation use `scene.map(mapId, options)` to read query rows with the same frame and geometry. No download or project writes from the sandbox. Page with `nextOffset`. |

For example, find the streets enclosing a block, then get building geometry only for that block. A scratch calculation can sum the mapped areas in one page.

```js
const page = scene.map(params.map, {kind:"building", block:params.block});
return {
  buildings: page.rows.length,
  areaM2: page.rows.reduce((total,row) => total + row.areaM2, 0),
  next: page.nextOffset ?? null
};
```

Whole-feature inclusion in a block uses its bounding-box centre. It is an initial filter. Overlapping records, overhangs, holes and shared edges require inspection before using these figures as site coverage.

## Coordinates and uncertainty

The project stores normalized map geometry in `maps/` with the extract ID, source, digest-based identity, origin, counts, timestamp and optional frame. Original OSM node, way and relation IDs retain their type prefixes. Derived block numbers belong only to that extract. The provider is the public [Overpass API](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html). Cache locally. There is no background polling or geocoder. Offline imports accept Overpass JSON with complete [way geometry](https://dev.overpass-api.de/overpass-doc/en/full_data/bbox.html). Partial responses reporting a failure are rejected. Unsupported and incomplete elements are counted.

Longitude and latitude convert to a local east/south plane using metres per degree at the extract origin. This is a neighbourhood approximation. The alignment rotates and translates that plane in metres, with no free scale or reflection. The least-squares fit reports RMS error over the fitting points. Points marked `check:true` never influence it. Review their errors separately. A low fitting error alone does not establish accuracy. A changed snapshot flags a saved frame for rechecking. Earlier fits remain available as visual guides with a recheck warning. Agent reuse via `reusePreview` still requires the same snapshot.

## Reviewing an audit

In Refs, use **Overlay** to keep the current camera or **Frame map** to look down on the fit in orbit. The overlay marks the z = 0 plane, including during proposal review and Walk/Fly. It draws through geometry and does not follow terrain. At a horizontal viewing angle, the ground plane can appear edge-on. Hide the map to inspect the scene without construction lines.

**Test better fit** prepares another read-only audit. Use the same independent points for both fits. `previousCheckErrorsM` gives the previous transform's errors on the new check points in check order. Moving an outlier into the fitted set invalidates that comparison. **Plan scene fixes** prepares an approval request. Both actions fill the composer for editing before sending. The agent can page the latest fitted report for a map via `query_map({map, audit:true, offset:0})`. An earlier report is evidence to verify and does not install its frame.

For the revision 64 audit, the two Joffre anchors gave a fit RMS of 1.41 m. On the other 13 recorded points the RMS was 2.71 m. Fitting all other points in turn and predicting each withheld one brought this to 2.27 m, but the worst miss grew from 4.55 to 4.95 m. This is cross-validation of the agent's correspondences, with no independent confirmation of their identities. Inspect the local street discrepancies before changing the project frame.

Street blocks come from walking closed faces of connected street centre lines. Shared OSM nodes encode intersections. Service lanes, paths, bridges, tunnels and nonzero layers do not form block boundaries in this version. Remove dead-end spurs and skip repeated-vertex faces. Online requests exclude faces crossing the requested bounds. A file without explicit query bounds can include faces outside the intended neighbourhood. These are candidate planning regions. Inferring curb widths, cadastral parcels, bridges and missing links needs separate evidence.

For explicit building placements, compare the OSM polygon including courtyard holes with the XY silhouette of occupied voxels, including roofs. Sample cell centres on a shared grid up to 256 cells on the longest axis. IoU is intersection area divided by union area. Report cell width and the area unique to each side. Skip silhouette measurement for unusually large inputs, degenerate samples, groups, or individual parts. Bounds IoU measures rectangle overlap only. Streets have no assumed width. There is no automatic conversion to voxel walls, no permanent link to an image, and no authority to alter the scene in an audit.

## Saint-Louis regression

Run `node tests/geography-bench.mjs path/to/versailles-osm.json` with the local Saint-Louis revisions 39 and 64 and an Overpass JSON neighbourhood covering [2.119, 48.794, 2.131, 48.802]. The benchmark uses a temporary map store. No API requests, model calls or project writes are needed.

The two approximate alignment anchors were Joffre × Leclerc at scene [64,117] and Joffre × Anjou at [64,328]. Saint-Honoré × Leclerc at [169,117] was withheld. The rotation was −23.75°, with 1.91 m fitting RMS and 4.57 m independent error. Treat this as a preliminary block-scale hypothesis.

| Existing scene revision | Cathedral bounds IoU | Sampled silhouette IoU |
| --- | ---: | ---: |
| 39 | 0.483 | 0.694 |
| 64 | 0.906 | 0.895 |

The comparison includes the façade, choir and dome against OSM way 74627467. These revisions predate the new tools. Their difference measures earlier modelling work under one fixed fit. It gives no estimate of the new agent's causal effect. Repeating the same task with and without the layer, independent check points and user review is needed for that. Track model calls, failed lookups, context bytes, incorrect identities and corrections alongside geometry.

Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Preserve attribution when sharing map-derived material.
