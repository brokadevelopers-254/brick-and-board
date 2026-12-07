import '@fontsource/bungee/400.css';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import './styles.css';

import * as THREE from 'three';
import { OutlineEffect } from 'three/addons/effects/OutlineEffect.js';

import { createWorld } from './world.js';
import { createSkater } from './skater.js';
import { GameUI } from './ui.js';
import { AudioEngine } from './audio.js';
import {
  DAILY_REWARDS,
  COURSE_REWARD,
  PET_DRAW_COST,
  UPGRADE_BY_ID,
  UPGRADES,
  drawPet,
  petSpeedBonus,
  rewardText,
  upgradeSpeedBonus,
} from './data.js';
import {
  addXp,
  dateKey,
  getDailyStatus,
  loadSave,
  persistSave,
  xpForLevel,
} from './save.js';

// ---------------------------------------------------------------------------
// Renderer / scene
// ---------------------------------------------------------------------------
const host = document.querySelector('#scene-host');
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.className = 'game-canvas';
host.append(renderer.domElement);

const TEST_NO_RENDER = import.meta.env.DEV && new URLSearchParams(window.location.search).has('noRender');

const outline = new OutlineEffect(renderer, {
  defaultThickness: 0.0035,
  defaultColor: [0.055, 0.06, 0.075],
  defaultAlpha: 1,
  defaultKeepAlive: true,
});

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 250);
const world = createWorld();
const skater = createSkater(world.scene);

// ---------------------------------------------------------------------------
// Save / audio / UI
// ---------------------------------------------------------------------------
const save = loadSave();
const audio = new AudioEngine({
  volume: save.settings.volume,
  muted: save.settings.muted,
});

const ui = new GameUI({
  onStart: () => startGame(),
  onOpenDaily: () => openDaily(),
  onOpenPets: () => openPets(),
  onToggleMute: () => toggleMute(),
  onVolumeChange: (volume) => setVolume(volume),
});

// ---------------------------------------------------------------------------
// Player + camera state
// ---------------------------------------------------------------------------
const player = {
  x: world.spawn.x,
  y: 0,
  z: world.spawn.z,
  heading: world.spawn.heading,
  speed: 0,
  verticalVelocity: 0,
  airborne: false,
};

let cameraYaw = player.heading + Math.PI;
let cameraPitch = 0.31;
let cameraDistance = 9.4;
let draggingCamera = false;
let lastPointerX = 0;
let lastPointerY = 0;
let lastCameraInput = -Infinity;
let collisionCooldown = 0;
let jumpQueued = false;
let started = false;
let audioUnlockPromise = null;
let currentInteraction = null;
let drawingPet = false;

const keys = new Set();

// Touch devices get an on-screen pad. Desktop keeps the keyboard hints.
const isTouchDevice =
  window.matchMedia?.('(pointer: coarse)').matches ||
  (navigator.maxTouchPoints ?? 0) > 0 ||
  'ontouchstart' in window;

if (isTouchDevice) {
  document.body.classList.add('touch-device');
  const chips = document.querySelector('.start-chips');
  if (chips) {
    chips.innerHTML = `
      <span><kbd>◀</kbd><kbd>▶</kbd> CARVE</span>
      <span><kbd>▲</kbd> PUSH</span>
      <span><kbd>▼</kbd> BRAKE</span>
      <span><kbd>OLLIE</kbd> JUMP</span>
      <span><kbd>DRAG</kbd> CAMERA</span>`;
  }
  const startNote = document.querySelector('.start-note');
  if (startNote) startNote.textContent = 'Tap Drop In. Sound starts on your first tap. Touch controls appear in the plaza.';
}

const course = {
  active: false,
  progress: 0,
  total: world.courseGates.length,
  elapsedMs: 0,
  lastTimeMs: null,
  resetTimer: 0,
  cooldown: 0,
};

