import type { DifficultyConfig, DifficultyId } from '../worlds/types';

export const DIFFICULTY_ORDER: DifficultyId[] = ['easy', 'normal', 'hard'];

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  easy: {
    id: 'easy',
    name: 'Cozy Drift',
    tagline: 'Relaxed pace · Forgiving rival',
    enemyPassiveFruitMod: -1,
    enemyExtraStartUnits: [],
    awarenessRadius: 4,
    knowsNeutralSanctuaries: false,
    usesFlanksAndBonks: false,
    usesSpells: false,
    upgradeFruitThreshold: 14,
    pickRandomTopN: 3,
  },
  normal: {
    id: 'normal',
    name: 'Frostwood Duel',
    tagline: 'Fair rules · Smart tactics',
    enemyPassiveFruitMod: 0,
    enemyExtraStartUnits: [],
    awarenessRadius: 6,
    knowsNeutralSanctuaries: true,
    usesFlanksAndBonks: false,
    usesSpells: false,
    upgradeFruitThreshold: 10,
    pickRandomTopN: 1,
  },
  hard: {
    id: 'hard',
    name: 'Elder Frost',
    tagline: 'Ruthless combos · Uses spells & flanks',
    enemyPassiveFruitMod: 2,
    enemyExtraStartUnits: ['puff_scout'],
    awarenessRadius: 99,
    knowsNeutralSanctuaries: true,
    usesFlanksAndBonks: true,
    usesSpells: true,
    upgradeFruitThreshold: 8,
    pickRandomTopN: 1,
  },
};

export function getDifficultyConfig(id: DifficultyId = 'normal'): DifficultyConfig {
  return DIFFICULTIES[id] ?? DIFFICULTIES.normal;
}
