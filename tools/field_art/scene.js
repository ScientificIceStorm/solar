// Runs in the headless browser started by render.cjs.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { biobuzz } from "./biobuzz.js";
import { pinnacle } from "./pinnacle.js";

// Units are inches. x runs left to right, z towards the viewer, y up.
const TILT = 42 * Math.PI / 180;      // how far above the floor the camera looks from
const FIELD = { left: -74, width: 148, up: 60, height: 110, scale: 8 };
const SPRITE_SCALE = 20;
const SS = 3;                         // supersampling
const GAME = new URLSearchParams(location.search).get("game"), PINNACLE = GAME === "pinnacle";
const TILE = 23.45;                   // RECF Pinnacle is laid out on the tile lines

const post = (name, body) => fetch(`/${name}`, { method: "POST", body });

function floorTexture() {
  const size = 2048, c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d"), half = 70.3;
  const at = v => (v + half) / (half * 2) * size, len = v => v / (half * 2) * size;
  g.fillStyle = "#8b9092"; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    g.fillStyle = (i + j) % 2 ? "#8a8f91" : "#8e9395";
    g.fillRect(i * size / 6, j * size / 6, size / 6, size / 6);
  }
  g.strokeStyle = "rgba(40,46,50,.35)"; g.lineWidth = len(.18);
  for (let i = 1; i < 6; i++) {
    const p = i * size / 6;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
  }
  const line = (color, width, ...points) => {
    g.strokeStyle = color; g.lineWidth = len(width); g.lineJoin = "miter"; g.lineCap = "butt";
    g.beginPath(); points.forEach(([x, z], i) => g[i ? "lineTo" : "moveTo"](at(x), at(z))); g.stroke();
  };
  const white = "#f4f5f5", inner = 23.5, mid = inner / 2, edge = 59, stop = 58.4;
  g.save();
  if (PINNACLE) {
    // Zone lines, on the tile closer to the middle.
    for (const s of [-1, 1]) {
      line(white, 1, [s * (TILE - .5), -70.3], [s * (TILE - .5), 70.3]);
      line(white, 1, [-TILE + 1, s * (TILE - .5)], [TILE - 1, s * (TILE - .5)]);
    }
  } else {
  line(white, 1, [0, -inner], [inner, 0], [0, inner], [-inner, 0], [0, -inner], [inner, 0]);
  line(white, 1, [stop, -stop], [mid, -mid]);
  line(white, 1, [-stop, stop], [-mid, mid]);
  for (const off of [-.85, .85]) {
    // Each of the pair stops where it meets the coloured tape and the diamond.
    line(white, .8, [-stop, -stop - 2 * off], [-mid + off, -mid - off]);
    line(white, .8, [stop, stop - 2 * off], [mid + off, mid - off]);
  }
  for (const s of [-1, 1]) {
    line("#d4122f", 1, [-edge, s * 71], [-edge, s * 46.6], [-71, s * 46.6]);
    line("#2f9fd8", 1, [edge, s * 71], [edge, s * 46.6], [71, s * 46.6]);
  }
  }
  g.restore();
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

