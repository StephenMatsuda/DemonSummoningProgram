// Reach (Core Rules: Combat map): what a skill shows instead of its target text.
//   Melee, Ranged, or an AoE shape and size ("Circle 2", "Cone 4", "Wide line 8", "Radius 1").
// Order of authority, as the rules say:
//   1. the unique skills' own shapes (Cards & Fusion tab: Unique skill shapes),
//   2. the named exceptions: Breath skills are cones; Almighty is one size up; all-foes ailment skills
//      are a circle 2; Tetra and Makara skills reach radius 3; physical random-target skills hit
//      random adjacent foes,
//   3. the table: shape by element, size by tier. Psy is a circle and Nuclear a radius (GM Notes).
// Support skills ignore the map and reach anyone on the field.

import { PHYS } from '../rules/constants.js';

const SHAPES = [
  { elements: ['Fire', 'Almighty', 'Psy'], text: tier => `Circle ${[1, 2, 3, 4][tier - 1]}` },
  { elements: ['Force', 'Ice', 'Dark'], text: tier => `Cone ${[3, 4, 6, 8][tier - 1]}` },
  { elements: ['Elec', 'Light', 'Thrust'], text: tier => `Wide line ${[6, 8, 10, 12][tier - 1]}` },
  { elements: ['Strike', 'Slash', 'Nuclear'], text: tier => `Radius ${[1, 2, 3, 4][tier - 1]}` },
];
const TETRA_MAKARA = /^(Tetrakarn|Makarakarn|Tetraja|Tetra Break|Makara Break)$/i;

/** The skill's reach as a short text, or '' for passives. `c` (the user) decides a basic attack's gun. */
export function reachOf(s, data, c = null) {
  if (!s || s.kind === 'passive') return '';
  const own = data?.shapes?.get(s.name.toLowerCase());
  if (own) return own.replace(/,\s*1 foe$/i, '');
  if (s.basicAttack) {
    const held = c?.weapon ? data?.weapons?.get(c.weapon.toLowerCase()) : null; // a weapon can have its own shape
    return held?.shape ? held.shape.replace(/,\s*1 foe$/i, '') : c?.gunAttack ? 'Ranged' : 'Melee';
  }
  if (s.stStrike) return 'Melee'; // Raptor-, Draco- and Tiamatstrikes (2026-12-13)
  if (TETRA_MAKARA.test(s.name)) return 'Radius 3';
  const t = (s.target || '').toLowerCase();
  if (/line of sight/.test(t)) return 'Everyone who can see you';
  const damaging = !!(s.damage || s.damageText);
  const ailmentOnly = s.kind === 'ailment' && !damaging;
  // Skills whose target names their reach (Weakness reading and implant: "1 foe, Melee", "Foes in a circle 3")
  const named = /,\s*(Melee|Ranged)$/i.exec(s.target || '');
  if (named) return named[1].charAt(0).toUpperCase() + named[1].slice(1).toLowerCase();
  // "Everyone in a circle 9" (Fat Man, GM Notes) hits allies and the user too
  const shaped = /^(Foes|Everyone) in an? (circle|cone|wide line|radius) (\d+)$/i.exec(s.target || '');
  if (shaped) return `${shaped[2].charAt(0).toUpperCase()}${shaped[2].slice(1)} ${shaped[3]}${/^everyone/i.test(shaped[1]) ? ', everyone inside' : ''}`;
  if (/^every foe on the field$/.test(t)) return 'Whole field';
  if (!damaging && !ailmentOnly) return /^self$/.test(t) || /^(Charge|Concentrate)$/i.test(s.name) ? 'Self' : 'Anyone on the field';
  const random = s.random || /random/.test(t);
  const all = s.allFoes || /all foes|foes within/.test(t);
  // Gun skills are Ranged, Burning Barrage included: its hits go to random foes you can see (Core Rules).
  // All-foes gun skills are AoE like every all-foes skill: Thrust's wide line by tier.
  if (s.gun && !all) return random ? 'Ranged, random foes' : 'Ranged';
  // Heavy Weight (Skills tab): single-target STRIKE skills become a cone, Champion's beats Powerhouse's
  if (!all && !random && s.element === 'Strike' && c?.skills) {
    if (c.skills.includes('Heavy Weight Champion')) return 'Cone 4';
    if (c.skills.includes('Heavy Weight Powerhouse')) return 'Cone 2';
  }
  if (!all && !random) return s.kind === 'physical' ? 'Melee' : 'Ranged';
  if (random && s.kind === 'physical' && PHYS.includes(s.element)) return 'Random adjacent foes';
  const shape = aoeShape(s, ailmentOnly);
  return random ? `${shape}, random foes inside` : shape;
}

function aoeShape(s, ailmentOnly) {
  const tier = Math.min(4, Math.max(1, typeof s.tier === 'number' ? s.tier : 1));
  if (ailmentOnly) return 'Circle 2';
  if (/\bBreath$/i.test(s.name)) return SHAPES[1].text(tier);
  if (s.element === 'Almighty') return `Circle ${Math.min(4, tier + 1)}`;
  const row = SHAPES.find(r => r.elements.includes(s.element));
  return row ? row.text(tier) : 'All foes';
}

/** The reach for short info lines (skill lists, skill bars; level-up cards leave it out since 2026-12-04): without ", random foes inside", which the
 *  skill's summary already says ("each on a random foe in a Wide line 8") and which crowds the line. "Anyone on the
 *  field" becomes "Anyone" (user, 2026-12-04: it squeezed the skill name on level-up cards). */
export const shortReach = (s, data, c = null) => (reachOf(s, data, c) || '')
  .replace(/,\s*random foes inside$/i, '')
  .replace(/^Anyone on the field\b/i, 'Anyone')
  .replace(/^Support, ignores the map$/i, 'Ignores the map'); // the line already starts with the kind ("Support ·")
