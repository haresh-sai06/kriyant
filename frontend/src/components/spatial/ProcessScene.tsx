"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import * as T from "three";
import type { FloorAssetInput, FloorLayout } from "@/lib/spatial/floor";
import css from "./process.module.css";

export const sample = ["Mixer 01", "Pump 02", "Filler 03", "Packing 04"].map(
  (name, i) => ({
    name,
    id: "sample-" + i,
    kind: name.toLowerCase(),
    status: i === 1 ? "Rising vibration" : "",
  }),
);
type Station = (typeof sample)[number];
const teal = 0x137c77,
  white = 0xeeeae1,
  steel = 0x99abb2,
  dark = 0x253e44,
  gold = 0xffac36;
const half = Math.PI / 2;

function model(unit: Station) {
  const root = new T.Group();
  const spin: T.Object3D[] = [];
  function part(
    g: T.BufferGeometry,
    c: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    rz = 0,
    alpha = 1,
  ) {
    const m = new T.Mesh(
      g,
      new T.MeshStandardMaterial({
        color: c,
        metalness: c === steel ? 0.58 : 0.16,
        roughness: 0.38,
        opacity: alpha,
        transparent: alpha < 1,
      }),
    );
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    root.add(m);
    return m;
  }
  const box = (
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    a = 1,
  ) => part(new T.BoxGeometry(w, h, d), c, x, y, z, 0, 0, a);
  const cyl = (
    c: number,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    rz = 0,
    rx = 0,
  ) => part(new T.CylinderGeometry(r, r, h, 32), c, x, y, z, rx, rz);
  const tube = (points: number[][], radius: number, c: number) =>
    part(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(
          points.map(([x, y, z]) => new T.Vector3(x, y, z)),
        ),
        32,
        radius,
        10,
        false,
      ),
      c,
      0,
      0,
      0,
    );
  const k = unit.kind;
  box(dark, 0, 0.08, 0, 2.1, 0.16, 1.55);
  if (/mixer|tank|vessel|reactor|silo/.test(k)) {
    for (const x of [-0.63, 0.63])
      for (const z of [-0.44, 0.44]) cyl(steel, x, 0.48, z, 0.066, 0.86);
    cyl(steel, 0, 1.65, 0, 0.87, 1.72);
    for (const y of [0.84, 2.48]) cyl(white, 0, y, 0, 0.91, 0.085);
    part(new T.SphereGeometry(0.86, 32, 20), steel, 0, 2.5, 0).scale.y = 0.29;
    cyl(teal, 0, 2.94, 0, 0.24, 0.5);
    cyl(dark, 0, 3.22, 0, 0.27, 0.08);
    box(dark, 0, 1.68, 0.87, 0.22, 1.25, 0.05);
    box(0x58f1c1, 0, 1.49, 0.91, 0.11, 0.78, 0.03);
    tube(
      [
        [0.74, 1.64, 0],
        [1.15, 1.64, 0],
        [1.22, 0.85, 0],
        [1.42, 0.85, 0],
      ],
      0.09,
      steel,
    );
  } else if (/pump|motor|compressor|turbine/.test(k)) {
    box(teal, 0, 0.27, 0, 1.82, 0.22, 0.93);
    cyl(teal, 0.37, 0.84, 0, 0.49, 1.18, half);
    for (let i = 0; i < 12; i++)
      cyl(dark, 0.04 + i * 0.074, 0.84, 0, 0.505, 0.024, half);
    cyl(teal, -0.57, 0.85, 0, 0.61, 0.56, half);
    cyl(steel, -0.91, 0.85, 0, 0.27, 0.22, half);
    cyl(teal, -0.55, 1.4, 0, 0.15, 0.43);
    cyl(steel, -0.55, 1.64, 0, 0.235, 0.07);
    const rotor = part(
      new T.TorusGeometry(0.32, 0.055, 8, 24),
      steel,
      -0.53,
      0.85,
      0.63,
    );
    spin.push(rotor);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const blade = box(
        white,
        0.16 * Math.cos(a),
        0.16 * Math.sin(a),
        0.01,
        0.29,
        0.06,
        0.04,
      );
      blade.rotation.z = a + 0.25;
      rotor.add(blade);
    }
  } else if (/robot|arm|weld/.test(k)) {
    cyl(teal, 0, 0.38, 0, 0.62, 0.45);
    const joints = [
      [-0.1, 0.68, 0],
      [-0.64, 2.01, 0],
      [0.74, 2.48, 0],
      [1, 1.86, 0],
    ];
    joints.forEach(([x, y, z], i) => {
      cyl(dark, x, y, z, i === 3 ? 0.14 : 0.26, 0.51, 0, half);
      cyl(teal, x, y, 0.265, 0.13, 0.05, 0, half);
      if (i) {
        const [a, b] = joints[i - 1];
        box(
          white,
          (x + a) / 2,
          (y + b) / 2,
          0,
          Math.hypot(x - a, y - b),
          0.34,
          0.36,
        ).rotation.z = Math.atan2(y - b, x - a);
      }
    });
  } else if (/pack|conveyor|belt|transfer/.test(k)) {
    for (const x of [-0.8, 0.8])
      for (const z of [-0.54, 0.54]) box(steel, x, 0.51, z, 0.11, 0.82, 0.11);
    for (const z of [-0.55, 0.55]) box(teal, 0, 0.9, z, 2.36, 0.22, 0.1);
    for (let i = 0; i < 12; i++)
      cyl(steel, -1.1 + i * 0.2, 0.96, 0, 0.09, 1.04, 0, half);
    if (/pack/.test(k)) {
      box(0xc68a53, 0.43, 1.43, 0, 1, 0.76, 0.94);
      for (const z of [-0.58, 0.58])
        box(0xe9b77d, 0.43, 1.95, z, 1, 0.42, 0.04).rotation.x = z;
    }
  } else {
    const press = /press|stamp/.test(k),
      fill = /fill|bottl/.test(k);
    box(white, 0, 0.54, 0, 2.1, 0.8, 1.47);
    for (const x of [-0.94, 0.94]) box(teal, x, 1.69, 0, 0.21, 1.57, 1.44);
    box(white, 0, 2.56, 0, 2.14, 0.34, 1.54);
    box(dark, 0, 1.63, -0.67, 1.79, 1.5, 0.1);
    box(teal, 0, 2.56, 0.78, 1.52, 0.12, 0.05);
    for (const x of fill ? [-0.58, 0, 0.58] : [0]) {
      cyl(steel, x, 2.1, 0, press ? 0.24 : 0.11, 0.64);
      cyl(fill ? gold : teal, x, 1.77, 0, 0.1, 0.16);
    }
    if (press) box(gold, 0, 1.64, 0, 1.72, 0.29, 1.32);
    else box(0x8ee6ef, 0, 1.67, 0.68, 1.64, 1.41, 0.04, 0.18);
    box(dark, 0.46, 0.56, 0.76, 0.74, 0.4, 0.035);
    box(0x64e2bf, 0.46, 0.58, 0.79, 0.59, 0.21, 0.025);
  }
  return { root, spin };
}