async function main() {
  const { scene: field } = await new GLTFLoader().parseAsync(await (await fetch("/model.glb")).arrayBuffer(), "");
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = renderer.localClippingEnabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9896, 2.0));
  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(-70, 150, 90);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  Object.assign(key.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 400 });
  key.shadow.bias = -.0006; key.shadow.normalBias = .05; key.shadow.radius = 5;
  scene.add(key);

  const pin = field.getObjectByName("stack-pin"), cup = field.getObjectByName("stack-cup");
  field.remove(pin, cup);
  const smooth = node => node.traverse(m => {
    if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; m.material.metalness = 0; }
  });
  [field, pin, cup].forEach(smooth);
  // Only the goals cast shadows; the thin rails and loaders just add clutter.
  for (const node of field.children) if (node.name.startsWith("goal-")) node.traverse(m => { m.castShadow = true; });
  // The CAD floor, tape and perimeter are too simplified to show: draw them.
  const drop = [];
  for (const node of field.children) {
    if (node.name === "tape" || node.name.startsWith("field")) drop.push(node);
  }
  drop.forEach(node => field.remove(node));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140.6, 140.6),
    new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: .95 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  field.add(floor);
  const rail = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: .6 });
  const panel = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, transparent: true, opacity: .3, roughness: .3, depthWrite: false });
  const bar = (w, h, d, x, y, z, material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    field.add(mesh);
  };
  for (const s of [-1, 1]) {
    for (const [height, y] of [[1.3, 10.72], [1.3, .65]]) {
      bar(142.8, height, 1.1, 0, y, s * 70.85, rail);
      bar(1.1, height, 140.6, s * 70.85, y, 0, rail);
    }
    bar(140.6, 8.8, .3, 0, 5.7, s * 70.85, panel);
    bar(.3, 8.8, 140.6, s * 70.85, 5.7, 0, panel);
    for (const at of [-70.6, -23.5, 23.5, 70.6]) {
      bar(1.2, 8.8, 1.1, at, 5.7, s * 70.85, rail);
      bar(1.1, 8.8, 1.2, s * 70.85, 5.7, at, rail);
    }
  }
  // The perimeter parts are near black or white in the CAD viewer; lift the blacks a little.
  field.traverse(m => { if (m.isMesh && m !== floor) m.material.color.lerp(new THREE.Color(0x30353a), .12); });

  const pitch = new THREE.Box3().setFromObject(cup).getSize(new THREE.Vector3()).y;
  const paint = Object.fromEntries(Object.entries({ red: 0xd5122f, blue: 0x0a6fc9, yellow: 0xf6cf1a })
    .map(([name, color]) => [name, new THREE.MeshStandardMaterial({ color, roughness: .45 })]));

  // Renders a window of the view plane: `left`..`left+width` across and
  // `up`..`up-height` down, in inches from where `target` lands.
  async function shoot(name, target, { left, width, up, height, scale }, tilt = TILT, type = "image/webp", quality = .9) {
    const w = Math.round(width * scale), h = Math.round(height * scale);
    renderer.setSize(w * SS, h * SS, false);
    const camera = new THREE.OrthographicCamera(left, left + width, up, up - height, 1, 900);
    camera.position.copy(target).add(new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt)).multiplyScalar(400));
    if (tilt > 1.5) camera.up.set(0, 0, -1);
    camera.lookAt(target);
    renderer.render(scene, camera);
    const out = document.createElement("canvas");
    out.width = w; out.height = h;
    const g = out.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(renderer.domElement, 0, 0, w, h);
    await post(name, await new Promise(done => out.toBlob(done, type, quality)));
  }

  if (PINNACLE) {
    await pinnacle({ field, pin, cup, scene, shoot, paint, post, FIELD, TILE });
    return;
  }
  if (GAME === "biobuzz") {
    await biobuzz({ scene, shoot, paint, post, FIELD });
    return;
  }

  // The field, with the toggles as they start (yellow), then each toggle turned.
  const walls = ["far", "right", "near", "left"].map(wall => {
    const toggle = field.getObjectByName(`toggle-${wall}`), axis = new THREE.Vector3();
    axis[wall === "left" || wall === "right" ? "z" : "x"] = 1;
    const faces = toggle.children.map(face => {
      face.geometry.computeBoundingBox();
      return { color: face.material.color.clone(), center: face.geometry.boundingBox.getCenter(new THREE.Vector3()) };
    });
    const turn = hex => {
      const color = new THREE.Color(hex);
      const off = c => Math.abs(c.r - color.r) + Math.abs(c.g - color.g) + Math.abs(c.b - color.b);
      const face = faces.reduce((a, b) => off(b.color) < off(a.color) ? b : a);
      const lift = a => face.center.clone().applyAxisAngle(axis, a).y;
      toggle.setRotationFromAxisAngle(axis, [0, 2 * Math.PI / 3, -2 * Math.PI / 3].reduce((a, b) => lift(b) > lift(a) ? b : a));
    };
    turn(0xffff00);
    return { wall, turn, toggle };
  });
  scene.add(field);
  const zero = new THREE.Vector3();
  await shoot("field/field.webp", zero, FIELD);
  const cy = Math.cos(TILT), sy = Math.sin(TILT);
  for (const { wall, turn, toggle } of walls) {
    const { x, y, z } = toggle.position, across = wall === "far" || wall === "near";
    const box = { width: across ? 30 : 7, height: across ? 7 : 24, scale: FIELD.scale };
    box.left = Math.round((x - box.width / 2) * 8) / 8;
    box.up = Math.round((y * cy - z * sy + box.height / 2) * 8) / 8;
    for (const [owner, hex] of [["red", 0xd50032], ["blue", 0x0058b8]]) {
      turn(hex);
      await shoot(`field/toggle_${wall}_${owner}.webp`, zero, box);
    }
    turn(0xffff00);
  }
  for (const [name, x] of [["top", 0]]) await shoot(`images/override_field_${name}.jpg`, zero,
    { left: -72.25, width: 144.5, up: 72.25, height: 144.5, scale: 1024 / 144.5 }, Math.PI / 2 - 1e-4, "image/jpeg", .86);

  // Goals on their own, and each colour of pin sitting in them.
  scene.remove(field);
  key.shadow.camera.left = key.shadow.camera.bottom = -14;
  key.shadow.camera.right = key.shadow.camera.top = 14;
  key.shadow.camera.updateProjectionMatrix();
  const GOAL = { left: -4, width: 8, up: 9, height: 13, scale: SPRITE_SCALE };
  const PIN = { left: -2.5, width: 5, up: 4.5, height: 9, scale: SPRITE_SCALE };
  const kinds = { neutral: "goal-left-neutral", red: "goal-left-red", blue: "goal-right-blue", midfield: "goal-midfield" };
  const unit = color => {
    const mesh = pin.clone();
    mesh.traverse(m => { if (m.isMesh) m.material = paint[color]; });
    return mesh;
  };
  const heights = {};
  for (const [kind, name] of Object.entries(kinds)) {
    const goal = field.getObjectByName(name).clone();
    goal.position.set(0, 0, 0);
    // The plate under the tiles would stick out around the goal.
    goal.children.filter(m => m.geometry.boundingBox.max.y < 0).forEach(m => goal.remove(m));
    const height = heights[kind] = new THREE.Box3().setFromObject(goal).max.y;
    scene.add(goal);
    await shoot(`field/goal_${kind}.webp`, zero, GOAL);
    // Every goal holds a pin the same way, so one set of seated pins does.
    if (kind === "neutral") {
      const masks = [];
      goal.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.colorWrite = false; m.material.transparent = false; m.renderOrder = -1; masks.push(m); } });
      for (const color of Object.keys(paint)) {
        const mesh = unit(color);
        mesh.position.y = height + .08;
        scene.add(mesh);
        await shoot(`field/seat_${color}.webp`, mesh.position.clone(), PIN);
        scene.remove(mesh);
      }
    }
    scene.remove(goal);
  }
  for (const color of Object.keys(paint)) {
    const mesh = unit(color);
    scene.add(mesh);
    await shoot(`field/pin_${color}.webp`, zero, PIN);
    const cap = cup.clone();
    cap.position.y = -pitch / 2;
    scene.add(cap);
    // From half a pin lower, where the cup wraps the pin beneath.
    await shoot(`field/stack_${color}.webp`, zero, { ...PIN, height: 11 });
    scene.remove(mesh, cap);
  }
  console.log(pitch, heights);
  await post("done", JSON.stringify({ pitch, heights, tilt: TILT }));
}

main().catch(error => post("error", String(error?.stack ?? error)));
