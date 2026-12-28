import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

import {
  COMPRESSED_MESH_BUDGET_BYTES,
  CONVEYOR_MODEL_ID,
  FAMILY_REVISION,
  FEEDER_MODEL_ID,
  HAZARD_AMBER,
  PILOT_MODEL_ID,
  PIXEL_RATIO_CAP,
  REDUCED_PIXEL_RATIO_CAP,
  SCHEMATIC_MODEL_ID,
  SELECTION_COLOR,
  TIER_ORDER,
  TRIANGLE_BUDGET,
  cameraClipping,
  cappedPixelRatio,
  createRefCache,
  estimateTriangles,
  familyRecipe,
  geometryCacheKey,
  initialDetail,
  isSharedModel,
  lampColor,
  modelStamp,
  motionPolicy,
  noteCanvasClosed,
  noteCanvasOpened,
  openCanvasCount,
  partTriangles,
  renderChange,
  resetCanvasLedger,
  resolveVisual,
  runningAppearance,
  selectionFromHit,
  shouldDraw,
  tierSummary,
  type RecipePart,
  type ResolvedVisual,
} from "./hero.ts";

const here = dirname(fileURLToPath(import.meta.url));
const stageSource = readFileSync(join(here, "../../components/spatial/stageScene.ts"), "utf8");
const floorSource = readFileSync(join(here, "../../components/spatial/SpatialFloor.tsx"), "utf8");
const pageSource = readFileSync(join(here, "../../app/factory/page.tsx"), "utf8");

function declared(id: string, equipmentClass: string, placed = true) {
  return resolveVisual({ id, declaredClass: equipmentClass, classSource: "declared", placed }, "full");
}

function makeGeometry(part: RecipePart): THREE.BufferGeometry {
  switch (part.shape) {
    case "box":
      return new THREE.BoxGeometry(part.size[0] ?? 1, part.size[1] ?? 1, part.size[2] ?? 1);
    case "plane":
      return new THREE.PlaneGeometry(part.size[0] ?? 1, part.size[1] ?? 1);
    case "cylinder":
      return new THREE.CylinderGeometry(
        part.size[0] ?? 0.1,
        part.size[1] ?? 0.1,
        part.size[2] ?? 0.2,
        Math.max(3, Math.round(part.size[3] ?? 8)),
      );
    case "cone":
      return new THREE.ConeGeometry(part.size[0] ?? 0.1, part.size[1] ?? 0.2, Math.max(3, Math.round(part.size[2] ?? 12)));
    case "sphere":
      return new THREE.SphereGeometry(
        part.size[0] ?? 0.1,
        Math.max(3, Math.round(part.size[1] ?? 8)),
        Math.max(2, Math.round(part.size[2] ?? 6)),
      );
    case "torus":
      return new THREE.TorusGeometry(
        part.size[0] ?? 0.2,
        part.size[1] ?? 0.05,
        Math.max(3, Math.round(part.size[2] ?? 8)),
        Math.max(3, Math.round(part.size[3] ?? 12)),
      );
    default:
      throw new Error(part.shape);
  }
}

function trianglesOf(geometry: THREE.BufferGeometry): number {
  const index = geometry.getIndex();
  if (index) return index.count / 3;
  const position = geometry.getAttribute("position");
  return position ? position.count / 3 : 0;
}

function bufferBytes(geometry: THREE.BufferGeometry): number {
  let bytes = 0;
  for (const attribute of Object.values(geometry.attributes)) bytes += attribute.array.byteLength;
  if (geometry.index) bytes += geometry.index.array.byteLength;
  return bytes;
}

function worldBounds(parts: readonly RecipePart[]): THREE.Box3 {
  const box = new THREE.Box3();
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const euler = new THREE.Euler();
  for (const part of parts) {
    const geometry = makeGeometry(part);
    geometry.computeBoundingBox();
    const local = geometry.boundingBox;
    assert.ok(local);
    position.set(part.position[0], part.position[1], part.position[2]);
    euler.set(part.rotation[0], part.rotation[1], part.rotation[2]);
    quaternion.setFromEuler(euler);
    matrix.compose(position, quaternion, scale);
    box.union(local.clone().applyMatrix4(matrix));
    geometry.dispose();
  }
  return box;
}

test("tier order is asset, family, generated, schematic, then list", () => {
  assert.deepEqual(TIER_ORDER, ["verified-asset", "reviewed-family", "generated", "schematic", "list"]);
});

