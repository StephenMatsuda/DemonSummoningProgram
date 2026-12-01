// Fixed vocabulary of the game. Everything else comes from the rules files.

export const STATS = ['St', 'Vi', 'Ma', 'Ag', 'Lu'];

export const PHYS = ['Slash', 'Thrust', 'Bludgeon'];
// The 9 boxes on the player's element bar, in order.
export const BAR_ELEMENTS = ['Slash', 'Thrust', 'Bludgeon', 'Fire', 'Ice', 'Elec', 'Force', 'Light', 'Dark'];
// Hidden elements: shown only once the GM gives an account something that mentions them.
export const HIDDEN_ELEMENTS = ['Psy', 'Nuclear'];
export const ELEMENTS = [...BAR_ELEMENTS, 'Almighty', ...HIDDEN_ELEMENTS];

export const AILMENTS = ['Poison', 'Sleep', 'Confusion', 'Charm', 'Seal', 'Mirage', 'Trapped', 'Mud', 'Shroud', 'Burning', 'Shock', 'Frozen'];
export const HIDDEN_AILMENTS = ['Madness', 'Cancer'];
// The hidden element whose unlock shows each hidden ailment.
export const HIDDEN_AILMENT_ELEMENT = { Madness: 'Psy', Cancer: 'Nuclear' };
// Ailments listed on demon cards (the rest have no card affinity).
export const CARD_AILMENTS = ['Charm', 'Seal', 'Confusion', 'Poison', 'Sleep', 'Mirage'];
// Burning, Shock and Frozen follow the card's Fire, Elec and Ice affinity.
export const ELEMENTAL_AILMENTS = { Burning: 'Fire', Shock: 'Elec', Frozen: 'Ice' };
export const AILMENT_GROUPS = {
  Elemental: ['Burning', 'Shock', 'Frozen'],
  Mental: ['Mirage', 'Confusion', 'Charm'],
  Detrimental: ['Poison', 'Seal', 'Sleep'],
};
// Passive names use short forms for some ailments.
export const AILMENT_ALIASES = { Burn: 'Burning', Freeze: 'Frozen', Poisoned: 'Poison', Charmed: 'Charm', Confused: 'Confusion', Sleeping: 'Sleep', Shocked: 'Shock' };

export const BUFF_KINDS = ['Attack', 'Defense', 'Accuracy'];
// Skill names that move each buff stage (buffs and debuffs alike count for the level-up pools).
export const BUFF_WORDS = {
  Attack: ['Tarukaja', 'Tarunda', 'Matarukaja', 'Matarunda', 'Attack'],
  Defense: ['Rakukaja', 'Rakunda', 'Marakukaja', 'Marakunda', 'Defense'],
  Accuracy: ['Sukukaja', 'Sukunda', 'Masukukaja', 'Masukunda', 'Accuracy', 'Evasion'],
};

export const ONGOING = ['Charge', 'Concentrate', 'Taunt', 'Tetrakarn', 'Makarakarn'];

export const AFFINITY_WORDS = ['Weak', 'Resist', 'Null', 'Repel', 'Drain'];

export const ORIGINS = ['Human', 'Nahobino', 'Fiend', 'Demon', 'Animal'];

// Element names as they appear inside spell-tier tables' column headers.
export const ELEMENT_ALIASES = { Storm: 'Elec', Wind: 'Force', White: 'Light', Black: 'Dark', Gun: 'Thrust', Psychic: 'Psy', Electric: 'Elec' };