let lastFrameTime = performance.now();
let elapsedTime = 0;
let hudAccumulator = 0;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function totalSpeedBonus() {
  return petSpeedBonus(save.pets) + upgradeSpeedBonus(save.upgrades);
}

function maxSpeed() {
  return 15 * (1 + totalSpeedBonus());
}

function persist() {
  save.updatedAt = new Date().toISOString();
  persistSave(save);
}

function refreshHud() {
  const xpNeeded = xpForLevel(save.player.level);
  ui.updateStats(save, xpNeeded);
  const bonus = totalSpeedBonus();
  const ratio = Math.abs(player.speed) / maxSpeed();
  ui.updateSpeed(Math.abs(player.speed) * 3.6, ratio, bonus);
  ui.setDailyAvailable(getDailyStatus(save).canClaim);
  world.setStationStates({
    unlocked: UPGRADES.filter((upgrade) => save.player.wins >= upgrade.winsRequired).map((upgrade) => upgrade.id),
    owned: save.upgrades,
  });
}

function courseStatusText() {
  if (course.progress >= course.total) return 'COURSE CLEAR';
  if (course.active) {
    const next = world.courseGates[course.progress];
    return next ? `NEXT: ${next.label}` : 'FOLLOW THE LINE';
  }
  return 'ROLL THROUGH START';
}

function refreshCourseHud() {
  const elapsed = course.active ? course.elapsedMs : course.progress >= course.total ? course.lastTimeMs : null;
  ui.updateCourse(course.progress, course.total, courseStatusText(), elapsed);
  world.setCourseProgress(course.progress);
}

function unlockAudio() {
  if (!audioUnlockPromise) {
    audioUnlockPromise = Promise.resolve(audio.unlock())
      .then(() => {
        audio.setVolume(save.settings.volume);
        audio.setMuted(save.settings.muted);
      })
      .catch(() => {});
  }
  return audioUnlockPromise;
}

function openModalGuard() {
  return ui.isModalOpen() || ui.isStartScreenVisible();
}

function prepareForModal() {
  keys.clear();
  clearTouchPressed();
  jumpQueued = false;
  player.speed = 0;
  ui.hideInteraction();
}

// ---------------------------------------------------------------------------
// Start / settings
// ---------------------------------------------------------------------------
function startGame() {
  if (started) return;
  started = true;
  // Never block the game on an audio-context resume; unlock in the background.
  unlockAudio().then(() => audio.play('uiOpen')).catch(() => {});
  ui.hideStartScreen();
  cameraYaw = player.heading + Math.PI;
  cameraPitch = 0.31;
  ui.announce('DROP IN', 'SHRED THE PLAZA', 'ROLL THROUGH START', 2100);
}

function toggleMute() {
  save.settings.muted = !save.settings.muted;
  audio.setMuted(save.settings.muted);
  ui.setMuted(save.settings.muted, save.settings.volume);
  persist();
  audio.play(save.settings.muted ? 'uiClose' : 'uiOpen');
}

