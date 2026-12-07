/**
 * save.js - persistent player progress for Brick & Board.
 *
 * Everything here is dependency-free, DOM-free and defensive. `localStorage`
 * can be unavailable (private mode, SSR, blocked cookies), full (quota
 * exceeded) or hold data written by an older or broken build, so no function
 * in this module throws because of the storage layer: callers get a fresh
 * default save, the sanitized contents, or `false`.
 *
 * A save is plain JSON:
 *
 *   {
 *     version: 1,
 *     player: { money, gems, wins, level, xp },
 *     pets: [id, ...],
 *     upgrades: [id, ...],
 *     daily: { lastClaimDate, streakIndex },
 *     settings: { volume, muted },
 *     stats: { runsCompleted, bestTimeMs, totalDistance },
 *     createdAt, updatedAt
 *   }
 */

/** localStorage key used by the game. */
export const SAVE_KEY = 'brick-and-board-save-v1';

/** Current on-disk save schema version. */
const SAVE_VERSION = 1;

/** Number of days in the daily-reward streak cycle. */
const DAILY_STREAK_LENGTH = 7;

/** Caps that keep corrupted saves from producing absurd values. */
const MAX_LEVEL = 9999;
const MAX_XP = 1_000_000_000;
const MAX_CURRENCY = 1_000_000_000;
const MAX_COUNT = 1_000_000_000;
const MAX_DISTANCE = 1_000_000_000;
const MAX_IDS = 64;
const MAX_ID_LENGTH = 64;
const MAX_LEVEL_UPS = 10_000;

const DEFAULT_PLAYER = Object.freeze({
  money: 120,
  gems: 8,
  wins: 0,
  level: 1,
  xp: 0,
});

const DEFAULT_DAILY = Object.freeze({
  lastClaimDate: null,
  streakIndex: -1,
});

const DEFAULT_SETTINGS = Object.freeze({
  volume: 0.65,
  muted: false,
});

const DEFAULT_STATS = Object.freeze({
  runsCompleted: 0,
  bestTimeMs: null,
  totalDistance: 0,
});

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/* ------------------------------------------------------------------ */
/* Small shared helpers                                                */
/* ------------------------------------------------------------------ */

