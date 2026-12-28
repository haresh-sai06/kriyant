/**
 * One WebGL illustration for an authored assembly.
 * Local poses come from inspect.ts. This file does not compose a second explosion.
 * The camera is placed once and is not moved when poses update.
 */

import * as THREE from "three";
import { PIXEL_RATIO_CAP, cameraClipping } from "@/lib/spatial/hero";
import type { Vec3 } from "@/lib/spatial/inspect";

export interface ScenePart {
  id: string;
  name: string;
  parentId: string | null;
  position: Vec3;
  rotation: Vec3;
  transparent: boolean;
  selected: boolean;
}

export interface SceneHandle {
  update(parts: readonly ScenePart[]): void;
  dispose(): void;
}

export function mountInspectionScene(
  host: HTMLElement,
  parts: readonly ScenePart[],
  options: { span: number; onPick: (partId: string) => void; onLost: () => void },
): SceneHandle {
  const width = Math.max(1, host.clientWidth);
  const height = Math.max(220, host.clientHeight || 320);
  const span = Math.max(options.span, 0.5);
  const distance = Math.max(span * 2.8, 2.4);
  const clip = cameraClipping(distance, span);
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PIXEL_RATIO_CAP));
  renderer.setSize(width, height);
  host.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, width / height, clip.near, clip.far);
  // Eye on +z, up is +y, looking toward the origin. Placed once.
  camera.position.set(0, span * 0.35, distance);
  camera.up.set(0, 1, 0);
  camera.lookAt(0, span * 0.15, 0);
  scene.add(new THREE.AmbientLight(0xffffff, 0.85));
  const light = new THREE.DirectionalLight(0xffffff, 0.55);
  light.position.set(2, 4, 3);
  scene.add(light);

  const root = new THREE.Group();
  scene.add(root);
  const nodes = new Map<string, THREE.Mesh>();
  const geometry = new THREE.BoxGeometry(0.35, 0.35, 0.35);
  const materials: THREE.MeshStandardMaterial[] = [];

  const materialFor = (part: ScenePart) => {
    const material = new THREE.MeshStandardMaterial({
      color: part.selected ? 0x006e65 : 0x5d6b70,
      roughness: 0.62,
      metalness: 0.08,
      transparent: part.transparent,
      opacity: part.transparent ? 0.38 : 1,
      depthWrite: !part.transparent,
    });
    materials.push(material);
    return material;
  };

  const rebuild = (next: readonly ScenePart[]) => {
    nodes.forEach((mesh) => {
      mesh.removeFromParent();
      const material = mesh.material;
      if (material instanceof THREE.Material) {
        material.dispose();
        const index = materials.indexOf(material as THREE.MeshStandardMaterial);
        if (index >= 0) materials.splice(index, 1);
      }
    });
    nodes.clear();
    for (const part of next) {
      const mesh = new THREE.Mesh(geometry, materialFor(part));
      mesh.name = part.id;
      mesh.userData.partId = part.id;
      mesh.position.set(part.position[0], part.position[1], part.position[2]);
      mesh.rotation.set(part.rotation[0], part.rotation[1], part.rotation[2]);
      nodes.set(part.id, mesh);
    }
    for (const part of next) {
      const mesh = nodes.get(part.id);
      if (!mesh) continue;
      const parent = part.parentId ? nodes.get(part.parentId) : root;
      (parent ?? root).add(mesh);
    }
    renderer.render(scene, camera);
  };

  rebuild(parts);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const onClick = (event: MouseEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects([...nodes.values()], false)[0];
    const partId = hit?.object.userData.partId;
    if (typeof partId === "string") options.onPick(partId);
  };
  renderer.domElement.addEventListener("click", onClick);

  const onLost = (event: Event) => {
    event.preventDefault();
    options.onLost();
  };
  renderer.domElement.addEventListener("webglcontextlost", onLost);

  const observer = new ResizeObserver(() => {
    const nextWidth = Math.max(1, host.clientWidth);
    const nextHeight = Math.max(220, host.clientHeight || 320);
    renderer.setSize(nextWidth, nextHeight);
    camera.aspect = nextWidth / nextHeight;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  });
  observer.observe(host);

  return {
    update(next) {
      rebuild(next);
    },
    dispose() {
      observer.disconnect();
      renderer.domElement.removeEventListener("click", onClick);
      renderer.domElement.removeEventListener("webglcontextlost", onLost);
      geometry.dispose();
      materials.forEach((material) => material.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