function setVolume(volume) {
  const clamped = Math.min(1, Math.max(0, volume));
  save.settings.volume = clamped;
  audio.setVolume(clamped);
  if (clamped > 0 && save.settings.muted) {
    save.settings.muted = false;
    audio.setMuted(false);
  }
  ui.setMuted(save.settings.muted, clamped);
  persist();
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
function isTypingTarget(target) {
  return target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

window.addEventListener('keydown', (event) => {
  if (isTypingTarget(event.target)) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  unlockAudio();
  if (event.repeat) return;

  if (ui.isStartScreenVisible() && (event.code === 'Space' || event.code === 'Enter')) {
    startGame();
    return;
  }

  keys.add(event.code);

  if (event.code === 'Space') jumpQueued = true;
  if (event.code === 'KeyC') recenterCamera();
  if (event.code === 'KeyE') tryInteract();
});

function clearTouchPressed() {
  document.querySelectorAll('.touch-key.is-pressed, .touch-action.is-pressed').forEach((node) => {
    node.classList.remove('is-pressed');
  });
}

window.addEventListener('keyup', (event) => {
  keys.delete(event.code);
});
window.addEventListener('blur', () => {
  keys.clear();
  clearTouchPressed();
});
window.addEventListener('pointerdown', () => unlockAudio(), { passive: true });

// On-screen touch pad. Pointer capture keeps a held button pressed even when
// the thumb drifts slightly, and separate pointers allow push + carve at once.
document.querySelectorAll('.touch-key[data-key]').forEach((button) => {
  const code = button.dataset.key;
  const release = (event) => {
    if (event) event.preventDefault();
    keys.delete(code);
    button.classList.remove('is-pressed');
  };
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    unlockAudio();
    keys.add(code);
    button.classList.add('is-pressed');
    try {
      button.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, release);
  }
});

function bindTouchAction(selector, handler) {
  const button = document.querySelector(selector);
  if (!button) return;
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    unlockAudio();
    button.classList.add('is-pressed');
    handler();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, () => button.classList.remove('is-pressed'));
  }
}
bindTouchAction('#touch-jump', () => {
  jumpQueued = true;
});
bindTouchAction('#touch-interact', () => {
  tryInteract();
});

// Camera drag.
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  draggingCamera = true;
  lastPointerX = event.clientX;
  lastPointerY = event.clientY;
  lastCameraInput = performance.now();
  canvas.setPointerCapture?.(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!draggingCamera) return;
  const dx = event.clientX - lastPointerX;
  const dy = event.clientY - lastPointerY;
  lastPointerX = event.clientX;
  lastPointerY = event.clientY;
  cameraYaw -= dx * 0.006;
  cameraPitch = THREE.MathUtils.clamp(cameraPitch + dy * 0.004, 0.06, 0.95);
  lastCameraInput = performance.now();
});
function endCameraDrag(event) {
  if (!draggingCamera) return;
  draggingCamera = false;
  if (event?.pointerId != null) canvas.releasePointerCapture?.(event.pointerId);
}
canvas.addEventListener('pointerup', endCameraDrag);
canvas.addEventListener('pointercancel', endCameraDrag);
canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  cameraDistance = THREE.MathUtils.clamp(cameraDistance + event.deltaY * 0.008, 5.2, 14);
  lastCameraInput = performance.now();
}, { passive: false });
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

function recenterCamera() {
  cameraYaw = player.heading + Math.PI;
  cameraPitch = 0.31;
  lastCameraInput = performance.now();
}

// ---------------------------------------------------------------------------
// Interaction
// ---------------------------------------------------------------------------
function findNearbyInteraction() {
  if (openModalGuard()) return null;
  for (const station of world.upgradeStations) {
    if (Math.hypot(player.x - station.x, player.z - station.z) < 6.2) {
      return { type: 'upgrade', id: station.id, text: `OPEN ${station.label}` };
    }
  }
  const petArea = world.petArea;
  if (Math.hypot(player.x - petArea.x, player.z - petArea.z) < petArea.radius) {
    return { type: 'pets', text: 'VISIT PET PALS' };
  }
  return null;
}

function updateInteractionPrompt() {
  currentInteraction = findNearbyInteraction();
  const touchInteract = document.querySelector('#touch-interact');
  if (currentInteraction) {
    ui.showInteraction(currentInteraction.text);
    touchInteract?.classList.add('is-ready');
  } else {
    ui.hideInteraction();
    touchInteract?.classList.remove('is-ready');
  }
}

function tryInteract() {
  if (openModalGuard()) return;
  const interaction = findNearbyInteraction();
  if (!interaction) return;
  if (interaction.type === 'pets') openPets();
  else openUpgrades(interaction.id);
}

// ---------------------------------------------------------------------------
// Modals: pets / daily / upgrades
// ---------------------------------------------------------------------------
function openPets() {
  if (openModalGuard()) return;
  prepareForModal();
  audio.play('uiOpen');
  ui.openPetModal({
    state: save,
    onDraw: drawPetCard,
    onClose: () => audio.play('uiClose'),
  });
}

