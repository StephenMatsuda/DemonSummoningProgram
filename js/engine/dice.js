// Dice: rolling, and the dice ladder from the Core Rules.
// Ladder: 0, 1, d4, d6, d8, d10, d12. Above d12 each d12 gains an extra die that starts at d4
// (d12+d4, d12+d6, ...). Below d4 a die becomes a flat 1, then 0.

export const LADDER = [0, 1, 4, 6, 8, 10, 12];

/** Random source; tests swap it for a fixed sequence. */
let rng = Math.random;
let roller = null; // tests: (size) => the result to return
export function setRng(fn) { rng = fn || Math.random; }
export function setRoller(fn) { roller = fn || null; }

export function rollDie(size) {
  if (size <= 1) return size; // flat 0 or 1
  if (roller) return roller(size);
  return 1 + Math.floor(rng() * size);
}

/**
 * Moves one die `steps` along the ladder.
 * Returns the pieces that replace it: [12, 4] for d12 stepped up once, [1] for a flat 1, [0] for nothing.
 */
export function stepDie(size, steps) {
  let idx = LADDER.indexOf(size);
  if (idx < 0) idx = LADDER.indexOf(8);
  const target = idx + steps;
  if (target <= LADDER.length - 1) return [LADDER[Math.max(0, target)]];
  // Above d12: the extra die starts at d4 and climbs d4, d6, d8, d10, d12.
  const extraIdx = target - (LADDER.length - 1) + 1; // 1 step over -> index 2 (d4)
  return [12, LADDER[Math.min(extraIdx, LADDER.length - 1)]];
}

/** "2d8" stepped by n -> list of dice sizes (flat 1s and 0s included). */
export function ladderDice(count, size, steps) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(...stepDie(size, steps));
  return out;
}

/** Text for a dice list: [8, 8] -> "2d8", [12, 4, 12, 4] -> "2d12 + 2d4", [1, 1] -> "2". */
export function diceText(list) {
  const counts = new Map();
  let flat = 0;
  for (const d of list) { if (d <= 1) flat += d; else counts.set(d, (counts.get(d) || 0) + 1); }
  const parts = [...counts.entries()].sort((a, b) => b[0] - a[0]).map(([s, n]) => `${n}d${s}`);
  if (flat) parts.push(String(flat));
  return parts.join(' + ') || '0';
}

/** Rolls every die in a list. Returns {rolls:[{size, value}], total}. */
export function rollList(list) {
  const rolls = list.map(size => ({ size, value: rollDie(size) }));
  return { rolls, total: rolls.reduce((s, r) => s + r.value, 0) };
}

/** Number of hits for a skill's hit text: {fixed} or {die, count, plus, min, max}. */
export function rollHits(hits) {
  if (!hits || hits.fixed) return { count: hits?.fixed || 1, roll: null };
  let r = 0;
  for (let i = 0; i < (hits.count || 1); i++) r += rollDie(hits.die); // "2d6": the dice are added up
  let n = r + (hits.plus || 0);
  if (hits.min) n = Math.max(n, hits.min);
  if (hits.max) n = Math.min(n, hits.max);
  return { count: n, roll: r };
}

export function d20() { return rollDie(20); }