export function ProcessScene({
  assets,
  links,
  selected,
  onSelect,
  onInspect,
  onList,
  inspecting,
  demo,
  setDemo,
  picked,
  setPicked,
}: {
  demo: boolean;
  setDemo: (d: boolean) => void;
  picked: string;
  setPicked: (id: string) => void;
  assets: readonly FloorAssetInput[];
  links: FloorLayout["links"];
  selected: string | null;
  onSelect: (id: string) => void;
  onInspect: () => void;
  onList: () => void;
  inspecting: boolean;
}) {
  const [mode, setMode] = useState("Flow"),
    [playing, setPlaying] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (inspecting) setMode("Inspect");
  }, [inspecting]);
  const [page, setPage] = useState(0);
  const active = demo ? picked : selected;
  const view = mode;
  const units = useMemo(
    () =>
      demo
        ? sample
        : assets.map((a) => ({
            name: a.name,
            id: a.id,
            kind: (a.declaredClass || a.name).toLowerCase(),
            status: a.openIncidentIds.length
              ? "Incident"
              : a.warning
                ? "Warning"
                : a.signal !== "present"
                  ? "No signal"
                  : "",
          })),
    [assets, demo],
  );
  const start = Math.min(page, Math.floor((units.length - 1) / 5)) * 5;
  const visible = useMemo(() => units.slice(start, start + 5), [units, start]);
  const connections = useMemo(
    () =>
      demo
        ? sample
            .slice(1)
            .map((s, i) => ({ source: sample[i].id, target: s.id }))
        : links,
    [demo, links],
  );
  const affected = new Set<string>();
  if (active && view === "Impact") {
    const queue = [active];
    for (const id of queue)
      for (const link of connections)
        if (
          link.source === id &&
          !affected.has(link.target) &&
          link.target !== active
        ) {
          affected.add(link.target);
          queue.push(link.target);
        }
  }
  const canvas = useRef<HTMLCanvasElement>(null),
    labels = useRef<HTMLDivElement>(null);
  const state = useRef({ active, view, playing, affected });
  state.current = { active, view, playing, affected };
  const pick = (id: string) => {
    if (demo) setPicked(id);
    else onSelect(id);
  };
  const choose = useRef(pick);
  choose.current = pick;
  useEffect(() => {
    if (!canvas.current || !visible.length) return;
    setFailed(false);
    const el = canvas.current;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({
        canvas: el,
        alpha: true,
        antialias: true,
      });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const scene = new T.Scene(),
      camera = new T.OrthographicCamera();
    scene.add(new T.HemisphereLight(0xffffff, 0xb8caca, 2.05));
    const sun = new T.DirectionalLight(0xfff6ec, 3.1);
    sun.position.set(4, 7, 5);
    scene.add(sun);
    const rig = new T.Group();
    scene.add(rig);
    const width = visible.length * 3.4;
    const base = new T.Mesh(
      new T.BoxGeometry(width, 0.22, 2.96),
      new T.MeshStandardMaterial({ color: 0xe5e8e6 }),
    );
    base.position.y = -0.12;
    rig.add(base);
    const items = visible.map((u, i) => {
      const obj = model(u);
      obj.root.position.x = (i - (visible.length - 1) / 2) * 3.4;
      rig.add(obj.root);
      return { ...obj, ...u };
    });
    const moving: T.Mesh[] = [];
    connections.forEach((c) => {
      const a = items.find((m) => m.id === c.source),
        b = items.find((m) => m.id === c.target);
      if (!a || !b || a === b) return;
      const x = a.root.position.x,
        y = b.root.position.x,
        level = demo && b === items[3] ? 1 : 0.85;
      const path = new T.CatmullRomCurve3([
        new T.Vector3(x, level, 0),
        new T.Vector3((x + y) / 2, level, Math.abs(y - x) > 4 ? 1.54 : 0),
        new T.Vector3(y, level, 0),
      ]);
      const belt = demo && level === 1;
      const pipe = new T.Mesh(
        belt
          ? new T.BoxGeometry(3.4, 0.12, 0.78)
          : new T.TubeGeometry(path, 40, 0.095, 10, false),
        new T.MeshStandardMaterial({ color: steel }),
      );
      if (belt) pipe.position.set((x + y) / 2, level, 0);
      rig.add(pipe);
      if (demo)
        for (let i = 0; i < 4; i++) {
          const m = new T.Mesh(
            belt
              ? new T.CylinderGeometry(0.105, 0.11, 0.39, 16)
              : new T.SphereGeometry(0.11, 12, 8),
            new T.MeshStandardMaterial({ color: belt ? white : 0x00ffba }),
          );
          m.userData = { path, t: i / 4, belt };
          moving.push(m);
          rig.add(m);
        }
    });
    const surfaces: {
      mesh: T.Mesh;
      mat: T.MeshStandardMaterial;
      color: T.Color;
      alpha: number;
      edge: T.LineSegments;
      owner?: (typeof items)[number];
    }[] = [];
    const meshes: T.Mesh[] = [];
    rig.traverse((obj) => {
      if (obj instanceof T.Mesh) meshes.push(obj);
    });
    for (const mesh of meshes) {
      const owner = items.find((i) => i.root.getObjectById(mesh.id));
      const mat = mesh.material as T.MeshStandardMaterial;
      const edge = new T.LineSegments(
        new T.EdgesGeometry(mesh.geometry, 32),
        new T.LineBasicMaterial({ transparent: true }),
      );
      mesh.add(edge);
      if (owner) mesh.userData.station = owner.id;
      surfaces.push({
        mesh,
        mat,
        color: mat.color.clone(),
        alpha: mat.opacity,
        edge,
        owner,
      });
    }
    const heights = items.map((m) => new T.Box3().setFromObject(m.root).max.y);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0,
      last = 0,
      elapsed = 0,
      sweep = 0,
      focus = 0,
      zoom = 1;
    const resize = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      const span = Math.max(5.5, ((width + 1.1) * h) / w);
      camera.top = span / 2;
      camera.bottom = -span / 2;
      camera.right = (span * w) / h / 2;
      camera.left = -camera.right;
      camera.near = 0.1;
      camera.far = 100;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    const ray = new T.Raycaster();
    function click(e: MouseEvent) {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          1 - ((e.clientY - r.top) / r.height) * 2,
        ),
        camera,
      );
      const hit = ray
        .intersectObjects(meshes, false)
        .find((h) => h.object.userData.station);
      if (hit) choose.current(hit.object.userData.station);
    }
    el.addEventListener("click", click);
    let lastSignature = "",
      settledAt = 0;
    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      if (document.hidden || now - last < 32) return;
      const signature = [
        state.current.active,
        state.current.view,
        state.current.playing,
        el.width,
        el.height,
        reduced.matches,
      ].join("|");
      const idle = !demo || !state.current.playing || reduced.matches;
      if (
        idle &&
        signature === lastSignature &&
        now - last < 150 &&
        now - settledAt > 1400
      )
        return;
      if (signature !== lastSignature) settledAt = now;
      lastSignature = signature;
      const dt = Math.min(0.06, (now - last) / 1000);
      last = now;
      const { active, view, playing, affected } = state.current;
      const target = view === "Flow" ? 0 : 1;
      const rate = reduced.matches ? 1 : Math.min(1, dt * 6);
      sweep +=
        Math.sign(target - sweep) *
        Math.min(Math.abs(target - sweep), reduced.matches ? 1 : dt * 1.25);
      const chosen = items.find((i) => i.id === active);
      const close = view === "Inspect" && chosen;
      focus += ((close ? close.root.position.x : 0) - focus) * rate;
      zoom += ((close ? Math.min(camera.top / 2.05, 1.65) : 1) - zoom) * rate;
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      camera.position.set(focus + 3, 6.8, 16);
      camera.lookAt(focus, 1.43, 0);
      camera.updateMatrixWorld();
      el.parentElement?.parentElement?.style.setProperty(
        "--scan",
        sweep * 124 - 12 + "%",
      );
      if (demo && playing && !reduced.matches) elapsed += dt;
      moving.forEach((m) => {
        m.position.copy(
          m.userData.path.getPoint((elapsed * 0.18 + m.userData.t) % 1),
        );
        if (m.userData.belt) m.position.y += 0.28;
      });
      items.forEach((m, i) => {
        m.spin.forEach((s) => (s.rotation.z = elapsed * 3));
        const p = new T.Vector3(m.root.position.x, heights[i] + 0.2, 0).project(
          camera,
        );
        const tag = labels.current?.children[i] as HTMLElement | undefined;
        if (tag) {
          tag.style.left = 50 + p.x * 50 + "%";
          tag.style.top = 50 - p.y * 50 + "%";
          tag.hidden = !!close && close !== m;
          tag.style.top =
            Math.max(54, ((50 - p.y * 50) * el.clientHeight) / 100 - 10) + "px";
        }
      });
      for (const { mesh, mat, color, alpha, edge, owner } of surfaces) {
        const id = owner?.id;
        const t = T.MathUtils.clamp(
          (sweep * 1.4 - 0.7 - (owner?.root.position.x ?? 0) / width) * 5 + 0.5,
          0,
          1,
        );
        const hot =
          owner?.status === "Incident"
            ? 0xf05549
            : owner?.status === "Warning" ||
                owner?.status === "Rising vibration"
              ? gold
              : 0x46ffdf;
        const highlight =
          id && affected.has(id) && hot === 0x46ffdf ? gold : hot;
        mat.color
          .copy(color)
          .lerp(
            new T.Color(mesh === base ? 0x082930 : hot).multiplyScalar(
              mesh === base ? 1 : 0.31,
            ),
            t,
          );
        mat.opacity =
          alpha *
          (1 -
            t *
              (mesh === base
                ? 0.04
                : close && owner && owner.id !== active
                  ? 0.91
                  : 0.72));
        mat.transparent = mat.opacity < 1;
        mat.depthWrite = !mat.transparent;
        const line = edge.material as T.LineBasicMaterial;
        line.color.set(t > 0.5 ? highlight : hot === gold ? gold : 0x007d77);
        line.opacity =
          close && id && id !== active
            ? 0.16
            : Math.max(id && id === active ? 0.55 : 0, t * 0.92);
        edge.visible = line.opacity > 0.01;
      }
      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      el.removeEventListener("click", click);
      rig.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.LineSegments) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, [visible, connections, demo]);
  const current = units.find((m) => m.id === active);
  return (
    <div className={css.stage} data-dark={!failed && view !== "Flow"}>
      <div className={css.tools}>
        <button
          disabled={inspecting}
          aria-pressed={demo}
          onClick={() => {
            setDemo(!demo);
            setPage(0);
            setMode("Flow");
          }}
        >
          {demo ? "Return to assets" : "Try simulation"}
        </button>
        <span>
          {demo
            ? "Illustrative simulation"
            : "Illustrative models · " +
              connections.length +
              " confirmed links"}
        </span>
        <div>
          {["Flow", "Inspect", "Impact"].map((v) => (
            <button
              key={v}
              aria-pressed={view === v}
              onClick={() => {
                if (v !== "Flow" && !current && visible[0]) pick(visible[0].id);
                setMode(v);
              }}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <div
        className={css.world}
        style={{ display: failed ? "none" : undefined }}
      >
        <canvas ref={canvas} aria-label="Production line model" />
        <div ref={labels}>
          {visible.map((m) => (
            <button
              className={css.tag}
              data-risk={affected.has(m.id)}
              data-alert={!!m.status && m.status !== "No signal"}
              key={m.id}
              aria-pressed={active === m.id}
              onClick={() => pick(m.id)}
            >
              {m.name}
              {affected.has(m.id) && <small>Possible impact</small>}
              {m.status && <small>{m.status}</small>}
            </button>
          ))}
        </div>
        {failed && (
          <button className={css.fallback} onClick={onList}>
            3D unavailable · Open list
          </button>
        )}
      </div>
      {failed && (
        <div className={css.tools}>
          3D unavailable{" "}
          {visible.map((m) => (
            <button key={m.id} onClick={() => pick(m.id)}>
              {m.name} {m.status}
            </button>
          ))}
        </div>
      )}
      <div className={css.tools}>
        {units.length > 5 && (
          <button
            onClick={() =>
              setPage((start / 5 + 1) % Math.ceil(units.length / 5))
            }
          >
            Next group
          </button>
        )}
        {demo && (
          <button onClick={() => setPlaying(!playing)}>
            {playing ? "Pause" : "Play"}
          </button>
        )}
        <span aria-live="polite">
          {view === "Impact"
            ? affected.size
              ? "Potential downstream impact · " +
                units
                  .filter((m) => affected.has(m.id))
                  .map((m) => m.name)
                  .join(", ")
              : "No downstream links recorded"
            : current
              ? current.name + " · " + (current.status || "Selected")
              : "Select equipment to inspect"}
        </span>
        {!demo && current && <button onClick={onInspect}>View evidence</button>}
        {!demo && <button onClick={onList}>Technical view</button>}
      </div>
    </div>
  );
}
