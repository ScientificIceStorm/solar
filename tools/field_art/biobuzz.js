// FTC's BIOBUZZ, built from the measurements in the competition manual (section 9, figures 9-2 to 9-14).
import * as THREE from "three";

const PIVOT = 43.95, HIVE = 12.75, TIP = Math.PI / 6;
const FLOWERS = [[-24, -69.2, 0], [69.2, -24, 1], [24, 69.2, 2], [-69.2, 24, 3]];
const material = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: .55, ...more });
const RED = 0xc4202f, BLUE = 0x2540b8;

function tiles() {
  const size = 2048, c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = c.height = size;
  const at = v => (v + 72) / 144 * size, len = v => v / 144 * size;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    g.fillStyle = (i + j) % 2 ? "#777b7f" : "#7c8084";
    g.fillRect(i * size / 6, j * size / 6, size / 6 + 1, size / 6 + 1);
  }
  // The seams of the foam tiles are jagged.
  g.strokeStyle = "rgba(30,34,38,.5)"; g.lineWidth = len(.16);
  for (let i = 1; i < 6; i++) for (const across of [true, false]) {
    g.beginPath();
    for (let v = 0, up = false; v <= 144; v += 2, up = !up) for (const w of [v, v + 2]) {
      const a = w / 144 * size, b = i * size / 6 + len(up ? .35 : -.35);
      across ? g.lineTo(a, b) : g.lineTo(b, a);
    }
    g.stroke();
  }
  const tape = (color, x, z, w, d) => { g.fillStyle = color; g.fillRect(at(x), at(z), len(w), len(d)); };
  for (const [color, s] of [["#d4213a", 1], ["#2f4fe0", -1]]) {
    // Loading zone: 23 by 11, three sides taped. Garden: two strips in the corner.
    const box = (x, z, w, d) => s > 0 ? tape(color, x, z, w, d) : tape(color, -x - w, -z - d, w, d);
    box(-72, -47.5, 11, 1); box(-72, -25.5, 11, 1); box(-62, -47.5, 1, 23);
    box(-72, 70, 23, 2);
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 16;
  return texture;
}
// Balls with holes.
function ball(color, radius) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = 512; c.height = 256;
  g.fillStyle = "#" + new THREE.Color(color).getHexString(); g.fillRect(0, 0, 512, 256);
  g.fillStyle = "rgba(20,18,10,.62)";
  for (let row = 0; row < 5; row++) {
    const v = 26 + row * 51, squash = Math.sin(Math.PI * v / 256), count = Math.max(3, Math.round(9 * squash));
    for (let i = 0; i < count; i++) { g.beginPath(); g.ellipse((i + (row % 2) / 2) * 512 / count + 14, v, 11 / squash, 11, 0, 0, 7); g.fill(); }
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), new THREE.MeshStandardMaterial({ map, roughness: .5 }));
  mesh.rotation.set(.5, .7, .2); mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
const bar = (from, to, width, mat) => {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), mesh = new THREE.Mesh(new THREE.BoxGeometry(width, a.distanceTo(b), width), mat);
  mesh.position.copy(a).lerp(b, .5); mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  mesh.castShadow = true;
  return mesh;
};
const block = (w, h, d, x, y, z, mat) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); mesh.position.set(x, y, z); return mesh; };

function flower() {
  const group = new THREE.Group(), green = material(0x4f9a3f), wood = material(0xe0a04a), dark = material(0x2d3035), metal = material(0xb4babf);
  const ring = (inner, outer, height, y, mat) => {
    const shape = new THREE.Shape(); shape.absarc(0, 0, outer, 0, 2 * Math.PI); const hole = new THREE.Path(); hole.absarc(0, 0, inner, 0, 2 * Math.PI); shape.holes.push(hole);
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 40 }), mat);
    mesh.rotation.x = -Math.PI / 2; mesh.position.y = y; mesh.castShadow = true; group.add(mesh);
  };
  ring(1.4, 2.5, .43, 0, dark); ring(2, 2.7, .55, 3.98, dark); ring(2, 2.75, .6, 20.9, wood);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.42, .42, 16.6, 20), green); post.position.set(x * 1.75, 12.6, z * 1.75); post.castShadow = true; group.add(post);
  }
  for (const s of [-1, 1]) group.add(block(.7, 3.6, .7, s * 1.7, 2.2, -1.8, metal));
  // The backstop stands on the wall side.
  group.add(block(4, .4, .5, 0, 22.4, -2.1, material(0x7b3f9d))); for (const s of [-1, 1]) group.add(block(.3, 1.2, .3, s * 1.7, 21.9, -2.1, metal));
  return group;
}
// One hive: two cells on an arm that turns on the pivot. Built level; `near` lifts the audience side.
function hive(color, near) {
  const group = new THREE.Group(), edge = material(color), metal = material(0xbfc5ca), clear = material(0xf1f4f6, { transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false, roughness: .3 });
  const outline = [[-10, 0], [10, 0], [10, 7.6], [0, 14], [-10, 7.6]], low = -2;
  for (const s of [-1, 1]) {
    for (const z of [9.6, 21.3]) outline.forEach(([x, y], i) => { const [u, v] = outline[(i + 1) % 5]; group.add(bar([x, low + y, s * z], [u, low + v, s * z], .9, edge)); });
    outline.forEach(([x, y], i) => {
      const [u, v] = outline[(i + 1) % 5], panel = new THREE.BufferGeometry();
      panel.setAttribute("position", new THREE.Float32BufferAttribute([x, low + y, s * 9.6, u, low + v, s * 9.6, u, low + v, s * 21.3, x, low + y, s * 21.3], 3)); panel.setIndex([0, 1, 2, 0, 2, 3]); panel.computeVertexNormals();
      group.add(new THREE.Mesh(panel, clear));
    });
    const back = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, low + y))), wall = new THREE.Mesh(new THREE.ShapeGeometry(back), clear); wall.position.z = s * 9.6; group.add(wall);
    group.add(bar([0, low, s * 9.6], [0, low, s * 5], 1, metal)); group.add(bar([0, low, s * 5], [0, 0, s * 1.6], 1, metal));
  }
  group.add(bar([0, 0, -1.8], [0, 0, 1.8], 1, metal));
  group.position.set(color === RED ? -HIVE : HIVE, PIVOT, 0);
  group.rotation.x = near ? -TIP : TIP;
  return group;
}