test("a coerced or unavailable press stays a schematic block", () => {
  const missing = resolveVisual({ id: "M-12", placed: true }, "full");
  const coerced = resolveVisual({ id: "M-12", declaredClass: "press", classSource: "unavailable", placed: true }, "full");
  const blank = resolveVisual({ id: "M-12", declaredClass: "press", classSource: "declared", placed: true }, "full");
  assert.equal(missing.tier, "schematic");
  assert.equal(missing.modelId, SCHEMATIC_MODEL_ID);
  assert.match(missing.reason, /not treated as a press/);
  assert.equal(coerced.tier, "schematic");
  assert.equal(coerced.assetId, "M-12");
  assert.equal(blank.tier, "reviewed-family");
  assert.equal(blank.modelId, PILOT_MODEL_ID);
});

test("declared hydraulic press and press share the M-12 silhouette and keep their asset ids", () => {
  const hydraulic = declared("PRS-1", "hydraulic_press");
  const word = declared("PRS-2", "Hydraulic Press");
  assert.equal(hydraulic.modelId, PILOT_MODEL_ID);
  assert.equal(word.modelId, PILOT_MODEL_ID);
  assert.equal(hydraulic.geometryKey, word.geometryKey);
  assert.equal(hydraulic.geometryKey, `${PILOT_MODEL_ID}@${FAMILY_REVISION}/full`);
  assert.equal(hydraulic.assetId, "PRS-1");
  assert.equal(word.assetId, "PRS-2");
  assert.equal(hydraulic.illustrative, true);
  assert.equal(hydraulic.downloads, false);
  assert.equal(hydraulic.motion, "static");
  assert.equal(hydraulic.tier, "reviewed-family");
  const reduced = resolveVisual({ id: "PRS-1", declaredClass: "hydraulic_press", classSource: "declared", placed: true }, "reduced");
  assert.notEqual(reduced.geometryKey, hydraulic.geometryKey);
  assert.equal(reduced.modelId, hydraulic.modelId);
});

test("feeder and conveyor are separate families, and unclassified is not the pilot", () => {
  const feeder = declared("FDR-1", "feeder");
  const conveyor = declared("CNV-1", "conveyor");
  const other = declared("AX2", "unclassified");
  assert.equal(feeder.modelId, FEEDER_MODEL_ID);
  assert.equal(conveyor.modelId, CONVEYOR_MODEL_ID);
  assert.equal(other.tier, "schematic");
  assert.notEqual(other.modelId, PILOT_MODEL_ID);
  assert.ok(feeder.bounds.height < declared("PRS-1", "press").bounds.height);
  assert.ok(conveyor.bounds.height < feeder.bounds.height);
});

test("the pilot press has columns, crosshead, platen, drive, guard, and no invented neighbours", () => {
  const recipe = familyRecipe(PILOT_MODEL_ID, "full");
  assert.ok(recipe);
  const names = recipe.parts.map((part) => part.name);
  for (const required of ["upright-left", "upright-right", "crosshead", "platen", "drive-housing", "drive-motor", "guard-panel", "hose-up"]) {
    assert.ok(names.includes(required), required);
  }
  const joined = names.join(" ");
  assert.doesNotMatch(joined, /feeder|conveyor|robot|reel|ruler/i);
  assert.equal(recipe.units, "metres");
  assert.equal(recipe.up, "Y");
  assert.equal(recipe.origin, "base-center");
  assert.equal(recipe.downloads, false);
  assert.equal(recipe.motion, "static");
});

test("a valid generated spec is used only when no family was declared, and a declared family wins", () => {
  const spec = {
    primitives: [
      { id: "bed", shape: "box", dimensions: [1, 0.4, 0.8], position: [0, 0.2, 0], material: "steel_brushed", animation: "reciprocate_y" },
    ],
  };
  const generated = resolveVisual({ id: "GEN-1", classSource: "unavailable", generatedSpec: spec, placed: true }, "full");
  assert.equal(generated.tier, "generated");
  assert.equal(generated.generated, true);
  assert.equal(generated.shortLabel, "Generated");
  assert.equal(generated.motion, "static");
  assert.equal(generated.downloads, false);
  assert.equal(generated.modelId, "kriyant.generated");
  assert.equal(isSharedModel(generated.modelId), false);
  const family = resolveVisual({
    id: "PRS-1",
    declaredClass: "press",
    classSource: "declared",
    generatedSpec: spec,
    placed: true,
  }, "full");
  assert.equal(family.tier, "reviewed-family");
  assert.equal(family.modelId, PILOT_MODEL_ID);
  assert.equal(motionPolicy({ operating: "running", labeledPreview: false }), "static");
  assert.equal(motionPolicy({ operating: "running", labeledPreview: true }), "labeled-preview");
  assert.equal(motionPolicy({ operating: "unknown", labeledPreview: true }), "static");
});