function drawPetCard() {
  if (drawingPet) return;
  if (save.player.money < PET_DRAW_COST) {
    ui.setPetError(`Not enough coins! You need ${PET_DRAW_COST}, you have ${save.player.money}.`);
    ui.flash('bad');
    audio.play('purchaseFail');
    return;
  }
  drawingPet = true;
  ui.setPetError('');
  save.player.money -= PET_DRAW_COST;
  persist();
  refreshHud();
  ui.setPetDrawing(true);
  audio.play('drawStart');

  window.setTimeout(() => {
    const pet = drawPet();
    const duplicate = save.pets.includes(pet.id);
    let gemsWon = 0;
    if (duplicate) {
      gemsWon = 10;
      save.player.gems += gemsWon;
    } else {
      save.pets.push(pet.id);
    }
    persist();
    refreshHud();
    ui.refreshPetModal(save);
    ui.showPetReveal(pet, { duplicate, gems: gemsWon });
    ui.setPetDrawing(false);
    ui.flash('good');
    audio.play('petReveal');
    if (!duplicate) ui.toast(`${pet.name} joined! +${Math.round(pet.speedBonus * 100)}% speed`, 'reward', 3800);
    else ui.toast(`Duplicate ${pet.name}: +${gemsWon} gems`, 'reward', 3800);
    drawingPet = false;
  }, 720);
}

function openDaily() {
  if (openModalGuard()) return;
  prepareForModal();
  audio.play('uiOpen');
  const status = getDailyStatus(save);
  ui.openDailyModal({
    state: save,
    daily: status,
    onClaim: claimDaily,
    onClose: () => audio.play('uiClose'),
  });
}

function claimDaily() {
  const status = getDailyStatus(save);
  if (status.claimedToday) return;
  const reward = DAILY_REWARDS[status.dayIndex];
  if (!reward) return;
  save.player.money += reward.money;
  save.player.gems += reward.gems;
  save.player.wins += reward.wins;
  save.daily.lastClaimDate = dateKey();
  save.daily.streakIndex = status.dayIndex;
  persist();
  refreshHud();
  ui.refreshDailyModal(save, getDailyStatus(save));
  ui.announce('DAILY DROP', `DAY ${status.dayIndex + 1} CLAIMED`, rewardText(reward).toUpperCase(), 2200);
  ui.toast(rewardText(reward), 'reward', 4200);
  ui.flash('good');
  ui.burstConfetti(22);
  audio.play('rewardClaim');
}

function openUpgrades(activeId = null) {
  if (openModalGuard()) return;
  prepareForModal();
  audio.play('uiOpen');
  ui.openUpgradeModal({
    state: save,
    activeId,
    onBuy: (id) => buyUpgrade(id),
    onClose: () => audio.play('uiClose'),
  });
}

function buyUpgrade(id) {
  const upgrade = UPGRADE_BY_ID[id];
  if (!upgrade) return;
  if (save.upgrades.includes(id)) return;
  if (save.player.wins < upgrade.winsRequired) {
    ui.setUpgradeError(id, `Locked! Win ${upgrade.winsRequired} runs first. You have ${save.player.wins}.`);
    ui.flash('bad');
    audio.play('purchaseFail');
    return;
  }
  if (save.player.money < upgrade.cost) {
    ui.setUpgradeError(id, `Not enough coins! You need ${upgrade.cost}, you have ${save.player.money}.`);
    ui.flash('bad');
    audio.play('purchaseFail');
    return;
  }
  save.player.money -= upgrade.cost;
  save.upgrades.push(id);
  persist();
  refreshHud();
  ui.refreshUpgradeModal(save);
  ui.announce('UPGRADE INSTALLED', upgrade.name.toUpperCase(), `+${Math.round(upgrade.speedBonus * 100)}% SPEED`, 2200);
  ui.toast(`${upgrade.name} installed!`, 'reward', 3400);
  ui.flash('good');
  audio.play('upgrade');
}

