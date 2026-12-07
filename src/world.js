import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Brick & Board world builder
// Low-poly primitives, toon materials and hand-built set dressing.
// The main loop owns gameplay; this module owns the plaza, its colliders,
// rideable ground height, course gates, pet displays and upgrade kiosks.
// ---------------------------------------------------------------------------

const INK = '#121522';

function makeGradientMap() {
  const data = new Uint8Array([72, 72, 72, 255, 155, 155, 155, 255, 255, 255, 255, 255]);
  const texture = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

const gradientMap = makeGradientMap();
const materialCache = new Map();

function toonMaterial(color, { outline = true, side = THREE.FrontSide, transparent = false, opacity = 1 } = {}) {
  const key = `${color}|${outline}|${side}|${transparent}|${opacity}`;
  if (materialCache.has(key)) return materialCache.get(key);
  const material = new THREE.MeshToonMaterial({
    color,
    gradientMap,
    side,
    transparent,
    opacity,
  });
  material.userData.outlineParameters = {
    thickness: 0.0035,
    color: [0.055, 0.06, 0.075],
    alpha: 1,
    visible: outline,
  };
  materialCache.set(key, material);
  return material;
}

function basicMaterial(color, { opacity = 1, transparent = false, side = THREE.FrontSide } = {}) {
  const material = new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent,
    side,
    toneMapped: false,
  });
  material.userData.outlineParameters = { visible: false };
  return material;
}

function mesh(geometry, material, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

function box(parent, w, h, d, color, x = 0, y = 0, z = 0, opts = {}) {
  const material = opts.material ?? toonMaterial(color, opts);
  const m = mesh(new THREE.BoxGeometry(w, h, d), material, { x, y, z, ...opts });
  parent.add(m);
  return m;
}

function cylinder(parent, rTop, rBottom, h, segments, color, x = 0, y = 0, z = 0, opts = {}) {
  const m = mesh(new THREE.CylinderGeometry(rTop, rBottom, h, segments), toonMaterial(color, opts), {
    x,
    y,
    z,
    ...opts,
  });
  parent.add(m);
  return m;
}

function roundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function makeBrickTexture({
  base = '#2f6bff',
  dark = '#15378c',
  light = '#5c91ff',
  mortar = '#10255f',
  rows = 8,
  cols = 4,
} = {}) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, size, size);
  const bw = size / cols;
  const bh = size / rows;
  for (let row = 0; row < rows; row += 1) {
    const offset = row % 2 ? -bw / 2 : 0;
    for (let col = -1; col < cols + 1; col += 1) {
      const shade = (row * 7 + col * 13 + 17) % 3;
      ctx.fillStyle = shade === 0 ? base : shade === 1 ? light : dark;
      roundedRect(ctx, col * bw + offset + 2, row * bh + 2, bw - 4, bh - 4, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      ctx.fillRect(col * bw + offset + 6, row * bh + 5, bw - 12, 3);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function makeTextTexture(text, {
  width = 512,
  height = 192,
  background = '#ff5ea8',
  foreground = '#fff8e7',
  border = INK,
  subtext = '',
  font = '900 84px "Arial Black", Arial, sans-serif',
  subFont = '800 28px "Arial Black", Arial, sans-serif',
  skew = false,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  if (background !== 'transparent') {
    ctx.fillStyle = border;
    roundedRect(ctx, 6, 6, width - 12, height - 12, 28);
    ctx.fill();
    ctx.fillStyle = background;
    roundedRect(ctx, 16, 16, width - 32, height - 32, 22);
    ctx.fill();
  }
  if (skew) {
    ctx.save();
    ctx.transform(1, 0, -0.12, 1, 28, 0);
  }
  ctx.fillStyle = foreground;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  ctx.lineWidth = Math.max(8, height * 0.06);
  ctx.strokeStyle = border;
  const y = subtext ? height * 0.43 : height * 0.52;
  ctx.strokeText(text, width / 2, y);
  ctx.fillText(text, width / 2, y);
  if (subtext) {
    ctx.font = subFont;
    ctx.lineWidth = 5;
    ctx.strokeText(subtext, width / 2, height * 0.74);
    ctx.fillText(subtext, width / 2, height * 0.74);
  }
  if (skew) ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function textPlane(parent, text, opts = {}, { x = 0, y = 0, z = 0, w = 4, h = 1.5, ry = 0 } = {}) {
  const texture = makeTextTexture(text, opts);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: THREE.DoubleSide,
    toneMapped: false,
    depthWrite: false,
  });
  material.userData.outlineParameters = { visible: false };
  const plane = mesh(new THREE.PlaneGeometry(w, h), material, { x, y, z, ry, cast: false, receive: false });
  parent.add(plane);
  return plane;
}

function planter(parent, x, z, scale = 1) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  parent.add(group);
  box(group, 3.2 * scale, 0.75 * scale, 3.2 * scale, '#ff8fc5', 0, 0.38 * scale, 0, { outline: true });
  box(group, 2.6 * scale, 0.18 * scale, 2.6 * scale, '#5b2b45', 0, 0.82 * scale, 0, { outline: false });
  const trunk = cylinder(group, 0.18 * scale, 0.26 * scale, 3.1 * scale, 6, '#b56b2e', 0, 2.2 * scale, 0, {
    outline: true,
  });
  trunk.rotation.z = 0.08;
  const leafColors = ['#31c96f', '#52f2a8', '#1d9c58'];
  for (let i = 0; i < 7; i += 1) {
    const angle = (i / 7) * Math.PI * 2;
    const leaf = box(
      group,
      2.1 * scale,
      0.18 * scale,
      0.62 * scale,
      leafColors[i % 3],
      Math.cos(angle) * 0.9 * scale,
      (3.7 + (i % 3) * 0.18) * scale,
      Math.sin(angle) * 0.9 * scale,
      { outline: true },
    );
    leaf.rotation.y = -angle;
    leaf.rotation.z = -0.28 - (i % 2) * 0.08;
  }
  box(group, 0.8 * scale, 0.5 * scale, 0.8 * scale, '#ffd93d', 0, 4.05 * scale, 0, { outline: true });
  return group;
}

function lampPost(parent, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);
  cylinder(g, 0.16, 0.22, 5.2, 6, '#2b3a67', 0, 2.6, 0, { outline: true });
  box(g, 0.7, 0.35, 0.7, '#2b3a67', 0, 5.25, 0, { outline: true });
  const bulb = mesh(new THREE.SphereGeometry(0.42, 8, 6), basicMaterial('#ffe98a'), { x: 0, y: 5.05, z: 0 });
  bulb.userData.outlineParameters = { visible: false };
  g.add(bulb);
  const light = new THREE.PointLight('#ffe08a', 8, 9, 2);
  light.position.set(0, 4.9, 0);
  g.add(light);
  return g;
}

function bench(parent, x, z, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  parent.add(g);
  box(g, 3.2, 0.22, 0.9, '#ffd93d', 0, 0.72, 0, { outline: true });
  box(g, 3.2, 0.9, 0.18, '#ffd93d', 0, 1.16, -0.4, { outline: true, rx: -0.12 });
  for (const sx of [-1.2, 1.2]) {
    box(g, 0.18, 0.75, 0.7, '#2b3a67', sx, 0.37, 0, { outline: true });
  }
  return g;
}

function trashCan(parent, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);
  cylinder(g, 0.48, 0.38, 1.1, 8, '#52f2a8', 0, 0.55, 0, { outline: true });
  cylinder(g, 0.56, 0.56, 0.16, 8, '#121522', 0, 1.15, 0, { outline: true });
  return g;
}

