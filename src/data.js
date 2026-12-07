// Shared game content. Keeping the numbers here makes the odds and prices
// rendered in the UI exactly the same values used by the draw / purchase code.

export const PET_DRAW_COST = 60;

export const PETS = [
  {
    id: 'pigeon',
    name: 'Plaza Pigeon',
    emoji: '🐦',
    rarity: 'common',
    weight: 45,
    speedBonus: 0.02,
    color: '#8dd7ff',
    accent: '#2f6bff',
    blurb: 'Streetwise little wingman.',
  },
  {
    id: 'cat',
    name: 'Kickflip Cat',
    emoji: '🐱',
    rarity: 'common',
    weight: 28,
    speedBonus: 0.03,
    color: '#ffb4d8',
    accent: '#ff5ea8',
    blurb: 'Lands every trick on all nine lives.',
  },
  {
    id: 'dog',
    name: 'Ollie Pup',
    emoji: '🐶',
    rarity: 'rare',
    weight: 15,
    speedBonus: 0.05,
    color: '#ffd93d',
    accent: '#ff9f1c',
    blurb: 'Chases the board. Never the mail.',
  },
  {
    id: 'axolotl',
    name: 'Grind Axolotl',
    emoji: '🦎',
    rarity: 'epic',
    weight: 8,
    speedBonus: 0.07,
    color: '#52f2a8',
    accent: '#0ea86b',
    blurb: 'Slippery, smiley, rail-happy.',
  },
  {
    id: 'dragon',
    name: 'Kicker Dragon',
    emoji: '🐲',
    rarity: 'legendary',
    weight: 3,
    speedBonus: 0.10,
    color: '#b99cff',
    accent: '#8c5bff',
    blurb: 'Small wings. Enormous send.',
  },
  {
    id: 'capybara',
    name: 'Golden Capy',
    emoji: '🐹',
    rarity: 'legendary',
    weight: 1,
    speedBonus: 0.15,
    color: '#ffe58a',
    accent: '#d99b00',
    blurb: 'Unbothered. Unlocked. Unreasonably fast.',
  },
];

export const PET_BY_ID = Object.fromEntries(PETS.map((pet) => [pet.id, pet]));
export const PET_WEIGHT_TOTAL = PETS.reduce((sum, pet) => sum + pet.weight, 0);

export function petOddsPercent(pet) {
  return (pet.weight / PET_WEIGHT_TOTAL) * 100;
}

/** Strict weighted draw using the same weights shown on the cards. */
export function drawPet(random = Math.random) {
  let roll = random() * PET_WEIGHT_TOTAL;
  for (const pet of PETS) {
    roll -= pet.weight;
    if (roll < 0) return pet;
  }
  return PETS[PETS.length - 1];
}

export function petSpeedBonus(ownedIds = []) {
  return ownedIds.reduce((sum, id) => sum + (PET_BY_ID[id]?.speedBonus ?? 0), 0);
}

export const UPGRADES = [
  {
    id: 'wheels',
    name: 'Turbo Wheels',
    short: 'WHEELS',
    station: 'WHEEL LAB',
    cost: 80,
    winsRequired: 0,
    speedBonus: 0.08,
    color: '#ffd93d',
    accent: '#ff9f1c',
    blurb: 'Fatter urethane. Faster roll-out.',
  },
  {
    id: 'trucks',
    name: 'Carve Trucks',
    short: 'TRUCKS',
    station: 'TRUCK SHOP',
    cost: 180,
    winsRequired: 2,
    speedBonus: 0.12,
    color: '#ff8fc5',
    accent: '#ff5ea8',
    blurb: 'Tighter turns, snappier exits.',
  },
  {
    id: 'bearings',
    name: 'Rocket Bearings',
    short: 'BEARINGS',
    station: 'SPEED GARAGE',
    cost: 320,
    winsRequired: 5,
    speedBonus: 0.18,
    color: '#7dffc8',
    accent: '#0ea86b',
    blurb: 'ABEC-∞ ceramic spin. Pure zoom.',
  },
];

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((upgrade) => [upgrade.id, upgrade]));

export function upgradeSpeedBonus(ownedIds = []) {
  return ownedIds.reduce((sum, id) => sum + (UPGRADE_BY_ID[id]?.speedBonus ?? 0), 0);
}

export const DAILY_REWARDS = [
  { label: 'Warm-up', money: 40, gems: 0, wins: 0 },
  { label: 'Gem drop', money: 0, gems: 6, wins: 0 },
  { label: 'Coin run', money: 70, gems: 0, wins: 0 },
  { label: 'Win streak', money: 0, gems: 0, wins: 1 },
  { label: 'Double dip', money: 50, gems: 12, wins: 0 },
  { label: 'Big bag', money: 120, gems: 0, wins: 0 },
  { label: 'Plaza legend', money: 0, gems: 20, wins: 1 },
];

export function rewardText(reward) {
  const parts = [];
  if (reward.money) parts.push(`+${reward.money} coins`);
  if (reward.gems) parts.push(`+${reward.gems} gems`);
  if (reward.wins) parts.push(`+${reward.wins} win${reward.wins > 1 ? 's' : ''}`);
  return parts.join(' · ') || 'Mystery prize';
}

export function rewardChips(reward) {
  const chips = [];
  if (reward.money) chips.push({ type: 'coin', label: `+${reward.money}` });
  if (reward.gems) chips.push({ type: 'gem', label: `+${reward.gems}` });
  if (reward.wins) chips.push({ type: 'win', label: `+${reward.wins} WIN` });
  return chips;
}

export const COURSE_REWARD = { baseMoney: 55, baseXp: 80, win: 1 };

export const RARITY_LABEL = {
  common: 'COMMON',
  rare: 'RARE',
  epic: 'EPIC',
  legendary: 'LEGENDARY',
};
