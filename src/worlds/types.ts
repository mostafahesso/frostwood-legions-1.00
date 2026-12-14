export type TerrainId =
  | 'snow'
  | 'frosted_pine'
  | 'frozen_lake'
  | 'ancient_ruins'
  | 'sunfruit_sanctuary'
  | string;

export type UnitTag = 'hero' | 'scout' | 'guard' | 'ranged' | 'siege' | string;

export interface WorldPalette {
  /** Deep canvas backdrop outside the hex island */
  voidBg: string;
  /** Primary snow / ground gradient dark end */
  terrainDark: string;
  /** Primary snow / ground gradient light end */
  terrainLight: string;
  /** Crisp hex border stroke */
  hexStroke: string;
  /** Primary luminous accent (e.g. Sun-Fruit amber) */
  sanctuaryGlow: string;
  /** Frost / secondary resource accent (e.g. Glimmer) */
  glimmerAccent: string;
  /** Player faction ring and highlight */
  playerTeam: string;
  /** Rival faction ring and highlight */
  rivalTeam: string;
  /** HUD panel fill (rgba without backdrop-filter) */
  hudSurface: string;
  /** HUD panel border */
  hudBorder: string;
  /** Primary readable text */
  textPrimary: string;
  /** Muted label text */
  textMuted: string;
}

export interface TerrainDefinition {
  id: TerrainId;
  name: string;
  /** Movement points required to enter (used when passable) */
  moveCost: number;
  /** Fractional defense bonus, e.g. 0.30 = +30% defense */
  defenseBonus: number;
  /** Flat integer combat cover reduction */
  coverDefense?: number;
  /** Whether standard units are blocked from entering */
  impassable: boolean;
  /** Unit tags permitted to enter even if impassable is true (e.g. ['scout']) */
  allowedTags?: UnitTag[];
  /** Primary fill color */
  baseColor: string;
  /** Secondary highlight/detail color */
  accentColor: string;
  /** Optional turn/explore resource yields */
  yields?: {
    primaryPerTurn?: number;
    secondaryOnExplore?: number;
  };
  description: string;
}

export interface UnitDefinition {
  id: string;
  name: string;
  role: string;
  isHero?: boolean;
  cost: {
    primary: number;
    secondary: number;
  };
  maxHp: number;
  attack: number;
  defense: number;
  move: number;
  range: number;
  vision: number;
  tags: UnitTag[];
  /** Whether melee attacks trigger 1-hex Snow-Plop knockback */
  knockback?: boolean;
  /** Optional external sprite URL; when undefined, Dual-Mode Renderer draws procedural vector icon */
  spriteUrl?: string;
  /** Procedural icon archetype key */
  iconId: 'luma' | 'puff_scout' | 'bark_guard' | 'frost_slinger' | 'brumble_ram' | string;
  ability: string;
}

export interface SpellDefinition {
  id: string;
  name: string;
  costGlimmer: number;
  targetRule: 'visible_unit' | 'any_hex';
  description: string;
  iconId: string;
}

export interface SanctuaryTierConfig {
  tier: 1 | 2 | 3;
  name: string;
  upgradeCostPrimary: number;
  upgradeCostSecondary: number;
  warmthRadius: number;
  primaryPerTurn: number;
  secondaryPerTurn: number;
  healPerTurnInWarmth: number;
  adjacentUnitPrimaryBonus: number;
  unlocksUnitIds: string[];
  description: string;
}

export interface HeroTalentDefinition {
  id: string;
  name: string;
  summary: string;
  badge: string;
}

export interface WorldResourceNames {
  primary: string;
  secondary: string;
}

export type AssetKind = 'cutout' | 'backdrop';

export interface WorldAssetManifestEntry {
  id: string;
  url: string;
  kind: AssetKind;
  chromaKey?: boolean;
}

export interface WorldPack {
  id: string;
  name: string;
  subtitle: string;
  worldMechanicId: string;
  palette: WorldPalette;
  resourceNames: WorldResourceNames;
  terrains: Record<TerrainId, TerrainDefinition>;
  unitDefinitions: Record<string, UnitDefinition>;
  recruitableUnitIds: string[];
  heroUnitId: string;
  spells: Record<string, SpellDefinition>;
  spellOrder: string[];
  sanctuaryTiers: Record<1 | 2 | 3, SanctuaryTierConfig>;
  heroTalents: HeroTalentDefinition[];
  assets?: Record<string, WorldAssetManifestEntry>;
  introVideoUrl?: string;
  mapConfig: {
    width: number;
    height: number;
    startingPrimary: number;
    startingSecondary: number;
  };
}

export type DifficultyId = 'easy' | 'normal' | 'hard';

export interface DifficultyConfig {
  id: DifficultyId;
  name: string;
  tagline: string;
  enemyPassiveFruitMod: number;
  enemyExtraStartUnits: string[];
  awarenessRadius: number;
  knowsNeutralSanctuaries: boolean;
  usesFlanksAndBonks: boolean;
  usesSpells: boolean;
  upgradeFruitThreshold: number;
  pickRandomTopN: number;
}

export interface WorldRegistryEntry {
  id: string;
  name: string;
  subtitle: string;
  unlocked: boolean;
  comingSoonText?: string;
  pack?: WorldPack;
}