// ---------------------------------------------------------------------------
// Course
// ---------------------------------------------------------------------------
function startCourse() {
  course.active = true;
  course.progress = 1;
  course.elapsedMs = 0;
  course.lastTimeMs = null;
  course.resetTimer = 0;
  ui.announce('RUN LIVE', 'START', 'FOLLOW THE DASHED LINE', 1700);
  audio.play('checkpoint');
  refreshCourseHud();
}

function completeCourse() {
  course.active = false;
  course.progress = course.total;
  course.lastTimeMs = course.elapsedMs;
  course.resetTimer = 3.4;
  course.cooldown = 4.2;

  const money = COURSE_REWARD.baseMoney + save.player.level * 5;
  const xp = COURSE_REWARD.baseXp;
  save.player.wins += COURSE_REWARD.win;
  save.player.money += money;
  save.stats.runsCompleted += 1;
  save.stats.bestTimeMs =
    save.stats.bestTimeMs == null ? Math.round(course.elapsedMs) : Math.min(save.stats.bestTimeMs, Math.round(course.elapsedMs));
  const levelsGained = addXp(save, xp);
  persist();
  refreshHud();
  refreshCourseHud();

  ui.announce('COURSE CLEAR', 'ROUTE COMPLETE', `+1 WIN · +${money} COINS · +${xp} XP`, 3000);
  ui.toast(`Course clear! +1 win, +${money} coins, +${xp} XP`, 'reward', 5000);
  ui.flash('good');
  ui.burstConfetti(36);
  audio.play('courseComplete');

  if (levelsGained > 0) {
    window.setTimeout(() => {
      ui.announce('LEVEL UP', `LEVEL ${save.player.level}`, 'NEW SPEED CAP UNLOCKED', 2400);
      ui.toast(`Level ${save.player.level}! New XP bar unlocked.`, 'reward', 4200);
      audio.play('levelUp');
      refreshHud();
    }, 700);
  }
}

function updateCourse(dt) {
  if (course.cooldown > 0) course.cooldown -= dt;
  if (course.resetTimer > 0) {
    course.resetTimer -= dt;
    if (course.resetTimer <= 0) {
      course.progress = 0;
      course.lastTimeMs = null;
      refreshCourseHud();
    }
  }
  if (course.active) course.elapsedMs += dt * 1000;

  const gates = world.courseGates;
  if (!course.active && course.cooldown <= 0 && course.progress === 0) {
    const startGate = gates[0];
    if (Math.hypot(player.x - startGate.x, player.z - startGate.z) < startGate.radius) startCourse();
    return;
  }
  if (!course.active) return;

  const next = gates[course.progress];
  if (!next) return;
  if (Math.hypot(player.x - next.x, player.z - next.z) < next.radius) {
    course.progress += 1;
    if (course.progress >= course.total) {
      completeCourse();
    } else {
      ui.announce('CHECKPOINT', next.label, `${course.progress} / ${course.total}`, 1600);
      ui.toast(`Checkpoint ${course.progress}/${course.total}: ${next.label}`, 'good', 2400);
      audio.play('checkpoint');
      refreshCourseHud();
    }
  }
}