test("generated specs with urls, denied keys, bad numbers, or too many parts fall back to the schematic", () => {
  const cases: { spec: unknown; reason: RegExp }[] = [
    { spec: { primitives: [{ shape: "box", dimensions: [1, 1, 1], texture: "https://example.invalid/a.png" }] }, reason: /rejected/ },
    { spec: { primitives: [{ shape: "box", dimensions: [1, 1, 1], map: "//cdn.example/a.png" }] }, reason: /rejected/ },
    { spec: { script: "alert(1)", primitives: [{ shape: "box", dimensions: [1, 1, 1] }] }, reason: /rejected/ },
    { spec: { primitives: [{ shape: "box", dimensions: [1, 1, 1], position: [Number.NaN, 0, 0] }] }, reason: /rejected/ },
    { spec: { primitives: [] }, reason: /Schematic block/ },
    { spec: null, reason: /not treated as a press/ },
    {
      spec: { primitives: Array.from({ length: 49 }, () => ({ shape: "box", dimensions: [0.2, 0.2, 0.2] })) },
      reason: /rejected/,
    },
    { spec: { primitives: [{ shape: "imported-mesh", dimensions: [1, 1, 1] }] }, reason: /rejected/ },
  ];
  for (const item of cases) {
    const visual = resolveVisual({ id: "X", classSource: "unavailable", generatedSpec: item.spec, placed: true }, "full");
    assert.equal(visual.tier, "schematic", JSON.stringify(item.spec));
    assert.equal(visual.assetId, "X");
    assert.match(visual.reason, item.reason);
  }
});

test("a segment request over the triangle budget is rejected and not drawn", () => {
  const spec = {
    primitives: Array.from({ length: 8 }, () => ({
      shape: "torus",
      dimensions: [1, 0.2],
      segments: 128,
      tubularSegments: 128,
    })),
  };
  const visual = resolveVisual({ id: "BOMB", classSource: "unavailable", generatedSpec: spec, placed: true }, "full");
  assert.equal(visual.tier, "schematic");
  assert.match(visual.reason, /rejected/);
  assert.ok(estimateTriangles(visual.parts) < TRIANGLE_BUDGET);
});

test("nothing is drawn as running, and an unplaced asset is not on the line", () => {
  const hidden = declared("FDR-9", "feeder", false);
  assert.equal(hidden.tier, "list");
  assert.equal(hidden.drawn, false);
  assert.equal(hidden.parts.length, 0);
  for (const signal of ["present", "absent", "unknown"] as const) {
    assert.equal(runningAppearance({ placed: true, signal, declared: true }).running, false);
  }
  assert.match(runningAppearance({ placed: false, signal: "present", declared: false }).reason, /not a running motor/);
});

test("scene rebuild follows placement, theme, detail, and model identity", () => {
  const scene = { placement: "a@0,0", theme: "light" as const, detail: "full" as const, models: "m" };
  const look = { selectedId: null, markers: "a:no-signal" };
  assert.equal(renderChange(null, { scene, look }), "rebuild");
  assert.equal(renderChange({ scene, look }, { scene, look }), "none");
  assert.equal(renderChange({ scene, look }, { scene, look: { ...look, selectedId: "a" } }), "materials");
  assert.equal(renderChange({ scene, look }, { scene, look: { ...look, markers: "a:incident" } }), "materials");
  assert.equal(renderChange({ scene, look }, { scene: { ...scene, placement: "a@1,0" }, look }), "rebuild");
  assert.equal(renderChange({ scene, look }, { scene: { ...scene, theme: "dark" }, look }), "rebuild");
  assert.equal(renderChange({ scene, look }, { scene: { ...scene, detail: "reduced" }, look }), "rebuild");
  assert.equal(renderChange({ scene, look }, { scene: { ...scene, models: "n" }, look }), "rebuild");
  const visual = declared("PRS-1", "press");
  const stamp = modelStamp([visual]);
  assert.equal(stamp, modelStamp([{ assetId: visual.assetId, tier: visual.tier, geometryKey: visual.geometryKey }]));
  assert.equal(stamp.includes("selected"), false);
});