function hydrant(parent, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);
  cylinder(g, 0.28, 0.34, 0.8, 6, '#ff4d6d', 0, 0.4, 0, { outline: true });
  cylinder(g, 0.42, 0.28, 0.22, 6, '#ff4d6d', 0, 0.9, 0, { outline: true });
  box(g, 1.0, 0.22, 0.28, '#ffd93d', 0, 0.55, 0, { outline: true });
  return g;
}

function cloud(parent, x, y, z, scale = 1) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  const mat = toonMaterial('#f5fbff', { outline: false });
  const shapes = [
    [0, 0, 0, 2.4],
    [2.1, 0.25, 0.2, 1.7],
    [-2.2, -0.1, -0.1, 1.5],
    [0.7, 0.9, 0.1, 1.5],
    [-0.9, 0.7, 0, 1.25],
  ];
  for (const [sx, sy, sz, s] of shapes) {
    const m = mesh(new THREE.IcosahedronGeometry(s, 1), mat, { x: sx * scale, y: sy * scale, z: sz * scale });
    m.castShadow = false;
    m.receiveShadow = false;
    g.add(m);
  }
  g.scale.setScalar(scale);
  return g;
}

// ---------------------------------------------------------------------------
// Pet models
// ---------------------------------------------------------------------------

function createPetModel(pet) {
  const g = new THREE.Group();
  const body = toonMaterial(pet.color);
  const accent = toonMaterial(pet.accent);
  const cream = toonMaterial('#fff6dd');
  const ink = basicMaterial(INK);

  const bodyMesh = box(g, 1.1, 0.9, 0.8, pet.color, 0, 0, 0, { outline: true });
  bodyMesh.geometry.translate(0, 0, 0);
  box(g, 0.9, 0.8, 0.7, pet.color, 0, 0.7, 0.05, { outline: true });
  // eyes
  for (const sx of [-0.22, 0.22]) {
    const eye = mesh(new THREE.BoxGeometry(0.16, 0.2, 0.05), ink, { x: sx, y: 0.8, z: 0.42 });
    g.add(eye);
    const shine = mesh(new THREE.BoxGeometry(0.05, 0.06, 0.03), basicMaterial('#ffffff'), { x: sx + 0.035, y: 0.85, z: 0.45 });
    g.add(shine);
  }
  box(g, 0.2, 0.12, 0.08, accent, 0, 0.55, 0.42, { outline: false });

  if (pet.id === 'pigeon') {
    for (const sx of [-0.6, 0.6]) {
      const wing = box(g, 0.35, 0.55, 0.6, pet.accent, sx, 0.1, 0, { outline: true });
      wing.rotation.z = sx < 0 ? 0.2 : -0.2;
    }
    box(g, 0.3, 0.1, 0.3, '#ffd93d', 0, 0.56, 0.55, { outline: true });
    box(g, 0.12, 0.5, 0.4, '#ffb703', 0, -0.2, -0.55, { outline: true });
    box(g, 0.2, 0.2, 0.2, cream, 0, 0.02, 0.52, { outline: false });
  } else if (pet.id === 'cat') {
    for (const sx of [-0.28, 0.28]) {
      const ear = mesh(new THREE.ConeGeometry(0.22, 0.45, 4), body, { x: sx, y: 1.25, z: 0.05, ry: Math.PI / 4 });
      g.add(ear);
    }
    const tail = box(g, 0.18, 0.18, 1.0, pet.accent, 0.52, -0.05, -0.65, { outline: true });
    tail.rotation.x = -0.55;
    for (const sx of [-0.22, 0.22]) {
      box(g, 0.12, 0.08, 0.5, '#ffffff', sx, 0.32, 0.47, { outline: false, rz: sx < 0 ? 0.1 : -0.1 });
    }
  } else if (pet.id === 'dog') {
    for (const sx of [-0.38, 0.38]) {
      const ear = box(g, 0.22, 0.5, 0.28, pet.accent, sx, 0.95, -0.02, { outline: true });
      ear.rotation.z = sx < 0 ? 0.35 : -0.35;
    }
    const tongue = box(g, 0.2, 0.3, 0.06, '#ff5ea8', 0, 0.35, 0.45, { outline: false });
    tongue.rotation.x = 0.25;
    const tail = box(g, 0.16, 0.16, 0.7, pet.accent, 0, 0.35, -0.62, { outline: true });
    tail.rotation.x = -0.8;
  } else if (pet.id === 'axolotl') {
    for (const sx of [-0.55, 0.55]) {
      for (let i = 0; i < 3; i += 1) {
        const gill = box(g, 0.35, 0.12, 0.12, pet.accent, sx, 0.9 + i * 0.16, -0.05, { outline: true });
        gill.rotation.z = sx < 0 ? 0.4 : -0.4;
      }
    }
    const tail = box(g, 0.18, 0.5, 0.9, pet.accent, 0, -0.1, -0.7, { outline: true });
    tail.rotation.x = 0.3;
  } else if (pet.id === 'dragon') {
    for (const sx of [-0.7, 0.7]) {
      const wing = mesh(new THREE.ConeGeometry(0.5, 0.9, 3), accent, { x: sx, y: 0.55, z: -0.3, rz: sx < 0 ? 0.9 : -0.9, rx: Math.PI / 2 });
      g.add(wing);
    }
    const tail = box(g, 0.16, 0.16, 0.9, pet.accent, 0, -0.1, -0.75, { outline: true });
    tail.rotation.x = 0.2;
    for (const sx of [-0.28, 0.28]) {
      const horn = mesh(new THREE.ConeGeometry(0.1, 0.32, 4), cream, { x: sx, y: 1.15, z: 0.1 });
      g.add(horn);
    }
  } else if (pet.id === 'capybara') {
    for (const sx of [-0.25, 0.25]) {
      const ear = box(g, 0.2, 0.2, 0.16, pet.accent, sx, 1.12, 0, { outline: true });
      ear.rotation.z = sx < 0 ? -0.2 : 0.2;
    }
    box(g, 1.25, 0.25, 0.9, '#fff0a8', 0, 0.42, 0.05, { outline: false });
    const crown = box(g, 0.5, 0.2, 0.5, '#ffd93d', 0, 1.3, 0, { outline: true });
    crown.rotation.y = Math.PI / 4;
  }

  g.scale.setScalar(0.86);
  return g;
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------

export function createWorld() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#69d2ff');
  scene.fog = new THREE.Fog('#8be0ff', 72, 155);

  const root = new THREE.Group();
  scene.add(root);

  // Sky dome.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(170, 24, 14),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#3fb7f2') },
        bottomColor: { value: new THREE.Color('#d8f6ff') },
      },
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPosition;
        void main() {
          float h = normalize(vWorldPosition).y;
          float t = clamp(h * 0.8 + 0.35, 0.0, 1.0);
          gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
        }
      `,
    }),
  );
  sky.material.userData.outlineParameters = { visible: false };
  scene.add(sky);

  // Sun.
  const sun = mesh(new THREE.CircleGeometry(9, 24), basicMaterial('#fff3a6'), { x: 55, y: 55, z: -110, cast: false, receive: false });
  sun.userData.outlineParameters = { visible: false };
  scene.add(sun);

  // Lights.
  scene.add(new THREE.HemisphereLight('#dff7ff', '#4257a5', 2.1));
  const sunLight = new THREE.DirectionalLight('#fff1cf', 2.8);
  sunLight.position.set(30, 52, 24);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -58;
  sunLight.shadow.camera.right = 58;
  sunLight.shadow.camera.top = 58;
  sunLight.shadow.camera.bottom = -58;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 130;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.035;
  scene.add(sunLight);
  const fill = new THREE.DirectionalLight('#8bd8ff', 0.8);
  fill.position.set(-28, 22, -20);
  scene.add(fill);

  const animated = [];
  const colliders = [];
  const ramps = [];
  const platforms = [];

  function addCollider(x, z, w, d, label = 'obstacle') {
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, label });
  }

  // -------------------------------------------------------------------------
  // Ground layers
  // -------------------------------------------------------------------------
  const brickTexture = makeBrickTexture();
  brickTexture.repeat.set(22, 22);
  const groundMaterial = new THREE.MeshToonMaterial({ map: brickTexture, gradientMap });
  groundMaterial.userData.outlineParameters = { visible: false };
  const ground = mesh(new THREE.PlaneGeometry(96, 96), groundMaterial, { x: 0, y: 0, z: 0, rx: -Math.PI / 2, cast: false, receive: true });
  root.add(ground);

  // Cream sidewalk border with blue-brick inlay.
  const borderMat = toonMaterial('#fff6dc', { outline: false });
  for (const [x, z, w, d] of [
    [0, 46, 94, 2],
    [0, -46, 94, 2],
    [46, 0, 2, 94],
    [-46, 0, 2, 94],
  ]) {
    const m = box(root, w, 0.22, d, '#fff6dc', x, 0.11, z, { material: borderMat, outline: false, cast: false });
    m.receiveShadow = true;
  }

  // Painted central compass / skate star.
  const starShape = new THREE.Shape();
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2 - Math.PI / 2;
    const radius = i % 2 === 0 ? 4.6 : 1.9;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) starShape.moveTo(px, py);
    else starShape.lineTo(px, py);
  }
  starShape.closePath();
  const starMat = basicMaterial('#ffd93d', { transparent: true, opacity: 0.92 });
  const star = mesh(new THREE.ShapeGeometry(starShape), starMat, { x: 0, y: 0.03, z: 4, rx: -Math.PI / 2, cast: false, receive: false });
  root.add(star);
  const starRing = mesh(
    new THREE.RingGeometry(5.1, 5.7, 24),
    basicMaterial('#ff5ea8', { transparent: true, opacity: 0.95 }),
    { x: 0, y: 0.031, z: 4, rx: -Math.PI / 2, cast: false, receive: false },
  );
  root.add(starRing);

  // Blue-brick raised plaza islands.
  function plazaIsland(x, z, w, d, h = 0.3) {
    const tex = makeBrickTexture({ base: '#2361e8', dark: '#163b9e', light: '#4f84ff' });
    tex.repeat.set(w / 4, d / 4);
    const mat = new THREE.MeshToonMaterial({ map: tex, gradientMap });
    mat.userData.outlineParameters = { visible: true, thickness: 0.0035 };
    const m = box(root, w, h, d, '#2f6bff', x, h / 2, z, { material: mat, outline: true, cast: false });
    m.receiveShadow = true;
    // Edge trim.
    box(root, w + 0.2, 0.12, 0.3, '#ffd93d', x, h + 0.04, z - d / 2, { outline: false });
    box(root, w + 0.2, 0.12, 0.3, '#ffd93d', x, h + 0.04, z + d / 2, { outline: false });
    platforms.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, height: h });
    return m;
  }
  plazaIsland(-30, 31, 17, 11, 0.28);
  plazaIsland(30, 34, 15, 9, 0.24);

  // Central funbox with rideable banks.
  const funbox = new THREE.Group();
  root.add(funbox);
  const funboxH = 1.15;
  box(funbox, 13, funboxH, 7, '#2f6bff', 0, funboxH / 2, -2, { outline: true });
  box(funbox, 13.6, 0.18, 7.6, '#ffd93d', 0, funboxH + 0.02, -2, { outline: true });
  box(funbox, 0.35, 1.5, 7.9, '#121522', -6.6, funboxH / 2, -2, { outline: true });
  box(funbox, 0.35, 1.5, 7.9, '#121522', 6.6, funboxH / 2, -2, { outline: true });
  platforms.push({ minX: -6.5, maxX: 6.5, minZ: -5.5, maxZ: 1.5, height: funboxH });
  addCollider(-6.7, -2, 0.6, 7.7, 'funbox edge');
  addCollider(6.7, -2, 0.6, 7.7, 'funbox edge');

  function addRamp({ x, z, w, d, height, ry = 0, color = '#ff5ea8', trim = '#ffd93d' }) {
    const positions = new Float32Array([
      -w / 2, 0, -d / 2,
      w / 2, 0, -d / 2,
      w / 2, 0, d / 2,
      -w / 2, 0, d / 2,
      -w / 2, height, d / 2,
      w / 2, height, d / 2,
    ]);
    const indices = [
      0, 3, 2, 0, 2, 1,
      0, 4, 5, 0, 5, 1,
      3, 4, 5, 3, 5, 2,
      0, 3, 4,
      1, 5, 2,
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = toonMaterial(color, { side: THREE.DoubleSide });
    const rampMesh = mesh(geo, mat, { x, y: 0.02, z, ry });
    root.add(rampMesh);
    // Edge stripes.
    const edge = box(root, w + 0.2, 0.12, 0.32, trim, x, 0.12, z + (d / 2) * Math.cos(ry), { outline: false, ry });
    edge.position.x += Math.sin(ry) * 0;
    ramps.push({ x, z, w, d, height, ry });
    return rampMesh;
  }
  addRamp({ x: 0, z: 2.1, w: 13, d: 3.6, height: funboxH, ry: Math.PI, color: '#ff8fc5' });
  addRamp({ x: 0, z: -6.1, w: 13, d: 3.6, height: funboxH, ry: 0, color: '#ff8fc5' });

  // Banked ramp near the pet zone.
  addRamp({ x: 30, z: 24, w: 12, d: 5, height: 1.4, ry: Math.PI, color: '#8c5bff' });
  box(root, 12, 1.4, 4, '#8c5bff', 30, 0.7, 27.5, { outline: true });
  platforms.push({ minX: 24, maxX: 36, minZ: 25.5, maxZ: 29.5, height: 1.4 });

  function groundHeightAt(x, z) {
    let h = 0;
    for (const p of platforms) {
      if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) h = Math.max(h, p.height);
    }
    for (const r of ramps) {
      const dx = x - r.x;
      const dz = z - r.z;
      const cos = Math.cos(-r.ry);
      const sin = Math.sin(-r.ry);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) <= r.w / 2 && Math.abs(lz) <= r.d / 2) {
        const t = (lz + r.d / 2) / r.d;
        h = Math.max(h, t * r.height);
      }
    }
    return h;
  }

  // -------------------------------------------------------------------------
  // Course gates
  // -------------------------------------------------------------------------
  const gatePulse = [];
  function gateArch({ x, z, type, label, number, ringColor, bannerColor, width = 11 }) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    root.add(g);
    const isStart = type === 'start';
    const isFinish = type === 'finish';
    const pillarH = isStart || isFinish ? 7 : 5.6;
    const half = width / 2;
    for (const sx of [-half, half]) {
      box(g, 0.8, pillarH, 0.8, '#fff6dc', sx, pillarH / 2, 0, { outline: true });
      box(g, 1.2, 0.4, 1.2, '#121522', sx, 0.2, 0, { outline: true });
      box(g, 1.0, 0.4, 1.0, ringColor, sx, pillarH - 0.2, 0, { outline: true });
    }
    if (isStart || isFinish) {
      box(g, width + 1.2, 1.45, 0.5, '#121522', 0, pillarH - 0.35, 0, { outline: true });
      textPlane(g, isStart ? 'START' : 'FINISH', {
        background: bannerColor,
        foreground: '#fff8e7',
        font: '900 88px "Arial Black", Arial, sans-serif',
        subtext: isStart ? 'DROP IN' : 'COURSE CLEAR',
        height: 192,
      }, { x: 0, y: pillarH - 0.35, z: 0.28, w: width + 0.2, h: 1.4 });
      // Checkered ground strip.
      const tiles = 12;
      for (let i = 0; i < tiles; i += 1) {
        for (let row = 0; row < 2; row += 1) {
          box(g, width / tiles, 0.04, 0.55, (i + row) % 2 ? '#121522' : '#fff6dc', -width / 2 + (i + 0.5) * (width / tiles), 0.045, -0.3 + row * 0.55, {
            outline: false,
            cast: false,
          });
        }
      }
    } else {
      // Circular checkpoint ring.
      const ringMat = new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.95, toneMapped: false });
      ringMat.userData.outlineParameters = { visible: false };
      const ring = mesh(new THREE.TorusGeometry(3.7, 0.22, 8, 28), ringMat, { x: 0, y: 3.9, z: 0, cast: false, receive: false });
      g.add(ring);
      gatePulse.push(ring);
      const innerMat = new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.12, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
      innerMat.userData.outlineParameters = { visible: false };
      const disc = mesh(new THREE.CircleGeometry(3.55, 24), innerMat, { x: 0, y: 3.9, z: 0, cast: false, receive: false });
      g.add(disc);
      gatePulse.push(disc);
      // Number badge.
      box(g, 1.4, 1.4, 0.4, '#121522', 0, 7.4, 0, { outline: true });
      textPlane(g, String(number), {
        background: ringColor,
        foreground: '#fff8e7',
        width: 256,
        height: 256,
        font: '900 150px "Arial Black", Arial, sans-serif',
      }, { x: 0, y: 7.4, z: 0.24, w: 1.28, h: 1.28 });
      for (const sx of [-half * 0.72, half * 0.72]) {
        box(g, 0.45, 4.4, 0.45, '#fff6dc', sx, 2.2, 0, { outline: true });
        box(g, 0.7, 0.25, 0.7, '#121522', sx, 0.13, 0, { outline: true });
      }
      box(g, width * 0.72 + 0.4, 0.4, 0.5, ringColor, 0, 4.0, 0, { outline: true });
    }
    return g;
  }

  const courseSpecs = [
    { id: 'start', type: 'start', x: 0, z: 18, radius: 7, label: 'START', ring: '#ffd93d', banner: '#ff5ea8' },
    { id: 'cp1', type: 'checkpoint', x: -17, z: 5, radius: 6, label: 'POOL GAP', number: 1, ring: '#ffd93d', banner: '#ffd93d' },
    { id: 'cp2', type: 'checkpoint', x: 17, z: -6, radius: 6, label: 'KICKER LINE', number: 2, ring: '#52f2a8', banner: '#52f2a8' },
    { id: 'cp3', type: 'checkpoint', x: -9, z: -21, radius: 6, label: 'RAIL YARD', number: 3, ring: '#ff8fc5', banner: '#ff8fc5' },
    { id: 'finish', type: 'finish', x: 7, z: -31, radius: 7, label: 'FINISH', ring: '#8c5bff', banner: '#8c5bff' },
  ];

  const courseGates = courseSpecs.map((spec, index) => {
    const group = gateArch({
      x: spec.x,
      z: spec.z,
      type: spec.type,
      number: spec.number,
      ringColor: spec.ring,
      bannerColor: spec.banner,
      width: spec.type === 'checkpoint' ? 10 : 11,
    });
    // Face the next marker so checkpoint rings read as part of the line.
    const next = courseSpecs[Math.min(index + 1, courseSpecs.length - 1)];
    const prev = courseSpecs[Math.max(0, index - 1)];
    const tx = (next.x - prev.x) || 0;
    const tz = (next.z - prev.z) || -1;
    if (spec.type === 'checkpoint') group.rotation.y = Math.atan2(tx, tz);
    return { ...spec, index, group };
  });

  // Dashed route line.
  for (let i = 0; i < courseSpecs.length - 1; i += 1) {
    const a = courseSpecs[i];
    const b = courseSpecs[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    for (let dist = 5; dist < len - 3; dist += 4.2) {
      const px = a.x + (dx / len) * dist;
      const pz = a.z + (dz / len) * dist;
      const dash = box(root, 0.42, 0.03, 1.6, i % 2 ? '#ffd93d' : '#fff6dc', px, 0.035, pz, {
        outline: false,
        cast: false,
        ry: angle,
      });
      dash.receiveShadow = false;
    }
  }

  // -------------------------------------------------------------------------
  // Pet area
  // -------------------------------------------------------------------------
  const petAreaGroup = new THREE.Group();
  petAreaGroup.position.set(30, 0, 5);
  root.add(petAreaGroup);

  // Tile rug.
  const petTileTex = makeBrickTexture({ base: '#ff8fc5', dark: '#d94f92', light: '#ffb4d8', mortar: '#7b2854' });
  petTileTex.repeat.set(5, 4);
  const petTileMat = new THREE.MeshToonMaterial({ map: petTileTex, gradientMap });
  petTileMat.userData.outlineParameters = { visible: false };
  box(petAreaGroup, 18, 0.12, 14, '#ff8fc5', 0, 0.06, 0, { material: petTileMat, outline: false, cast: false });

  // Fence with a wide opening toward the plaza.
  for (let i = -8; i <= 8; i += 2) {
    if (i > -3 && i < 3) continue;
    box(petAreaGroup, 0.35, 1.8, 0.35, '#fff6dc', i, 0.9, -7, { outline: true });
    box(petAreaGroup, 0.35, 1.8, 0.35, '#fff6dc', i, 0.9, 7, { outline: true });
  }
  for (let i = -6; i <= 6; i += 2) {
    if (i > -3 && i < 3) continue;
    box(petAreaGroup, 0.35, 1.8, 0.35, '#fff6dc', -9, 0.9, i, { outline: true });
    box(petAreaGroup, 0.35, 1.8, 0.35, '#fff6dc', 9, 0.9, i, { outline: true });
  }
  box(petAreaGroup, 7, 0.35, 0.35, '#ffd93d', 0, 1.5, -7, { outline: true });
  box(petAreaGroup, 7, 0.35, 0.35, '#ffd93d', 0, 1.5, 7, { outline: true });

  // Sign arch.
  const petSign = new THREE.Group();
  petSign.position.set(0, 0, 7.6);
  petAreaGroup.add(petSign);
  box(petSign, 0.35, 3.4, 0.35, '#fff6dc', -3.3, 1.7, 0, { outline: true });
  box(petSign, 0.35, 3.4, 0.35, '#fff6dc', 3.3, 1.7, 0, { outline: true });
  box(petSign, 7.6, 1.7, 0.45, '#121522', 0, 3.6, 0, { outline: true });
  textPlane(petSign, 'PET PALS', {
    background: '#52f2a8',
    foreground: '#fff8e7',
    font: '900 74px "Arial Black", Arial, sans-serif',
    subtext: 'FLOATING FRIENDS',
    height: 200,
  }, { x: 0, y: 3.6, z: 0.24, w: 7.4, h: 1.6 });

  const petDisplays = [];
  const petPositions = [
    [-5.5, -3.8], [-1.8, -4.1], [2.0, -3.9], [5.6, -3.7],
    [-4.3, 1.6], [0, 1.8], [4.2, 1.5],
  ];
  const displayPets = ['pigeon', 'cat', 'dog', 'axolotl', 'dragon', 'capybara'];
  displayPets.forEach((id, index) => {
    const pet = Object.fromEntries([
      ['id', id],
      ['color', { pigeon: '#8dd7ff', cat: '#ffb4d8', dog: '#ffd93d', axolotl: '#52f2a8', dragon: '#b99cff', capybara: '#ffe58a' }[id]],
      ['accent', { pigeon: '#2f6bff', cat: '#ff5ea8', dog: '#ff9f1c', axolotl: '#0ea86b', dragon: '#8c5bff', capybara: '#d99b00' }[id]],
    ]);
    const [px, pz] = petPositions[index];
    const pad = new THREE.Group();
    pad.position.set(px, 0.13, pz);
    petAreaGroup.add(pad);
    cylinder(pad, 1.0, 1.15, 0.25, 8, '#fff6dc', 0, 0.12, 0, { outline: true });
    cylinder(pad, 0.7, 0.7, 0.12, 8, pet.color, 0, 0.3, 0, { outline: true });
    const model = createPetModel(pet);
    model.position.y = 2.1;
    pad.add(model);
    const sparkle = mesh(new THREE.OctahedronGeometry(0.18, 0), basicMaterial(pet.accent), { x: 1.1, y: 2.2, z: 0 });
    sparkle.userData.outlineParameters = { visible: false };
    pad.add(sparkle);
    petDisplays.push({ id, model, pad, sparkle, phase: index * 0.73 });
  });

  // -------------------------------------------------------------------------
  // Upgrade kiosks
  // -------------------------------------------------------------------------
  const upgradeStations = [];
  const stationSpecs = [
    { id: 'wheels', x: -31, z: 8, color: '#ffd93d', accent: '#ff9f1c', label: 'WHEEL LAB', price: 80 },
    { id: 'trucks', x: -31, z: -4, color: '#ff8fc5', accent: '#ff5ea8', label: 'TRUCK SHOP', price: 180 },
    { id: 'bearings', x: -31, z: -16, color: '#7dffc8', accent: '#0ea86b', label: 'SPEED GARAGE', price: 320 },
  ];
  const stationBeacons = [];
  stationSpecs.forEach((spec, i) => {
    const g = new THREE.Group();
    g.position.set(spec.x, 0, spec.z);
    g.rotation.y = Math.PI / 2;
    root.add(g);
    box(g, 7.2, 0.6, 4.2, '#121522', 0, 0.3, 0, { outline: true });
    box(g, 6.8, 3.0, 3.8, '#fff6dc', 0, 1.8, 0, { outline: true });
    box(g, 6.4, 1.3, 0.3, spec.color, 0, 3.0, -1.8, { outline: true });
    textPlane(g, spec.label, {
      background: spec.color,
      foreground: '#121522',
      width: 512,
      height: 160,
      font: '900 64px "Arial Black", Arial, sans-serif',
      subtext: `${spec.price} COINS`,
    }, { x: 0, y: 3.05, z: -1.96, w: 6.3, h: 1.25 });
    // Awning.
    for (let s = 0; s < 6; s += 1) {
      box(g, 1.05, 0.25, 2.0, s % 2 ? '#fff6dc' : spec.color, -2.65 + s * 1.06, 4.35, 0.8, { outline: true, rz: 0.04 });
    }
    box(g, 7.0, 0.35, 0.35, '#121522', 0, 4.2, 1.8, { outline: true });
    // Counter.
    box(g, 5.6, 1.2, 1.3, '#2b3a67', 0, 1.0, 1.7, { outline: true });
    // Speed icon.
    if (spec.id === 'wheels') {
      const wheel = mesh(new THREE.TorusGeometry(0.75, 0.26, 8, 14), toonMaterial(spec.color), { x: 0, y: 2.2, z: -1.9 });
      wheel.rotation.x = Math.PI / 2;
      g.add(wheel);
    } else if (spec.id === 'trucks') {
      box(g, 2.4, 0.35, 0.7, spec.color, 0, 2.2, -1.9, { outline: true });
      box(g, 0.35, 1.2, 0.7, '#121522', 0, 2.2, -1.9, { outline: true });
    } else {
      const bolt = mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.35, 6), toonMaterial(spec.color), { x: 0, y: 2.2, z: -1.9, rx: Math.PI / 2 });
      g.add(bolt);
    }
    const beacon = mesh(new THREE.OctahedronGeometry(0.48, 0), basicMaterial(spec.accent), { x: 0, y: 5.2, z: 0 });
    beacon.userData.outlineParameters = { visible: false };
    g.add(beacon);
    stationBeacons.push(beacon);
    const light = new THREE.PointLight(spec.accent, 6, 8, 2);
    light.position.set(0, 4.2, 2.2);
    g.add(light);
    upgradeStations.push({ ...spec, group: g, beacon });
    addCollider(spec.x, spec.z, 5, 8, spec.label);
  });

  // -------------------------------------------------------------------------
  // Set dressing
  // -------------------------------------------------------------------------
  // Perimeter walls.
  const wallColor = '#ffb4d8';
  for (const [x, z, w, d] of [
    [0, -45, 92, 1.4],
    [0, 45, 92, 1.4],
    [-45, 0, 1.4, 92],
    [45, 0, 1.4, 92],
  ]) {
    box(root, w, 3.2, d, wallColor, x, 1.6, z, { outline: true });
    box(root, w + 0.2, 0.45, d + 0.2, '#121522', x, 3.4, z, { outline: true });
    box(root, w + 0.1, 0.6, d + 0.1, '#2f6bff', x, 0.3, z, { outline: false });
  }

  // Graffiti wall detail.
  const graffiti = new THREE.Group();
  graffiti.position.set(8, 0, -44.1);
  root.add(graffiti);
  const graffitiColors = ['#ffd93d', '#52f2a8', '#ff5ea8', '#8c5bff', '#55c8ff'];
  graffitiColors.forEach((color, i) => {
    const panel = box(graffiti, 3.4, 2.2, 0.16, color, i * 3.3 - 6.6, 1.8, 0, { outline: false });
    panel.rotation.z = (i % 2 ? -1 : 1) * 0.08;
  });
  textPlane(graffiti, 'SKATE OR BRICK', {
    background: 'transparent',
    foreground: '#121522',
    width: 900,
    height: 170,
    font: '900 82px "Arial Black", Arial, sans-serif',
    border: '#121522',
  }, { x: 0, y: 2.0, z: 0.18, w: 16, h: 3 });

  // Background city blocks.
  const cityColors = ['#ff8fc5', '#ffd93d', '#52f2a8', '#8c5bff', '#55c8ff', '#ffb4d8'];
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2 + 0.2;
    const radius = 58 + (i % 4) * 5;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const h = 7 + (i % 5) * 3.4;
    const w = 7 + (i % 3) * 3;
    const b = box(root, w, h, w, cityColors[i % cityColors.length], x, h / 2, z, { outline: false, cast: false });
    b.receiveShadow = false;
    for (let wy = 0; wy < Math.floor(h / 3); wy += 1) {
      for (let wx = 0; wx < 2; wx += 1) {
        const win = mesh(new THREE.PlaneGeometry(1.1, 1.3), basicMaterial('#e4f8ff'), {
          x: x + (wx - 0.5) * (w * 0.45),
          y: 2 + wy * 2.4,
          z: z + (Math.sin(angle) > 0 ? -w / 2 - 0.02 : w / 2 + 0.02),
          ry: Math.sin(angle) > 0 ? Math.PI : 0,
          cast: false,
          receive: false,
        });
        win.userData.outlineParameters = { visible: false };
        root.add(win);
      }
    }
  }

  // Palm planters, lamps, benches.
  planter(root, -17, 30, 1.0);
  planter(root, 18, 30, 0.9);
  planter(root, -39, -28, 1.1);
  planter(root, 39, -30, 1.0);
  planter(root, 13, -36, 0.9);
  lampPost(root, -11, 15);
  lampPost(root, 11, 15);
  lampPost(root, -11, -30);
  lampPost(root, 19, -18);
  bench(root, -24, 22, 0.2);
  bench(root, 22, -27, -0.5);
  trashCan(root, -19, 16);
  trashCan(root, 21, -12);
  hydrant(root, 12, 21);

  // Rails (colliders + visual).
  function rail(x, z, len, ry = 0) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    root.add(g);
    box(g, 0.22, 0.22, len, '#ffd93d', 0, 1.1, 0, { outline: true });
    for (const sz of [-len / 2 + 0.4, len / 2 - 0.4]) {
      box(g, 0.18, 1.1, 0.18, '#121522', 0, 0.55, sz, { outline: true });
    }
    addCollider(x, z, ry ? len : 0.5, ry ? 0.5 : len, 'rail');
  }
  rail(-24, -15, 7, 0.2);
  rail(25, -22, 7, -0.4);

  // Quarter pipe silhouette at the back.
  const qp = new THREE.Group();
  qp.position.set(-30, 0, -36);
  root.add(qp);
  box(qp, 16, 1.2, 8, '#8c5bff', 0, 0.6, 0, { outline: true });
  box(qp, 16, 3.2, 1.5, '#8c5bff', 0, 2.2, -3.2, { outline: true, rx: -0.35 });
  box(qp, 16.4, 0.25, 1.8, '#ffd93d', 0, 3.95, -3.9, { outline: true, rx: -0.35 });
  addCollider(-30, -36, 16, 6, 'quarter pipe');

  // Flags on poles.
  for (const [x, z, color] of [[-8, 36, '#ff5ea8'], [8, 36, '#ffd93d'], [36, -8, '#52f2a8']]) {
    const pole = new THREE.Group();
    pole.position.set(x, 0, z);
    root.add(pole);
    cylinder(pole, 0.08, 0.1, 6, 5, '#2b3a67', 0, 3, 0, { outline: true });
    const flag = box(pole, 2.2, 1.2, 0.08, color, 1.15, 5.2, 0, { outline: true });
    flag.rotation.z = -0.08;
    animated.push({ type: 'flag', object: flag, phase: x * 0.2 + z * 0.1 });
  }

  // Clouds.
  const clouds = [];
  for (let i = 0; i < 8; i += 1) {
    const c = cloud(root, -80 + i * 22, 26 + (i % 3) * 5, -55 + (i % 4) * 28, 1.3 + (i % 3) * 0.35);
    clouds.push({ object: c, speed: 0.35 + (i % 4) * 0.12, startX: c.position.x });
    animated.push({ type: 'cloud', object: c, speed: 0.35 + (i % 4) * 0.12, startX: c.position.x });
  }

  // Birds.
  for (let i = 0; i < 5; i += 1) {
    const bird = new THREE.Group();
    bird.position.set(-15 + i * 8, 16 + (i % 2) * 2, -30 - i * 4);
    root.add(bird);
    const wingMat = toonMaterial('#121522', { outline: false });
    const left = mesh(new THREE.BoxGeometry(1.2, 0.08, 0.3), wingMat, { x: -0.6, y: 0, z: 0, cast: false });
    const right = mesh(new THREE.BoxGeometry(1.2, 0.08, 0.3), wingMat, { x: 0.6, y: 0, z: 0, cast: false });
    left.rotation.z = 0.35;
    right.rotation.z = -0.35;
    bird.add(left, right);
    animated.push({ type: 'bird', object: bird, left, right, phase: i * 0.8 });
  }

  // -------------------------------------------------------------------------
  // Update + API
  // -------------------------------------------------------------------------
  const bounds = { minX: -42.5, maxX: 42.5, minZ: -42.5, maxZ: 42.5 };
  const spawn = { x: 0, z: 28, heading: Math.PI };

  function update(dt, time) {
    for (const item of animated) {
      if (item.type === 'cloud') {
        item.object.position.x += item.speed * dt;
        if (item.object.position.x > 92) item.object.position.x = -92;
        item.object.position.y += Math.sin(time * 0.3 + item.startX) * dt * 0.05;
      } else if (item.type === 'flag') {
        item.object.rotation.y = Math.sin(time * 2.3 + item.phase) * 0.18;
        item.object.rotation.z = -0.08 + Math.sin(time * 3.1 + item.phase) * 0.05;
      } else if (item.type === 'bird') {
        const flap = Math.sin(time * 6 + item.phase) * 0.28;
        item.left.rotation.z = 0.35 + flap;
        item.right.rotation.z = -0.35 - flap;
        item.object.position.x += dt * 1.2;
        if (item.object.position.x > 50) item.object.position.x = -50;
      }
    }
    for (const pet of petDisplays) {
      pet.model.position.y = 2.1 + Math.sin(time * 2.1 + pet.phase) * 0.22;
      pet.model.rotation.y = Math.sin(time * 0.7 + pet.phase) * 0.35 + 0.2;
      pet.sparkle.rotation.y += dt * 2.2;
      pet.sparkle.position.y = 2.2 + Math.cos(time * 2.6 + pet.phase) * 0.25;
      pet.pad.rotation.y = Math.sin(time * 0.4 + pet.phase) * 0.04;
    }
    for (let i = 0; i < gatePulse.length; i += 1) {
      const object = gatePulse[i];
      const base = object.geometry.type === 'TorusGeometry' ? 1 : 0.12;
      if (object.material) object.material.opacity = base * (0.8 + Math.sin(time * 3 + i) * 0.2);
      object.rotation.z = time * 0.25 * (i % 2 ? -1 : 1);
    }
    for (let i = 0; i < stationBeacons.length; i += 1) {
      const beacon = stationBeacons[i];
      beacon.rotation.y += dt * 1.4;
      beacon.position.y = 5.2 + Math.sin(time * 2 + i) * 0.15;
    }
  }

  function setStationStates({ unlocked, owned }) {
    upgradeStations.forEach((station) => {
      const isUnlocked = unlocked.includes(station.id);
      const isOwned = owned.includes(station.id);
      station.beacon.material.color.set(isOwned ? '#fff6dc' : isUnlocked ? station.accent : '#6b6f85');
      station.beacon.material.opacity = isUnlocked || isOwned ? 1 : 0.55;
      station.beacon.material.transparent = true;
      station.group.traverse((child) => {
        if (child.isMesh && child.material?.userData?.outlineParameters) {
          // Keep outlines but slightly desaturate locked awning lights via beacon only.
        }
      });
    });
  }

  function setCourseProgress(progress) {
    // Materials are shared across the set, so progress feedback is a safe
    // transform pulse instead of mutating a cached material's emissive color.
    courseGates.forEach((gate, index) => {
      const active = index === progress;
      gate.group.scale.setScalar(active ? 1.035 : 1);
    });
  }

  return {
    scene,
    root,
    bounds,
    spawn,
    colliders,
    ramps,
    platforms,
    groundHeightAt,
    courseGates,
    petArea: { x: 30, z: 5, radius: 9.5, group: petAreaGroup },
    upgradeStations,
    petDisplays,
    update,
    setStationStates,
    setCourseProgress,
    sunLight,
    clouds,
  };
}
