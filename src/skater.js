import * as THREE from 'three';

// The skater is a chunky low-poly toy: oversized head, blocky limbs and a
// bright deck. Animation here is intentionally snappy and readable.

function makeGradientMap() {
  const data = new Uint8Array([80, 80, 80, 255, 165, 165, 165, 255, 255, 255, 255, 255]);
  const texture = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
const gradientMap = makeGradientMap();

function toon(color, outline = true) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap });
  m.userData.outlineParameters = {
    thickness: 0.004,
    color: [0.05, 0.055, 0.07],
    alpha: 1,
    visible: outline,
  };
  return m;
}

function box(parent, w, h, d, color, x = 0, y = 0, z = 0, outline = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color, outline));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function cylinder(parent, radius, height, color, x = 0, y = 0, z = 0, segments = 8) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, segments), toon(color, true));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export class Skater {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.position.set(0, 0, 28);
    scene.add(this.group);

    this.board = new THREE.Group();
    this.group.add(this.board);

    // Deck with kicktails.
    const deck = box(this.board, 1.05, 0.16, 2.7, '#ff5ea8', 0, 0.3, 0);
    deck.geometry.translate(0, 0, 0);
    const nose = box(this.board, 1.0, 0.15, 0.7, '#ffd93d', 0, 0.4, 1.5);
    nose.rotation.x = -0.28;
    const tail = box(this.board, 1.0, 0.15, 0.7, '#ffd93d', 0, 0.4, -1.5);
    tail.rotation.x = 0.28;
    box(this.board, 0.86, 0.05, 1.9, '#121522', 0, 0.17, 0);

    // Trucks and wheels.
    this.wheels = [];
    for (const z of [-0.92, 0.92]) {
      box(this.board, 0.8, 0.12, 0.18, '#b7c2d8', 0, 0.2, z);
      for (const x of [-0.46, 0.46]) {
        const wheelGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.22, 8);
        wheelGeo.rotateZ(Math.PI / 2);
        const wheel = new THREE.Mesh(wheelGeo, toon('#fff6dc'));
        wheel.position.set(x, 0.12, z);
        wheel.castShadow = true;
        this.board.add(wheel);
        this.wheels.push(wheel);
      }
    }

    // Rider.
    this.rider = new THREE.Group();
    this.rider.position.y = 0.38;
    this.group.add(this.rider);

    this.hips = new THREE.Group();
    this.hips.position.y = 0.62;
    this.rider.add(this.hips);
    box(this.hips, 0.68, 0.36, 0.5, '#2f6bff', 0, 0, 0);

    this.torso = new THREE.Group();
    this.torso.position.y = 0.18;
    this.hips.add(this.torso);
    box(this.torso, 0.92, 0.78, 0.56, '#ff5ea8', 0, 0.4, 0);
    box(this.torso, 0.96, 0.18, 0.6, '#ffd93d', 0, 0.08, 0);
    box(this.torso, 0.3, 0.32, 0.04, '#fff6dc', 0, 0.48, 0.29);

    // Head + helmet.
    this.head = new THREE.Group();
    this.head.position.y = 0.92;
    this.torso.add(this.head);
    box(this.head, 0.74, 0.7, 0.68, '#c77b4a', 0, 0.32, 0);
    box(this.head, 0.86, 0.26, 0.78, '#52f2a8', 0, 0.72, 0);
    box(this.head, 0.7, 0.13, 0.3, '#52f2a8', 0, 0.64, 0.45);
    for (const x of [-0.2, 0.2]) {
      box(this.head, 0.12, 0.16, 0.05, '#121522', x, 0.34, 0.35, false);
      box(this.head, 0.04, 0.05, 0.03, '#ffffff', x + 0.025, 0.38, 0.38, false);
    }
    box(this.head, 0.22, 0.08, 0.05, '#121522', 0, 0.16, 0.35, false);

    // Arms.
    this.arms = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.56, 0.66, 0);
      this.torso.add(arm);
      box(arm, 0.28, 0.62, 0.28, '#c77b4a', 0, -0.25, 0);
      box(arm, 0.32, 0.2, 0.32, '#ffd93d', 0, -0.62, 0);
      this.arms.push({ group: arm, side });
    }

    // Legs.
    this.legs = [];
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.23, 0.58, 0);
      this.hips.add(leg);
      box(leg, 0.3, 0.58, 0.32, '#2b3a67', 0, -0.28, 0);
      box(leg, 0.38, 0.16, 0.58, '#fff6dc', 0, -0.62, 0.08);
      this.legs.push({ group: leg, side });
    }

    // Backpack / flair.
    box(this.torso, 0.5, 0.5, 0.25, '#8c5bff', 0, 0.38, -0.38);

    this.time = 0;
    this.wheelSpin = 0;
    this.crouch = 0;
    this.lean = 0;
    this.pushPhase = 0;
  }

  setPosition(x, y, z) {
    this.group.position.set(x, y, z);
  }

  setHeading(heading) {
    this.group.rotation.y = heading;
  }

  update(dt, { speed = 0, grounded = true, turning = 0, verticalVelocity = 0, accelerating = false } = {}) {
    this.time += dt;
    this.wheelSpin += (speed / 0.21) * dt;
    for (const wheel of this.wheels) wheel.rotation.x = -this.wheelSpin;

    const targetLean = THREE.MathUtils.clamp(-turning * 0.32, -0.4, 0.4);
    this.lean = THREE.MathUtils.lerp(this.lean, targetLean, Math.min(1, dt * 8));
    this.rider.rotation.z = this.lean;
    this.board.rotation.z = this.lean * 0.55;

    const targetCrouch = grounded ? (accelerating ? 0.12 : 0.03) : 0.24;
    this.crouch = THREE.MathUtils.lerp(this.crouch, targetCrouch, Math.min(1, dt * 10));
    this.hips.position.y = 0.62 - this.crouch;

    if (grounded && speed > 0.4) {
      this.pushPhase += dt * (2.2 + speed * 0.25);
      const push = Math.sin(this.pushPhase);
      this.legs[0].group.rotation.x = push * 0.22;
      this.legs[1].group.rotation.x = -push * 0.22;
      this.arms[0].group.rotation.x = -push * 0.24;
      this.arms[1].group.rotation.x = push * 0.24;
    } else {
      this.legs[0].group.rotation.x = THREE.MathUtils.lerp(this.legs[0].group.rotation.x, grounded ? 0 : -0.35, dt * 8);
      this.legs[1].group.rotation.x = THREE.MathUtils.lerp(this.legs[1].group.rotation.x, grounded ? 0 : 0.38, dt * 8);
      this.arms[0].group.rotation.x = THREE.MathUtils.lerp(this.arms[0].group.rotation.x, grounded ? 0 : -1.2, dt * 8);
      this.arms[1].group.rotation.x = THREE.MathUtils.lerp(this.arms[1].group.rotation.x, grounded ? 0 : -1.2, dt * 8);
    }

    this.arms[0].group.rotation.z = 0.18 + this.lean * 0.5;
    this.arms[1].group.rotation.z = -0.18 + this.lean * 0.5;

    this.torso.rotation.x = grounded ? -0.05 + Math.min(speed * 0.006, 0.15) : THREE.MathUtils.clamp(verticalVelocity * 0.03, -0.15, 0.2);
    this.head.rotation.x = -this.torso.rotation.x * 0.6;
    this.head.rotation.z = -this.lean * 0.2;

    // Slight hover bob while rolling.
    this.rider.position.y = 0.38 + (grounded ? Math.abs(Math.sin(this.time * 9)) * 0.012 : 0);
  }
}

export function createSkater(scene) {
  return new Skater(scene);
}