test("shared geometry is cached by model identity, and tenant content is not", () => {
  const disposed: string[] = [];
  const cache = createRefCache<{ dispose: () => void; id: string }>();
  const first = cache.acquire("press", true, () => ({ id: "a", dispose: () => disposed.push("a") }));
  const second = cache.acquire("press", true, () => ({ id: "b", dispose: () => disposed.push("b") }));
  assert.equal(first, second);
  assert.equal(cache.size(), 1);
  cache.release("press", true, { id: "other", dispose: () => disposed.push("other") });
  assert.equal(cache.size(), 1);
  assert.deepEqual(disposed, []);
  cache.release("press", true, first);
  assert.equal(cache.size(), 1);
  cache.release("press", true, second);
  assert.equal(cache.size(), 0);
  assert.deepEqual(disposed, ["a"]);
  const local = cache.acquire("org-secret-mesh", false, () => ({ id: "secret", dispose: () => disposed.push("secret") }));
  assert.equal(cache.size(), 0);
  assert.equal(isSharedModel("org-secret-mesh"), false);
  assert.equal(isSharedModel(PILOT_MODEL_ID), true);
  assert.equal(isSharedModel(SCHEMATIC_MODEL_ID), true);
  cache.release("org-secret-mesh", false, local);
  assert.deepEqual(disposed, ["a", "secret"]);
  const visual = declared("PRS-1", "press");
  const part = visual.parts[0];
  assert.ok(part);
  assert.equal(geometryCacheKey(visual.modelId, visual.geometryKey, part).includes(visual.assetId), false);
});

test("ten canvas open and close cycles leave the ledger at zero", () => {
  resetCanvasLedger();
  for (let index = 0; index < 10; index += 1) {
    noteCanvasOpened();
    noteCanvasClosed();
  }
  assert.equal(openCanvasCount(), 0);
  for (let index = 0; index < 10; index += 1) noteCanvasOpened();
  for (let index = 0; index < 10; index += 1) noteCanvasClosed();
  assert.equal(openCanvasCount(), 0);
  noteCanvasClosed();
  assert.equal(openCanvasCount(), 0);
});

test("clipping, pixel ratio, and pause stay inside the design caps", () => {
  const clip = cameraClipping(18, 12);
  assert.ok(clip.near < clip.far);
  assert.ok(Number.isFinite(clip.near) && Number.isFinite(clip.far));
  assert.ok(clip.far >= 18 + 12);
  assert.equal(cappedPixelRatio(3, "full"), PIXEL_RATIO_CAP);
  assert.equal(PIXEL_RATIO_CAP, 1.5);
  assert.equal(cappedPixelRatio(3, "reduced"), REDUCED_PIXEL_RATIO_CAP);
  assert.equal(cappedPixelRatio(1.25, "full"), 1.25);
  assert.equal(cappedPixelRatio(Number.NaN, "full"), 1);
  assert.equal(initialDetail(true), "reduced");
  assert.equal(initialDetail(false), "full");
  assert.equal(shouldDraw({ hidden: false, intersecting: true, contextLost: false }), true);
  assert.equal(shouldDraw({ hidden: true, intersecting: true, contextLost: false }), false);
  assert.equal(shouldDraw({ hidden: false, intersecting: false, contextLost: false }), false);
  assert.equal(shouldDraw({ hidden: false, intersecting: true, contextLost: true }), false);
});

test("family meshes match Three.js triangle counts and stay under the budgets", () => {
  const press = familyRecipe(PILOT_MODEL_ID, "full");
  const reduced = familyRecipe(PILOT_MODEL_ID, "reduced");
  const feeder = familyRecipe(FEEDER_MODEL_ID, "full");
  const conveyor = familyRecipe(CONVEYOR_MODEL_ID, "full");
  assert.ok(press && reduced && feeder && conveyor);
  let pressBytes = 0;
  for (const recipe of [press, reduced, feeder, conveyor]) {
    let counted = 0;
    for (const part of recipe.parts) {
      const geometry = makeGeometry(part);
      const actual = trianglesOf(geometry);
      assert.equal(actual, partTriangles(part), `${recipe.modelId} ${part.name}`);
      counted += actual;
      if (recipe === press) pressBytes += bufferBytes(geometry);
      geometry.dispose();
    }
    assert.equal(counted, estimateTriangles(recipe.parts));
    assert.ok(counted < TRIANGLE_BUDGET, `${recipe.modelId} ${counted}`);
  }
  assert.ok(estimateTriangles(reduced.parts) < estimateTriangles(press.parts));
  assert.ok(pressBytes < COMPRESSED_MESH_BUDGET_BYTES);
  assert.equal(COMPRESSED_MESH_BUDGET_BYTES, 3 * 1024 * 1024);
});

