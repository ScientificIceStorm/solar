import * as THREE from "three";

// RECF's Pinnacle (manual 4.0, figures 1.5.2 and 3.0.1) uses the same goals, rollers, loaders, pins and cups,
// laid out differently. Only the empty field, the view from above and a robot are drawn here: without perspective,
// the goal, pin and roller pictures of the VEX field fit anywhere.
export async function pinnacle({ field, pin, cup, scene, shoot, paint, post, FIELD, TILE }) {
  const named = name => field.getObjectByName(name), zero = new THREE.Vector3();
  const put = (name, x, z, from) => {
    const node = named(name).clone();
    if (from) node.position.set(node.position.x + x - from[0], node.position.y, node.position.z + z - from[1]);
    else { node.position.x = x; node.position.z = z; }
    return node;
  };
  const tint = (node, color, amount) => {
    node.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.color.lerp(paint[color].color, amount); } });
    return node;
  };
  const placed = [
    ...[-1, 1].map(s => put("goal-left-red", -2 * TILE, s * TILE)), ...[-1, 1].map(s => put("goal-right-blue", 2 * TILE, s * TILE)),
    ...[-1, 1].map(s => put("goal-left-neutral", 0, s * 2 * TILE)), named("goal-midfield").clone(),
    ...[["far", -2 * TILE], ["far", 0], ["near", 0], ["near", 2 * TILE]].flatMap(([wall, x]) => [put(`border-${wall}`, x, 0, [0, 0]), roller(put(`toggle-${wall}`, x, 0, [0, 0]))]),
    ...[-1, 1].flatMap(s => [tint(put("loader-1", -70, s * 1.5 * TILE, [-70, 58.5]), "red", .8), tint(put("loader-3", 70, s * 1.5 * TILE, [70, 58.5]), "blue", .8)]),
  ];
  field.children.filter(node => /^(goal|toggle|border|loader)-/.test(node.name)).forEach(node => field.remove(node));
  placed.forEach(node => field.add(node));
  scene.add(field);
  await shoot("field/pinnacle/field.webp", zero, FIELD);

  // From above, with the pins and cups where a match starts.
  const half = (color, side) => {
    const mesh = pin.clone();
    mesh.traverse(m => { if (m.isMesh) { m.material = paint[color].clone(); m.userData.side = side; m.castShadow = true; } });
    return mesh;
  };
  const lying = (x, z, angle, first, second) => {
    // Two colours in one pin: each half is cut off at the middle.
    const along = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), at = new THREE.Vector3(x, 1.7, z);
    for (const [color, sign] of [[first, 1], [second, -1]]) {
      const mesh = half(color);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along);
      mesh.position.copy(at);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(along.clone().multiplyScalar(sign), at);
      mesh.traverse(m => { if (m.isMesh) m.material.clippingPlanes = [plane]; });
      field.add(mesh);
    }
  };
  const up = -Math.PI / 2;
  // Along the zone lines, coloured half first.
  lying(-2 * TILE, -2 * TILE - 3.3, up, "red", "yellow"); lying(-2 * TILE, -2 * TILE + 3.3, -up, "blue", "yellow");
  lying(-2 * TILE, 2 * TILE - 3.3, up, "blue", "yellow"); lying(-2 * TILE, 2 * TILE + 3.3, -up, "red", "yellow");
  lying(2 * TILE, -2 * TILE - 3.3, up, "blue", "yellow"); lying(2 * TILE, -2 * TILE + 3.3, -up, "red", "yellow");
  lying(2 * TILE, 2 * TILE - 3.3, up, "red", "yellow"); lying(2 * TILE, 2 * TILE + 3.3, -up, "blue", "yellow");
  for (const [x, z, color] of [[-1, -1, "blue"], [1, -1, "blue"], [-1, 1, "red"], [1, 1, "red"]]) {
    const angle = Math.atan2(z, x), out = 2.4;
    lying(x * (TILE + out), z * (TILE + out), angle, color, "yellow");
    lying(x * (TILE - out), z * (TILE - out), angle, "yellow", "yellow");
  }
  const cupTall = new THREE.Box3().setFromObject(cup), floorCup = (x, z) => { const c = cup.clone(); c.position.set(x, -cupTall.min.y, z); c.traverse(m => { m.castShadow = true; }); field.add(c); };
  for (const s of [-1, 1]) {
    floorCup(0, s * TILE); floorCup(s * 2 * TILE, 0);
    for (const x of [-1, 1]) for (const off of [-3.2, 0, 3.2]) floorCup(x * 68.3, s * 2.5 * TILE + off);
  }
  const standing = (x, y, z, color) => { const mesh = half(color); mesh.position.set(x, y, z); field.add(mesh); };
  const tall = new THREE.Box3().setFromObject(pin).max.y;
  for (const s of [-1, 1]) {
    standing(-68.3, cupTall.max.y - cupTall.min.y + .1, s * 2.5 * TILE, "blue"); standing(68.3, cupTall.max.y - cupTall.min.y + .1, s * 2.5 * TILE, "red");
    standing(-2 * TILE, 3.3, s * TILE, "blue"); standing(2 * TILE, 3.3, s * TILE, "red"); standing(0, 5.85, s * 2 * TILE, "yellow");
  }
  standing(0, 8.85, 0, "yellow");
  await shoot("field/pinnacle/top.jpg", zero, { left: -72.25, width: 144.5, up: 72.25, height: 144.5, scale: 1024 / 144.5 }, Math.PI / 2 - 1e-4, "image/jpeg", .86);
  scene.remove(field);

  // A plain robot: frame, wheels, a lift and its plate.
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a4046, roughness: .55 }), metal = new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: .4 });
  for (const color of ["red", "blue"]) {
    const robot = new THREE.Group(), part = (geometry, material, x, y, z) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; robot.add(m); return m; };
    for (const s of [-1, 1]) {
      part(new THREE.BoxGeometry(15, 1.6, 1), metal, 0, 2.4, s * 5.4); part(new THREE.BoxGeometry(15, 1.6, 1), metal, 0, 2.4, s * 7.3);
      for (const x of [-5.6, 0, 5.6]) part(new THREE.CylinderGeometry(1.75, 1.75, 1, 28), dark, x, 1.75, s * 6.35).rotation.x = Math.PI / 2;
      part(new THREE.BoxGeometry(1, 11, 1), metal, -3.5, 8.4, s * 4.2);
      part(new THREE.BoxGeometry(11, 1, 1), metal, 2, 11.5, s * 3.1);
      part(new THREE.BoxGeometry(8, 3, .5), paint[color], 0, 4.8, s * 7.3);
    }
    part(new THREE.BoxGeometry(1, 1.6, 10.8), metal, -5.5, 2.6, 0); part(new THREE.BoxGeometry(1, 1.6, 10.8), metal, 4.5, 2.6, 0);
    part(new THREE.BoxGeometry(1, 1, 9.4), metal, -3.5, 13.6, 0); part(new THREE.BoxGeometry(6, 2.2, 5), dark, -1, 4.2, 0);
    part(new THREE.BoxGeometry(1, 2.6, 7.2), dark, 7.4, 11.2, 0);
    if (color === "blue") robot.rotation.y = Math.PI;
    scene.add(robot);
    await shoot(`field/robot_${color}.webp`, zero, { left: -10, width: 20, up: 17, height: 24, scale: 12 });
    scene.remove(robot);
  }
  await post("done", JSON.stringify({ tall, cup: cupTall }));
}
// A roller starts with yellow facing in.
function roller(toggle) {
  const axis = new THREE.Vector3(1, 0, 0), yellow = new THREE.Color(0xffff00), off = c => Math.abs(c.r - yellow.r) + Math.abs(c.g - yellow.g) + Math.abs(c.b - yellow.b);
  const faces = toggle.children.map(face => { face.geometry.computeBoundingBox(); return { color: face.material.color, center: face.geometry.boundingBox.getCenter(new THREE.Vector3()) }; });
  const face = faces.reduce((a, b) => off(b.color) < off(a.color) ? b : a), lift = a => face.center.clone().applyAxisAngle(axis, a).y;
  toggle.setRotationFromAxisAngle(axis, [0, 2 * Math.PI / 3, -2 * Math.PI / 3].reduce((a, b) => lift(b) > lift(a) ? b : a));
  return toggle;
}