// ---------------------------------------------------------------------------
// Player physics
// ---------------------------------------------------------------------------
function resolveCollisions() {
  const radius = 0.72;
  for (const collider of world.colliders) {
    const closestX = THREE.MathUtils.clamp(player.x, collider.minX, collider.maxX);
    const closestZ = THREE.MathUtils.clamp(player.z, collider.minZ, collider.maxZ);
    let dx = player.x - closestX;
    let dz = player.z - closestZ;
    let dist = Math.hypot(dx, dz);
    if (dist >= radius) continue;
    if (dist < 0.0001) {
      // Inside: push out along the nearest face.
      const left = player.x - collider.minX;
      const right = collider.maxX - player.x;
      const front = player.z - collider.minZ;
      const back = collider.maxZ - player.z;
      const min = Math.min(left, right, front, back);
      if (min === left) { dx = -1; dz = 0; dist = 0; }
      else if (min === right) { dx = 1; dz = 0; dist = 0; }
      else if (min === front) { dx = 0; dz = -1; dist = 0; }
      else { dx = 0; dz = 1; dist = 0; }
    }
    const inv = dist > 0 ? 1 / dist : 0;
    const nx = dist > 0 ? dx * inv : dx;
    const nz = dist > 0 ? dz * inv : dz;
    const push = radius - dist;
    player.x += nx * push;
    player.z += nz * push;
    if (Math.abs(player.speed) > 1.2 && collisionCooldown <= 0) {
      audio.play('collision');
      ui.flash('bad');
      collisionCooldown = 0.45;
    }
    player.speed *= 0.28;
  }

  const b = world.bounds;
  if (player.x < b.minX + radius) { player.x = b.minX + radius; player.speed *= 0.5; }
  if (player.x > b.maxX - radius) { player.x = b.maxX - radius; player.speed *= 0.5; }
  if (player.z < b.minZ + radius) { player.z = b.minZ + radius; player.speed *= 0.5; }
  if (player.z > b.maxZ - radius) { player.z = b.maxZ - radius; player.speed *= 0.5; }
}

function updatePlayer(dt) {
  collisionCooldown = Math.max(0, collisionCooldown - dt);
  const throttle = keys.has('KeyW') || keys.has('ArrowUp');
  const brake = keys.has('KeyS') || keys.has('ArrowDown');
  const turnInput = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const topSpeed = maxSpeed();

  if (throttle) {
    player.speed += 14 * dt * (1 - Math.max(0, player.speed) / topSpeed);
  } else if (brake) {
    player.speed -= 24 * dt;
  } else {
    player.speed -= (1.1 + Math.abs(player.speed) * 0.055) * dt * Math.sign(player.speed || 1);
  }
  player.speed = THREE.MathUtils.clamp(player.speed, -3.2, topSpeed);

  if (Math.abs(player.speed) > 0.05) {
    const turnRate = 0.85 + Math.min(Math.abs(player.speed), 13) * 0.1;
    player.heading -= turnInput * turnRate * dt * (player.speed < 0 ? -1 : 1);
  }

  const forwardX = Math.sin(player.heading);
  const forwardZ = Math.cos(player.heading);
  player.x += forwardX * player.speed * dt;
  player.z += forwardZ * player.speed * dt;

  resolveCollisions();

  const ground = world.groundHeightAt(player.x, player.z);

  if (jumpQueued && !player.airborne) {
    player.airborne = true;
    player.verticalVelocity = 7.4;
    audio.play('jump');
  }
  jumpQueued = false;

  if (player.airborne) {
    player.verticalVelocity -= 21 * dt;
    player.y += player.verticalVelocity * dt;
    if (player.y <= ground && player.verticalVelocity <= 0) {
      player.y = ground;
      player.airborne = false;
      player.verticalVelocity = 0;
      audio.play('land');
    }
  } else {
    player.y = ground;
  }

  skater.setPosition(player.x, player.y, player.z);
  skater.setHeading(player.heading);
  skater.update(dt, {
    speed: Math.abs(player.speed),
    grounded: !player.airborne,
    turning: turnInput,
    verticalVelocity: player.verticalVelocity,
    accelerating: throttle,
  });

  updateCourse(dt);
  updateInteractionPrompt();
  audio.updateRoll(Math.abs(player.speed), { grounded: !player.airborne });
}