test("family parts sit inside their stated bounds, and the schematic contact plane stays close", () => {
  const families = [PILOT_MODEL_ID, FEEDER_MODEL_ID, CONVEYOR_MODEL_ID];
  for (const modelId of families) {
    const recipe = familyRecipe(modelId, "full");
    assert.ok(recipe);
    const box = worldBounds(recipe.parts);
    const slack = 0.02;
    assert.ok(box.min.y >= -slack, `${modelId} minY ${box.min.y}`);
    assert.ok(box.max.y <= recipe.bounds.height + slack, `${modelId} maxY ${box.max.y}`);
    assert.ok(box.min.x >= -recipe.bounds.width / 2 - slack, `${modelId} minX ${box.min.x}`);
    assert.ok(box.max.x <= recipe.bounds.width / 2 + slack, `${modelId} maxX ${box.max.x}`);
    assert.ok(box.min.z >= -recipe.bounds.depth / 2 - slack, `${modelId} minZ ${box.min.z}`);
    assert.ok(box.max.z <= recipe.bounds.depth / 2 + slack, `${modelId} maxZ ${box.max.z}`);
  }
  const schematic = familyRecipe(SCHEMATIC_MODEL_ID, "full");
  assert.ok(schematic);
  const block = worldBounds(schematic.parts);
  assert.ok(block.max.x <= schematic.bounds.width / 2 + 0.25);
  assert.ok(block.max.z <= schematic.bounds.depth / 2 + 0.25);
});

test("selection, hazard paint, and the warning lamp are different colours", () => {
  assert.notEqual(SELECTION_COLOR, HAZARD_AMBER);
  assert.notEqual(SELECTION_COLOR, lampColor("warning"));
  assert.notEqual(HAZARD_AMBER, lampColor("warning"));
  assert.notEqual(lampColor("incident"), lampColor("healthy"));
  assert.equal(lampColor("no-signal"), 0x6d7c80);
  const press = familyRecipe(PILOT_MODEL_ID, "full");
  assert.ok(press);
  assert.ok(press.parts.some((part) => part.material === "hazard-amber"));
  assert.equal(press.parts.filter((part) => part.material === "lamp").length, 1);
});

test("hits use the asset id, and the stage does not load textures or rebuild on selection", () => {
  assert.equal(selectionFromHit("PRS-1", ["FDR-1", "PRS-1"]), "PRS-1");
  assert.equal(selectionFromHit("other", ["PRS-1"]), null);
  assert.equal(selectionFromHit(12, ["PRS-1"]), null);
  assert.match(stageSource, /noteCanvasOpened\(/);
  assert.match(stageSource, /noteCanvasClosed\(/);
  assert.match(stageSource, /createRefCache/);
  assert.match(stageSource, /isSharedModel/);
  assert.match(stageSource, /shouldDraw/);
  assert.match(stageSource, /cappedPixelRatio/);
  assert.doesNotMatch(stageSource, /TextureLoader|GLTFLoader|https?:\/\/|forceContextLoss/);
  assert.match(stageSource, /new THREE\.BoxGeometry\(part\.size\[0\]/);
  assert.match(stageSource, /new THREE\.CylinderGeometry/);
  const deps = floorSource.match(/controller\.dispose\(\);\s*\n\s*\/\/[\s\S]*?\}, \[([^\]]+)\]/);
  assert.ok(deps, "mount effect dependencies");
  assert.equal(deps[1]?.includes("selectedId"), false);
  assert.match(deps[1] ?? "", /signature, theme, detail, modelSignature, failed/);
  assert.match(pageSource, /classSource: "unavailable"/);
  assert.match(pageSource, /declaredClass: null/);
  assert.doesNotMatch(pageSource, /declaredClass: machine\.archetype/);
});

test("tier summary names illustrative family models and does not call a schematic a press", () => {
  const visuals: ResolvedVisual[] = [
    declared("PRS-1", "hydraulic_press"),
    resolveVisual({ id: "loose", placed: false }, "full"),
    resolveVisual({ id: "box", classSource: "unavailable", placed: true }, "full"),
  ];
  const text = tierSummary(visuals);
  assert.match(text, /1 reviewed family model \(illustrative\)/);
  assert.match(text, /1 schematic/);
  assert.match(text, /1 not drawn/);
  assert.match(text, /Amber and black stripes are hazard paint, not a warning/);
  assert.doesNotMatch(text, /press is running|healthy press/);
  const schematicOnly = tierSummary([resolveVisual({ id: "box", classSource: "unavailable", placed: true }, "full")]);
  assert.match(schematicOnly, /No declared class, so blocks stay schematic/);
  assert.doesNotMatch(schematicOnly, /hazard paint/);
});