export async function biobuzz({ scene, shoot, post, FIELD: { scale } }) {
  const FIELD = { left: -74, width: 148, up: 65, height: 115, scale };       // taller: the flowers stand on the wall
  const zero = new THREE.Vector3(), field = new THREE.Group(), rail = material(0x2b3036), panel = material(0xdfe6ea, { transparent: true, opacity: .28, roughness: .3, depthWrite: false }), metal = material(0xb4babf);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(144, 144), new THREE.MeshStandardMaterial({ map: tiles(), roughness: .95 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; field.add(floor);
  for (const s of [-1, 1]) {
    for (const [height, y] of [[1, 11.6], [1.2, .6]]) { field.add(block(146, height, 1, 0, y, s * 72.4, rail)); field.add(block(1, height, 144, s * 72.4, y, 0, rail)); }
    field.add(block(144, 10, .3, 0, 6, s * 72.4, panel)); field.add(block(.3, 10, 144, s * 72.4, 6, 0, panel));
    for (const at of [-72.2, 0, 72.2]) { field.add(block(1, 10, 1, at, 6, s * 72.4, rail)); field.add(block(1, 10, 1, s * 72.4, 6, at, rail)); }
  }
  for (const [x, z, side] of FLOWERS) { const f = flower(); f.position.set(x, 0, z); f.rotation.y = [0, -Math.PI / 2, Math.PI, Math.PI / 2][side]; field.add(f); }
  // The frame: a triangle on each side, leaning in, and the bar the hives hang from.
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) field.add(bar([s * 24.2, .3, t * 19], [s * 15.5, PIVOT, 0], 1.1, metal));
    field.add(bar([s * 24.2, .4, -19.4], [s * 24.2, .4, 19.4], 1, metal));
  }
  field.add(bar([-16, PIVOT, 0], [16, PIVOT, 0], 1.2, metal));
  field.add(block(17, 5.5, .5, 0, PIVOT - 6, 2.4, material(0xf2d64b))); field.add(block(17, 5.5, .5, 0, PIVOT - 6, -2.4, material(0xf2d64b)));
  scene.add(field);
  await shoot("field/biobuzz/field.webp", zero, FIELD);

  // Both ways each hive can rest.
  scene.remove(field);
  for (const [name, color] of [["red", RED], ["blue", BLUE]]) for (const near of [true, false]) {
    const one = hive(color, near); one.traverse(m => { m.castShadow = false; }); scene.add(one);
    await shoot(`field/biobuzz/hive_${name}_${near ? "near" : "far"}.webp`, zero, { left: (color === RED ? -HIVE : HIVE) - 12, width: 24, up: 58, height: 54, scale: FIELD.scale });
    scene.remove(one);
  }
  for (const [name, color, radius] of [["pollen", 0xf4cf1f, 1.4], ["nectar_red", 0xd3202f, 1.8], ["nectar_blue", 0x2340c8, 1.8]]) {
    const one = ball(color, radius); scene.add(one);
    await shoot(`field/biobuzz/${name}.webp`, zero, { left: -2, width: 4, up: 2, height: 4, scale: 24 });
    scene.remove(one);
  }

  // From above, as a match starts.
  scene.add(field);
  const drop = (color, radius, x, y, z) => { const one = ball(color, radius); one.position.set(x, y, z); one.castShadow = y < 30; field.add(one); };
  const quiet = node => { node.traverse(m => { m.castShadow = false; }); return node; };
  field.add(quiet(hive(RED, true)), quiet(hive(BLUE, false)));
  for (const [x, z] of FLOWERS) for (let i = 0; i < 4; i++) drop(0xf4cf1f, 1.4, x, 1.5 + i * 2.8, z);
  for (let i = 0; i < 4; i++) { drop(0xf4cf1f, 1.4, -70.4 + i * 2.9, 1.4, 70.4); drop(0xf4cf1f, 1.4, 70.4 - i * 2.9, 1.4, -70.4); }
  for (let i = 0; i < 3; i++) { drop(0xd3202f, 1.8, -HIVE - 8 + i * 3.7, 49, 9.5); drop(0x2340c8, 1.8, HIVE + 8 - i * 3.7, 49, -9.5); }
  await shoot("field/biobuzz/top.jpg", zero, { left: -73.5, width: 147, up: 73.5, height: 147, scale: 1024 / 147 }, Math.PI / 2 - 1e-4, "image/jpeg", .86);
  await post("done", "ok");
}