function idlePlayer(dt) {
  player.speed = THREE.MathUtils.damp(player.speed, 0, 12, dt);
  skater.setPosition(player.x, player.y, player.z);
  skater.setHeading(player.heading);
  skater.update(dt, { speed: 0, grounded: true, turning: 0, verticalVelocity: 0, accelerating: false });
  audio.updateRoll(0, { grounded: true });
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
function dampAngle(current, target, lambda, dt) {
  const delta = ((target - current + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return current + delta * (1 - Math.exp(-lambda * dt));
}

function updateCamera(dt, time) {
  if (ui.isStartScreenVisible()) {
    cameraYaw += dt * 0.11;
    cameraPitch = 0.28;
    cameraDistance = 11.5;
  } else if (!draggingCamera && performance.now() - lastCameraInput > 1900 && Math.abs(player.speed) > 2.2) {
    cameraYaw = dampAngle(cameraYaw, player.heading + Math.PI, 1.3, dt);
  }

  const target = new THREE.Vector3(player.x, player.y + 1.7, player.z);
  const lookAhead = 1.3;
  const lookTarget = target.clone().add(
    new THREE.Vector3(Math.sin(player.heading) * lookAhead, 0, Math.cos(player.heading) * lookAhead),
  );
  const horizontal = Math.cos(cameraPitch) * cameraDistance;
  const desired = new THREE.Vector3(
    target.x + Math.sin(cameraYaw) * horizontal,
    target.y + Math.sin(cameraPitch) * cameraDistance + 0.8 + Math.sin(time * 0.8) * 0.03,
    target.z + Math.cos(cameraYaw) * horizontal,
  );
  desired.y = Math.max(desired.y, 1.1);
  const smoothing = 1 - Math.exp(-dt * 8.5);
  camera.position.lerp(desired, smoothing);
  camera.lookAt(lookTarget);
}

// Initial camera snap.
camera.position.set(
  player.x + Math.sin(cameraYaw) * Math.cos(cameraPitch) * cameraDistance,
  player.y + 1.7 + Math.sin(cameraPitch) * cameraDistance + 0.8,
  player.z + Math.cos(cameraYaw) * Math.cos(cameraPitch) * cameraDistance,
);
camera.lookAt(player.x, player.y + 1.7, player.z);

// ---------------------------------------------------------------------------
// HUD / daily refresh
// ---------------------------------------------------------------------------
function refreshDailyAvailability() {
  const status = getDailyStatus(save);
  ui.setDailyAvailable(status.canClaim);
  if (ui.isModalOpen() && ui.modalType === 'daily' && status.canClaim) {
    ui.refreshDailyModal(save, status);
  }
}

window.setInterval(refreshDailyAvailability, 20000);

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  outline.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
ui.setMuted(save.settings.muted, save.settings.volume);
ui.setVolume(save.settings.volume);
refreshHud();
refreshCourseHud();
updateInteractionPrompt();

// Dev-only inspection hook used by the automated browser checks. Vite strips
// this branch from production builds.
if (import.meta.env.DEV) {
  window.__brickBoard = {
    player,
    save,
    course,
    world,
    camera,
    startGame,
    openPets,
    openDaily,
    openUpgrades,
    claimDaily,
    drawPetCard,
    buyUpgrade,
    startCourse,
    completeCourse,
    updateCourse,
    updatePlayer,
    refreshHud,
    refreshCourseHud,
    persist,
  };
}

function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  const dt = Math.min(Math.max(0, now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;
  elapsedTime += dt;
  const time = elapsedTime;

  if (!ui.isBlocking() && started) updatePlayer(dt);
  else idlePlayer(dt);

  world.update(dt, time);
  updateCamera(dt, time);

  hudAccumulator += dt;
  if (hudAccumulator > 0.08) {
    hudAccumulator = 0;
    const bonus = totalSpeedBonus();
    ui.updateSpeed(Math.abs(player.speed) * 3.6, Math.abs(player.speed) / maxSpeed(), bonus);
    refreshCourseHud();
    if (!ui.isBlocking()) updateInteractionPrompt();
  }

  if (!TEST_NO_RENDER) outline.render(world.scene, camera);
}

animate();

// Save on unload as a last resort; every mutation is persisted immediately.
window.addEventListener('beforeunload', () => persist());