/** Build a brand new save with fresh timestamps. */
function createDefaultSave() {
  const now = new Date().toISOString();
  return {
    version: SAVE_VERSION,
    player: { ...DEFAULT_PLAYER },
    pets: [],
    upgrades: [],
    daily: { ...DEFAULT_DAILY },
    settings: { ...DEFAULT_SETTINGS },
    stats: { ...DEFAULT_STATS },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Canonical shape of a new save. Treat it as a read-only template: functions
 * in this module always work on fresh copies, and callers that mutate a save
 * should clone it first (e.g. `sanitizeSave({})` or `loadSave()`).
 */
export const DEFAULT_SAVE = createDefaultSave();

/** Safe access to the global localStorage: can throw in sandboxed contexts. */
function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Coerce to a plain object; anything else becomes an empty object. */
function asObject(value) {
  return isPlainObject(value) ? value : {};
}

/** Coerce to a finite number, accepting numeric strings from old saves. */
function finiteNumber(value, fallback) {
  let number = NaN;
  if (typeof value === 'number') {
    number = value;
  } else if (typeof value === 'string' && value.trim() !== '') {
    number = Number(value);
  }
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Clamp to an integer inside [min, max], using `fallback` for bad input. */
function clampInt(value, min, max, fallback) {
  return clamp(Math.floor(finiteNumber(value, fallback)), min, max);
}

/** Clamp to a float inside [min, max], using `fallback` for bad input. */
function clampNumber(value, min, max, fallback) {
  return clamp(finiteNumber(value, fallback), min, max);
}

/** Turn anything date-like into a valid Date (falls back to "now"). */
function toValidDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

/** Validate a `YYYY-MM-DD` string and return it normalized, or null. */
function sanitizeDateKey(value) {
  if (typeof value !== 'string') return null;
  const match = DATE_KEY_RE.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Round-trip through a Date to reject things like 2026-13-45.
  const probe = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** Normalize an ISO-ish timestamp to ISO, or null when invalid. */
function sanitizeTimestamp(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Clean a list of owned ids: strings only, trimmed, deduped, capped. */
function sanitizeIdList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const ids = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const id = entry.trim().slice(0, MAX_ID_LENGTH);
    if (id === '' || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= MAX_IDS) break;
  }
  return ids;
}

/** Milliseconds from `now` until the next local midnight (DST aware). */
function msUntilNextLocalMidnight(now) {
  const date = toValidDate(now);
  const nextMidnight = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + 1,
    0,
    0,
    0,
    0,
  );
  return Math.max(0, nextMidnight.getTime() - date.getTime());
}

/* ------------------------------------------------------------------ */
/* XP / levels                                                         */
/* ------------------------------------------------------------------ */

/**
 * XP required to advance from `level` to the next level.
 * Linear-ish curve: 100 at level 1, +75 per level (100, 175, 250, ...).
 *
 * @param {number} level 1-based level.
 * @returns {number} XP needed to reach level + 1.
 */
export function xpForLevel(level) {
  const normalized = Math.max(1, Math.floor(finiteNumber(level, 1)));
  return 100 + (normalized - 1) * 75;
}

/**
 * Add XP to a player object, resolving as many level-ups as needed.
 * Mutates `player.level` and `player.xp`.
 *
 * @param {{ level?: number, xp?: number }} player
 * @param {number} amount XP to add (fractions are floored, huge values capped).
 * @returns {number} Number of levels gained.
 */
function grantXp(player, amount) {
  const gain = clamp(Math.floor(finiteNumber(amount, 0)), 0, MAX_XP);
  if (gain <= 0) return 0;

  let level = clampInt(player.level, 1, MAX_LEVEL, 1);
  let xp = clampInt(player.xp, 0, MAX_XP, 0) + gain;
  let gained = 0;
  let needed = xpForLevel(level);

  while (xp >= needed && level < MAX_LEVEL && gained < MAX_LEVEL_UPS) {
    xp -= needed;
    level += 1;
    gained += 1;
    needed = xpForLevel(level);
  }

  // Absurd input that hit a cap: keep progress inside the current level.
  if (xp >= needed) xp = needed - 1;

  player.level = level;
  player.xp = xp;
  return gained;
}

/**
 * Add XP to a save's player, handling multiple level-ups in one call.
 * Mutates `state.player.level` and `state.player.xp`.
 *
 * @param {object} state A save object (see module docs).
 * @param {number} amount XP to add.
 * @returns {number} Number of levels gained (0 for invalid input).
 */
export function addXp(state, amount) {
  if (!isPlainObject(state) || !isPlainObject(state.player)) return 0;
  return grantXp(state.player, amount);
}

/* ------------------------------------------------------------------ */
/* Sanitizing                                                          */
/* ------------------------------------------------------------------ */

function sanitizePlayer(raw) {
  const source = asObject(raw);
  const player = {
    money: clampInt(source.money, 0, MAX_CURRENCY, DEFAULT_PLAYER.money),
    gems: clampInt(source.gems, 0, MAX_CURRENCY, DEFAULT_PLAYER.gems),
    wins: clampInt(source.wins, 0, MAX_COUNT, DEFAULT_PLAYER.wins),
    level: clampInt(source.level, 1, MAX_LEVEL, DEFAULT_PLAYER.level),
    xp: 0,
  };
  // Roll any stored XP overflow into levels so the UI never shows an
  // XP bar past 100%.
  grantXp(player, clampInt(source.xp, 0, MAX_XP, DEFAULT_PLAYER.xp));
  return player;
}

/**
 * Validate arbitrary stored data and merge it with the defaults.
 * Accepts an object or a JSON string; never throws for malformed input.
 * Unknown fields are dropped, numbers are clamped, arrays deduped.
 *
 * @param {unknown} raw Value previously produced by persistSave (or anything).
 * @returns {object} A complete, valid save object.
 */
export function sanitizeSave(raw) {
  let source = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      source = null;
    }
  }

  const data = asObject(source);
  const daily = asObject(data.daily);
  const settings = asObject(data.settings);
  const stats = asObject(data.stats);

  const lastClaimDate = sanitizeDateKey(daily.lastClaimDate);
  const createdAt =
    sanitizeTimestamp(data.createdAt) ??
    sanitizeTimestamp(data.updatedAt) ??
    new Date().toISOString();
  const updatedAt = sanitizeTimestamp(data.updatedAt) ?? createdAt;

  const bestTime = finiteNumber(stats.bestTimeMs, NaN);

  return {
    version: SAVE_VERSION,
    player: sanitizePlayer(data.player),
    pets: sanitizeIdList(data.pets),
    upgrades: sanitizeIdList(data.upgrades),
    daily: {
      lastClaimDate,
      // A streak only makes sense together with a claim date.
      streakIndex: lastClaimDate
        ? clampInt(daily.streakIndex, 0, DAILY_STREAK_LENGTH - 1, 0)
        : -1,
    },
    settings: {
      volume: clampNumber(settings.volume, 0, 1, DEFAULT_SETTINGS.volume),
      muted:
        typeof settings.muted === 'boolean'
          ? settings.muted
          : DEFAULT_SETTINGS.muted,
    },
    stats: {
      runsCompleted: clampInt(
        stats.runsCompleted,
        0,
        MAX_COUNT,
        DEFAULT_STATS.runsCompleted,
      ),
      bestTimeMs:
        Number.isFinite(bestTime) && bestTime > 0
          ? clamp(bestTime, 1, Number.MAX_SAFE_INTEGER)
          : null,
      totalDistance: clampNumber(
        stats.totalDistance,
        0,
        MAX_DISTANCE,
        DEFAULT_STATS.totalDistance,
      ),
    },
    createdAt,
    updatedAt,
  };
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

/**
 * Load the save from storage, falling back to a fresh default save when the
 * storage is missing, empty, unreadable or contains malformed JSON.
 *
 * @param {Storage|{ getItem?: Function }} [storage=globalThis.localStorage]
 * @returns {object} A complete, valid save object.
 */
export function loadSave(storage = getDefaultStorage()) {
  const store = storage ?? getDefaultStorage();
  if (!store || typeof store.getItem !== 'function') return createDefaultSave();

  let stored;
  try {
    stored = store.getItem(SAVE_KEY);
  } catch {
    return createDefaultSave();
  }

  if (stored == null || stored === '') return createDefaultSave();
  // Tolerate fake storages that hand back an already-parsed value.
  if (typeof stored !== 'string') return sanitizeSave(stored);

  try {
    return sanitizeSave(JSON.parse(stored));
  } catch {
    return createDefaultSave();
  }
}

/**
 * Serialize and store a save. Never throws: returns false when the storage is
 * unavailable, full (quota exceeded) or not serializable.
 *
 * @param {object} state Save object to persist.
 * @param {Storage|{ setItem?: Function }} [storage=globalThis.localStorage]
 * @returns {boolean} True when the save was written.
 */
export function persistSave(state, storage = getDefaultStorage()) {
  const store = storage ?? getDefaultStorage();
  if (!store || typeof store.setItem !== 'function') return false;

  try {
    const snapshot = sanitizeSave(state);
    snapshot.updatedAt = new Date().toISOString();
    store.setItem(SAVE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

/**
 * Clear the stored save and return a fresh default save for in-memory use.
 * If the storage cannot remove the entry it is overwritten with defaults
 * instead; if that also fails the returned state is still a clean save.
 *
 * @param {Storage|{ removeItem?: Function, setItem?: Function }} [storage=globalThis.localStorage]
 * @returns {object} A fresh default save.
 */
export function resetSave(storage = getDefaultStorage()) {
  const store = storage ?? getDefaultStorage();
  const fresh = createDefaultSave();

  if (store && typeof store.removeItem === 'function') {
    try {
      store.removeItem(SAVE_KEY);
      return fresh;
    } catch {
      // Fall through and try to overwrite instead.
    }
  }

  if (store && typeof store.setItem === 'function') {
    try {
      store.setItem(SAVE_KEY, JSON.stringify(fresh));
    } catch {
      // Storage is unusable; the caller still gets a clean in-memory save.
    }
  }

  return fresh;
}

/* ------------------------------------------------------------------ */
/* Dates and the daily reward                                          */
/* ------------------------------------------------------------------ */

/**
 * Local calendar date key (`YYYY-MM-DD`). Invalid input falls back to now.
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
export function dateKey(date = new Date()) {
  const value = toValidDate(date);
  return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
}

/**
 * Local date key for the day before `date` (DST and month/year safe).
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
export function previousDateKey(date = new Date()) {
  const value = toValidDate(date);
  // Local noon avoids DST transitions that can skip/repeat midnight.
  const previous = new Date(
    value.getFullYear(),
    value.getMonth(),
    value.getDate() - 1,
    12,
    0,
    0,
    0,
  );
  return dateKey(previous);
}

/**
 * Describe the daily reward for the current moment.
 *
 * - `claimedToday`: the save already claimed today's reward.
 * - `dayIndex`: reward slot (0..6) to show/claim now.
 * - `nextResetMs`: milliseconds until the next local midnight.
 * - `canClaim`: shorthand for `!claimedToday`.
 *
 * @param {object} state Save object.
 * @param {Date} [now=new Date()] Injectable clock (for tests).
 * @returns {{ claimedToday: boolean, dayIndex: number, nextResetMs: number, canClaim: boolean }}
 */
export function getDailyStatus(state, now = new Date()) {
  const today = dateKey(now);
  const yesterday = previousDateKey(now);
  const daily = asObject(asObject(state).daily);
  const lastClaimDate = sanitizeDateKey(daily.lastClaimDate);
  const streakIndex = clampInt(
    daily.streakIndex,
    -1,
    DAILY_STREAK_LENGTH - 1,
    -1,
  );

  const claimedToday = lastClaimDate === today;
  let dayIndex;
  if (claimedToday) {
    // Already claimed: show the slot that was claimed.
    dayIndex = clamp(streakIndex, 0, DAILY_STREAK_LENGTH - 1);
  } else if (lastClaimDate === yesterday) {
    // Consecutive day: advance the streak (wrapping after day 7).
    dayIndex =
      ((streakIndex + 1) % DAILY_STREAK_LENGTH + DAILY_STREAK_LENGTH) %
      DAILY_STREAK_LENGTH;
  } else {
    // First claim, or the streak was broken.
    dayIndex = 0;
  }

  return {
    claimedToday,
    dayIndex,
    nextResetMs: msUntilNextLocalMidnight(now),
    canClaim: !claimedToday,
  };
}
