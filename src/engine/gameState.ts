import {
  type AxialCoord,
  type HexTile,
  generateFrostwoodMap,
  hexDistance,
  hexEquals,
  hexKey,
  hexNeighbors,
  offsetToAxial,
} from './hexMath';
import type {
  DifficultyId,
  HeroTalentDefinition,
  WorldPack,
} from '../worlds/types';
import { getDifficultyConfig } from './difficulty';

export type FogState = 'unexplored' | 'explored' | 'visible';

export type InteractionMode =
  | 'title'
  | 'idle'
  | 'unit_selected'
  | 'spell_targeting'
  | 'sanctuary_drawer'
  | 'level_up_modal'
  | 'enemy_turn'
  | 'match_end';

export interface UnitInstance {
  id: string;
  typeId: string;
  owner: 'player' | 'enemy' | 'neutral';
  q: number;
  r: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  visionRange: number;
  atk: number;
  def: number;
  range: number;
  xp: number;
  level: number;
  hasActed: boolean;
  isDazed?: boolean;
  warmedUntilTurn?: number;
}

export interface MovePreview {
  unitId: string;
  targetKey: string;
  path: AxialCoord[];
  totalCost: number;
  chillPenaltySteps: number;
  remainingMp: number;
}

export type KnockbackOutcome =
  | { kind: 'none' }
  | { kind: 'mist'; toCoord: AxialCoord }
  | { kind: 'push'; toCoord: AxialCoord; pineShakeFruit: boolean }
  | { kind: 'bonk'; blockedByUnitId?: string; bonusDamage: number; splashDamage: number };

export interface CombatPreview {
  attackerId: string;
  defenderId: string;
  targetKey: string;
  attackerDamage: number;
  attackerBase: number;
  warmthBonus: number;
  flankBonus: number;
  terrainCover: number;
  counterDamage: number;
  defenderWillCounter: boolean;
  defenderDazed: boolean;
  sparkChainTargetId?: string;
  sparkChainDamage: number;
  knockback: KnockbackOutcome;
}

export interface WarmthBeacon {
  key: string;
  q: number;
  r: number;
  radius: number;
  expiresOnTurn: number;
}

export interface SpottedEvent {
  id: number;
  q: number;
  r: number;
  text: string;
}

export type PopupTone = 'damage' | 'heal' | 'fruit' | 'glimmer' | 'daze' | 'bonk' | 'xp';

export interface FloatingPopup {
  id: number;
  q: number;
  r: number;
  text: string;
  tone: PopupTone;
}

export interface FallenLumaBackup {
  xp: number;
  level: number;
  visionRange: number;
  maxHp: number;
}

export type MatchOutcome = 'ongoing' | 'victory' | 'defeat';

export interface MatchStats {
  turnsPlayed: number;
  sanctuariesClaimed: number;
  bonksLanded: number;
  unitsDefeated: number;
}

export interface GameState {
  worldId: string;
  seed: number;
  difficulty: DifficultyId;
  turn: number;
  mode: InteractionMode;
  resources: {
    sunFruit: number;
    glimmer: number;
  };
  enemyResources: {
    sunFruit: number;
    glimmer: number;
  };
  tiles: Record<string, HexTile>;
  orderedKeys: string[];
  units: UnitInstance[];
  fog: Record<string, FogState>;
  warmthMap: Record<string, boolean>;
  rivalWarmthMap: Record<string, boolean>;
  sanctuaryTiers: Record<string, 1 | 2 | 3>;
  warmthBeacons: WarmthBeacon[];
  lumaTalents: string[];
  pendingLevelUps: number;
  lumaRespawnTurns: number;
  fallenLumaBackup: FallenLumaBackup | null;
  matchOutcome: MatchOutcome;
  matchStats: MatchStats;
  selectedHexKey: string | null;
  selectedUnitId: string | null;
  activeSpellId: string | null;
  activeSanctuaryKey: string | null;
  previewMove: MovePreview | null;
  previewCombat: CombatPreview | null;
  lastSpotted: SpottedEvent | null;
  floatingPopups: FloatingPopup[];
}

export function isPassableNonLakeTile(tile: HexTile, pack: WorldPack): boolean {
  const terrain = pack.terrains[tile.terrainId];
  if (!terrain) return false;
  return !terrain.impassable && tile.terrainId !== 'frozen_lake';
}

export function canUnitEnterTerrain(
  typeId: string,
  tile: HexTile,
  pack: WorldPack
): boolean {
  const unitDef = pack.unitDefinitions[typeId];
  const terrain = pack.terrains[tile.terrainId];
  if (!unitDef || !terrain) return false;
  if (!terrain.impassable) return true;
  if (!terrain.allowedTags || terrain.allowedTags.length === 0) return false;
  return terrain.allowedTags.some((tag) => unitDef.tags.includes(tag));
}

export function getUnitAtCoord(
  units: UnitInstance[],
  q: number,
  r: number
): UnitInstance | undefined {
  return units.find((u) => u.q === q && u.r === r);
}

export function getSanctuaryWarmthRadius(tier: 1 | 2 | 3 = 1): number {
  return tier >= 2 ? 3 : 2;
}

/**
 * Faction-symmetric warmth map calculation:
 * - Owned Sun-Fruit Sanctuaries emit 2-hex Warmth Radius (3 at Tier 2+)
 * - Player Luma emits 1-hex Warmth Aura (+1 with Antennae Beacon talent)
 * - Active Warmth Beacons warm player hexes until expiry
 * - Spell-warmed units keep their current tile warm for their faction
 */
export function computeWarmthMapForOwner(
  tiles: Record<string, HexTile>,
  orderedKeys: string[],
  units: UnitInstance[],
  sanctuaryTiers: Record<string, 1 | 2 | 3> = {},
  lumaTalents: string[] = [],
  warmthBeacons: WarmthBeacon[] = [],
  turn: number = 1,
  owner: 'player' | 'rival' = 'player'
): Record<string, boolean> {
  const warmthMap: Record<string, boolean> = {};
  const unitOwner: UnitInstance['owner'] = owner === 'player' ? 'player' : 'enemy';

  const ownedSanctuaries = orderedKeys
    .map((k) => tiles[k])
    .filter((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === owner);

  const playerLumas =
    owner === 'player'
      ? units.filter((u) => u.owner === 'player' && u.typeId === 'luma')
      : [];
  const lumaRadius = lumaTalents.includes('antenna_beacon') ? 2 : 1;

  const activeBeacons =
    owner === 'player'
      ? warmthBeacons.filter((b) => b.expiresOnTurn > turn)
      : [];
  const spellWarmedUnits = units.filter(
    (u) => u.owner === unitOwner && (u.warmedUntilTurn ?? 0) > turn
  );

  for (const key of orderedKeys) {
    const coord = tiles[key].coord;
    let warm = false;

    for (const s of ownedSanctuaries) {
      const radius = getSanctuaryWarmthRadius(sanctuaryTiers[s.key] ?? 1);
      if (hexDistance(coord, s.coord) <= radius) {
        warm = true;
        break;
      }
    }

    if (!warm && playerLumas.length > 0) {
      for (const luma of playerLumas) {
        if (hexDistance(coord, { q: luma.q, r: luma.r }) <= lumaRadius) {
          warm = true;
          break;
        }
      }
    }

    if (!warm && activeBeacons.length > 0) {
      for (const beacon of activeBeacons) {
        if (hexDistance(coord, { q: beacon.q, r: beacon.r }) <= beacon.radius) {
          warm = true;
          break;
        }
      }
    }

    if (!warm && spellWarmedUnits.length > 0) {
      for (const wu of spellWarmedUnits) {
        if (wu.q === coord.q && wu.r === coord.r) {
          warm = true;
          break;
        }
      }
    }

    warmthMap[key] = warm;
  }

  return warmthMap;
}

export function recomputeWarmthMap(
  tiles: Record<string, HexTile>,
  orderedKeys: string[],
  units: UnitInstance[],
  sanctuaryTiers: Record<string, 1 | 2 | 3> = {},
  lumaTalents: string[] = [],
  warmthBeacons: WarmthBeacon[] = [],
  turn: number = 1
): Record<string, boolean> {
  return computeWarmthMapForOwner(
    tiles,
    orderedKeys,
    units,
    sanctuaryTiers,
    lumaTalents,
    warmthBeacons,
    turn,
    'player'
  );
}

/**
 * Recalculates Fog of War:
 * Previously 'visible' tiles downgrade to 'explored' (never back to 'unexplored').
 * Player units reveal 'visible' tiles within their visionRange.
 * Active Aurora Flare beacons maintain a 2-hex visible radius until expiry.
 */
export function recomputeFog(
  tiles: Record<string, HexTile>,
  orderedKeys: string[],
  units: UnitInstance[],
  prevFog?: Record<string, FogState>,
  warmthBeacons: WarmthBeacon[] = [],
  turn: number = 1
): Record<string, FogState> {
  const nextFog: Record<string, FogState> = {};

  for (const key of orderedKeys) {
    const prior = prevFog?.[key] ?? 'unexplored';
    nextFog[key] = prior === 'visible' ? 'explored' : prior;
  }

  const playerUnits = units.filter((u) => u.owner === 'player');
  const activeBeacons = warmthBeacons.filter((b) => b.expiresOnTurn > turn);

  for (const key of orderedKeys) {
    const tile = tiles[key];
    for (const unit of playerUnits) {
      if (
        hexDistance(tile.coord, { q: unit.q, r: unit.r }) <= unit.visionRange
      ) {
        nextFog[key] = 'visible';
        break;
      }
    }

    if (nextFog[key] !== 'visible') {
      for (const beacon of activeBeacons) {
        if (hexDistance(tile.coord, { q: beacon.q, r: beacon.r }) <= 2) {
          nextFog[key] = 'visible';
          break;
        }
      }
    }

    if (tile.terrainId === 'sunfruit_sanctuary' && tile.owner === 'player') {
      nextFog[key] = 'visible';
    }
  }

  return nextFog;
}

export function createUnitInstance(
  id: string,
  typeId: string,
  owner: 'player' | 'enemy' | 'neutral',
  coord: AxialCoord,
  pack: WorldPack,
  exhausted: boolean = false
): UnitInstance {
  const def = pack.unitDefinitions[typeId];
  return {
    id,
    typeId: def.id,
    owner,
    q: coord.q,
    r: coord.r,
    hp: def.maxHp,
    maxHp: def.maxHp,
    mp: exhausted ? 0 : def.move,
    maxMp: def.move,
    visionRange: def.vision,
    atk: def.attack,
    def: def.defense,
    range: def.range,
    xp: 0,
    level: 1,
    hasActed: exhausted,
    isDazed: false,
  };
}

/**
 * Single Interaction State Machine transition helper.
 * Entering any mode cleanly clears previous previews/targeting/drawers so modes never collide.
 */
export function enterMode(
  state: GameState,
  mode: InteractionMode,
  patch: Partial<GameState> = {}
): GameState {
  const baseCleared: GameState = {
    ...state,
    mode,
    previewMove: null,
    previewCombat: null,
    activeSpellId: null,
    activeSanctuaryKey: null,
    ...(mode !== 'unit_selected' ? { selectedUnitId: null } : {}),
  };

  return {
    ...baseCleared,
    ...patch,
    mode,
  };
}

/**
 * Records Luma's XP/Level/Talents for 2-turn recovery when defeated while player still holds >= 1 Sanctuary.
 */
export function recordFallenUnits(
  state: GameState,
  defeatedUnits: UnitInstance[],
  pack: WorldPack
): { lumaRespawnTurns: number; fallenLumaBackup: FallenLumaBackup | null } {
  const fallenLuma = defeatedUnits.find(
    (u) => u.owner === 'player' && u.typeId === pack.heroUnitId
  );
  if (!fallenLuma) {
    return {
      lumaRespawnTurns: state.lumaRespawnTurns,
      fallenLumaBackup: state.fallenLumaBackup,
    };
  }

  const playerSanctuaries = state.orderedKeys.filter(
    (k) =>
      state.tiles[k]?.terrainId === 'sunfruit_sanctuary' &&
      state.tiles[k]?.owner === 'player'
  );

  if (playerSanctuaries.length === 0) {
    return {
      lumaRespawnTurns: 0,
      fallenLumaBackup: null,
    };
  }

  return {
    lumaRespawnTurns: 2,
    fallenLumaBackup: {
      xp: fallenLuma.xp,
      level: fallenLuma.level,
      visionRange: fallenLuma.visionRange,
      maxHp: fallenLuma.maxHp,
    },
  };
}

/**
 * Respawns Luma at 50% Max HP when `lumaRespawnTurns === 0` and backup exists,
 * prioritizing the highest-tier owned Sanctuary or its nearest open passable neighbor.
 */
export function tryRespawnLuma(
  state: GameState,
  pack: WorldPack
): {
  units: UnitInstance[];
  lumaRespawnTurns: number;
  fallenLumaBackup: FallenLumaBackup | null;
  respawnedAt: AxialCoord | null;
} {
  const lumaAlreadyAlive = state.units.some(
    (u) => u.owner === 'player' && u.typeId === pack.heroUnitId
  );
  if (lumaAlreadyAlive) {
    return {
      units: state.units,
      lumaRespawnTurns: 0,
      fallenLumaBackup: null,
      respawnedAt: null,
    };
  }

  if (!state.fallenLumaBackup || state.lumaRespawnTurns > 0) {
    return {
      units: state.units,
      lumaRespawnTurns: state.lumaRespawnTurns,
      fallenLumaBackup: state.fallenLumaBackup,
      respawnedAt: null,
    };
  }

  const ownedSanctuaries = state.orderedKeys
    .map((k) => state.tiles[k])
    .filter((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'player')
    .sort(
      (a, b) =>
        (state.sanctuaryTiers[b.key] ?? 1) - (state.sanctuaryTiers[a.key] ?? 1)
    );

  if (ownedSanctuaries.length === 0) {
    return {
      units: state.units,
      lumaRespawnTurns: 0,
      fallenLumaBackup: null,
      respawnedAt: null,
    };
  }

  let spawnCoord: AxialCoord | null = null;
  for (const s of ownedSanctuaries) {
    if (!getUnitAtCoord(state.units, s.coord.q, s.coord.r)) {
      spawnCoord = s.coord;
      break;
    }
    for (const neighbor of hexNeighbors(s.coord)) {
      const nTile = state.tiles[hexKey(neighbor)];
      if (
        nTile &&
        isPassableNonLakeTile(nTile, pack) &&
        !getUnitAtCoord(state.units, neighbor.q, neighbor.r)
      ) {
        spawnCoord = neighbor;
        break;
      }
    }
    if (spawnCoord) break;
  }

  if (!spawnCoord) {
    // Wait until a space near an owned Sanctuary frees up
    return {
      units: state.units,
      lumaRespawnTurns: 0,
      fallenLumaBackup: state.fallenLumaBackup,
      respawnedAt: null,
    };
  }

  const backup = state.fallenLumaBackup;
  const baseLuma = createUnitInstance(
    `p_${pack.heroUnitId}`,
    pack.heroUnitId,
    'player',
    spawnCoord,
    pack,
    false
  );
  const restoredLuma: UnitInstance = {
    ...baseLuma,
    hp: Math.max(1, Math.ceil(backup.maxHp * 0.5)),
    maxHp: backup.maxHp,
    xp: backup.xp,
    level: backup.level,
    visionRange: backup.visionRange,
  };

  return {
    units: [restoredLuma, ...state.units],
    lumaRespawnTurns: 0,
    fallenLumaBackup: null,
    respawnedAt: spawnCoord,
  };
}

/**
 * Evaluates immediate Win/Loss conditions after every defeat & Sanctuary claim.
 */
export function evaluateMatchOutcome(
  state: GameState,
  pack: WorldPack
): GameState {
  if (state.matchOutcome !== 'ongoing') {
    return state.mode === 'match_end' ? state : enterMode(state, 'match_end');
  }

  const sanctuaries = state.orderedKeys
    .map((k) => state.tiles[k])
    .filter((t) => t.terrainId === 'sunfruit_sanctuary');

  const playerSanctuaries = sanctuaries.filter((t) => t.owner === 'player').length;
  const rivalSanctuaries = sanctuaries.filter((t) => t.owner === 'rival').length;
  const totalSanctuaries = sanctuaries.length;

  const playerUnits = state.units.filter((u) => u.owner === 'player');
  const rivalUnits = state.units.filter((u) => u.owner === 'enemy');
  const lumaAlive = playerUnits.some((u) => u.typeId === pack.heroUnitId);

  let outcome: MatchOutcome = 'ongoing';
  if (
    (rivalSanctuaries === 0 && rivalUnits.length === 0) ||
    (totalSanctuaries > 0 && playerSanctuaries === totalSanctuaries)
  ) {
    outcome = 'victory';
  } else if (
    playerSanctuaries === 0 &&
    (!lumaAlive || playerUnits.length === 0)
  ) {
    outcome = 'defeat';
  }

  if (outcome === 'ongoing') return state;

  return enterMode(state, 'match_end', {
    matchOutcome: outcome,
    selectedUnitId: null,
  });
}

/**
 * Cumulative XP required for Luma to reach `currentLevel + 1`:
 * Lv.1 -> 2 at 40 XP, Lv.2 -> 3 at 70 XP, Lv.3 -> 4 at 100 XP, etc.
 */
export function xpThresholdForNextLevel(currentLevel: number): number {
  return 40 + (currentLevel - 1) * 30;
}

export function awardXpToUnit(
  state: GameState,
  unitId: string,
  xpGain: number,
  pack: WorldPack
): GameState {
  if (xpGain <= 0) return state;
  const idx = state.units.findIndex((u) => u.id === unitId);
  if (idx === -1) return state;

  const target = { ...state.units[idx] };
  target.xp += xpGain;

  let addedLevelUps = 0;
  if (target.typeId === pack.heroUnitId && target.owner === 'player') {
    const maxTalents = pack.heroTalents.length;
    while (
      target.level - 1 + state.pendingLevelUps + addedLevelUps < maxTalents &&
      target.xp >= xpThresholdForNextLevel(target.level)
    ) {
      target.level += 1;
      addedLevelUps += 1;
    }
  }

  const nextUnits = state.units.map((u, i) => (i === idx ? target : u));
  return {
    ...state,
    units: nextUnits,
    pendingLevelUps: state.pendingLevelUps + addedLevelUps,
  };
}

export function getAvailableLumaTalents(
  state: GameState,
  pack: WorldPack
): HeroTalentDefinition[] {
  const unowned = pack.heroTalents.filter(
    (t) => !state.lumaTalents.includes(t.id)
  );
  return unowned.slice(0, 3);
}

export function applyLumaTalent(
  state: GameState,
  talentId: string,
  pack: WorldPack
): GameState {
  if (state.lumaTalents.includes(talentId)) {
    return enterMode(state, 'idle', {
      pendingLevelUps: Math.max(0, state.pendingLevelUps - 1),
    });
  }

  const nextTalents = [...state.lumaTalents, talentId];
  const nextUnits = state.units.map((u) => {
    if (u.owner === 'player' && u.typeId === pack.heroUnitId) {
      return {
        ...u,
        visionRange:
          talentId === 'antenna_beacon' ? u.visionRange + 1 : u.visionRange,
      };
    }
    return u;
  });

  const warmthMap = computeWarmthMapForOwner(
    state.tiles,
    state.orderedKeys,
    nextUnits,
    state.sanctuaryTiers,
    nextTalents,
    state.warmthBeacons,
    state.turn,
    'player'
  );
  const rivalWarmthMap = computeWarmthMapForOwner(
    state.tiles,
    state.orderedKeys,
    nextUnits,
    state.sanctuaryTiers,
    nextTalents,
    state.warmthBeacons,
    state.turn,
    'rival'
  );
  const fog = recomputeFog(
    state.tiles,
    state.orderedKeys,
    nextUnits,
    state.fog,
    state.warmthBeacons,
    state.turn
  );
  const tiles = { ...state.tiles };
  for (const k of state.orderedKeys) {
    if (fog[k] !== 'unexplored' && !tiles[k].explored) {
      tiles[k] = { ...tiles[k], explored: true };
    }
  }

  const remainingUps = Math.max(0, state.pendingLevelUps - 1);
  return enterMode(state, remainingUps > 0 ? 'level_up_modal' : 'idle', {
    tiles,
    units: nextUnits,
    lumaTalents: nextTalents,
    warmthMap,
    rivalWarmthMap,
    fog,
    pendingLevelUps: remainingUps,
  });
}

/**
 * Creates the Phase 4 initial game state:
 * - Player starting Sun-Fruit Sanctuary (Tier 1 Sprout) away from map edge + >= 3 passable neighbors
 * - Player starting squad: Luma, Puff-Scout, Bark-Guard
 * - Rival Capital Sun-Fruit Sanctuary (Tier 1) at axial distance >= 8 + >= 3 passable neighbors
 * - Rival starting squad: Bark-Guard, Frost-Slinger (+ extra start units by difficulty)
 * - 2 mid-map Neutral Sanctuaries each guarded by 1 stationary neutral defender inside unexplored fog
 */
export function createInitialGameState(
  pack: WorldPack,
  seed: number = 2026,
  difficulty: DifficultyId = 'normal'
): GameState {
  const diffConfig = getDifficultyConfig(difficulty);
  const { width, height } = pack.mapConfig;
  const generated = generateFrostwoodMap(width, height, pack, seed);
  const tiles: Record<string, HexTile> = {};
  for (const key of generated.orderedKeys) {
    tiles[key] = { ...generated.tiles[key] };
  }

  const interiorSanctuary = offsetToAxial(2, height - 3);
  let playerHome = generated.playerHome;

  const homeNeighbors = hexNeighbors(playerHome).filter((n) =>
    Boolean(tiles[hexKey(n)])
  );
  if (homeNeighbors.length < 6) {
    const oldHomeKey = hexKey(playerHome);
    tiles[oldHomeKey] = {
      ...tiles[oldHomeKey],
      terrainId: 'snow',
      owner: 'neutral',
    };
    const newHomeKey = hexKey(interiorSanctuary);
    tiles[newHomeKey] = {
      ...tiles[newHomeKey],
      terrainId: 'sunfruit_sanctuary',
      owner: 'player',
    };
    playerHome = interiorSanctuary;
  }

  const adjacentNeighbors = hexNeighbors(playerHome).filter((n) =>
    Boolean(tiles[hexKey(n)])
  );
  const passableNeighbors = adjacentNeighbors.filter((n) =>
    isPassableNonLakeTile(tiles[hexKey(n)], pack)
  );

  if (passableNeighbors.length < 3) {
    for (const n of adjacentNeighbors) {
      const k = hexKey(n);
      if (!isPassableNonLakeTile(tiles[k], pack)) {
        tiles[k] = { ...tiles[k], terrainId: 'snow' };
        passableNeighbors.push(n);
        if (passableNeighbors.length >= 3) break;
      }
    }
  }

  // Ensure Rival Capital Sanctuary is >= 8 hexes away with >= 3 passable neighbors
  let rivalHome = generated.rivalHome;
  if (hexDistance(playerHome, rivalHome) < 8) {
    const fallbackRival = offsetToAxial(width - 2, 1);
    const oldKey = hexKey(rivalHome);
    tiles[oldKey] = { ...tiles[oldKey], terrainId: 'snow', owner: 'neutral' };
    const newKey = hexKey(fallbackRival);
    tiles[newKey] = {
      ...tiles[newKey],
      terrainId: 'sunfruit_sanctuary',
      owner: 'rival',
    };
    rivalHome = fallbackRival;
  } else {
    const rk = hexKey(rivalHome);
    tiles[rk] = {
      ...tiles[rk],
      terrainId: 'sunfruit_sanctuary',
      owner: 'rival',
    };
  }

  const rivalAdj = hexNeighbors(rivalHome).filter((n) => Boolean(tiles[hexKey(n)]));
  const rivalPassable = rivalAdj.filter((n) =>
    isPassableNonLakeTile(tiles[hexKey(n)], pack)
  );
  if (rivalPassable.length < 3) {
    for (const n of rivalAdj) {
      const k = hexKey(n);
      if (!isPassableNonLakeTile(tiles[k], pack)) {
        tiles[k] = { ...tiles[k], terrainId: 'snow' };
        rivalPassable.push(n);
        if (rivalPassable.length >= 3) break;
      }
    }
  }

  const units: UnitInstance[] = [];
  const spawnSquadTypes = ['luma', 'puff_scout', 'bark_guard'] as const;
  for (let i = 0; i < spawnSquadTypes.length; i++) {
    const coord = passableNeighbors[i];
    units.push(
      createUnitInstance(
        `p_${spawnSquadTypes[i]}`,
        spawnSquadTypes[i],
        'player',
        coord,
        pack
      )
    );
  }

  const initialFog = recomputeFog(tiles, generated.orderedKeys, units);

  // Spawn Rival squad around Rival Capital
  const rivalUnitTypes = [
    'bark_guard',
    'frost_slinger',
    ...diffConfig.enemyExtraStartUnits,
  ];
  const validRivalSpawns = rivalPassable.filter((n) => {
    const nKey = hexKey(n);
    return (
      initialFog[nKey] === 'unexplored' &&
      hexDistance(n, playerHome) >= 6 &&
      !getUnitAtCoord(units, n.q, n.r)
    );
  });
  for (let i = 0; i < rivalUnitTypes.length && i < validRivalSpawns.length; i++) {
    const coord = validRivalSpawns[i];
    units.push(
      createUnitInstance(
        `e_start_${i + 1}`,
        rivalUnitTypes[i],
        'enemy',
        coord,
        pack
      )
    );
  }

  // Locate 2 mid-map Neutral Sanctuaries and guard each with 1 stationary neutral defender
  const neutralSanctuaries = generated.orderedKeys
    .map((k) => tiles[k])
    .filter(
      (t) =>
        t.terrainId === 'sunfruit_sanctuary' &&
        t.owner === 'neutral' &&
        hexDistance(t.coord, playerHome) >= 6
    )
    .sort(
      (a, b) =>
        hexDistance(a.coord, playerHome) - hexDistance(b.coord, playerHome)
    )
    .slice(0, 2);

  let neutralIndex = 1;
  for (const sanctuary of neutralSanctuaries) {
    const candidate = hexNeighbors(sanctuary.coord).find((n) => {
      const nKey = hexKey(n);
      const t = tiles[nKey];
      return (
        Boolean(t) &&
        initialFog[nKey] === 'unexplored' &&
        hexDistance(n, playerHome) >= 6 &&
        !getUnitAtCoord(units, n.q, n.r)
      );
    });

    if (candidate) {
      const nKey = hexKey(candidate);
      if (!isPassableNonLakeTile(tiles[nKey], pack)) {
        tiles[nKey] = { ...tiles[nKey], terrainId: 'snow' };
      }
      units.push(
        createUnitInstance(
          `n_guard_${neutralIndex++}`,
          'bark_guard',
          'neutral',
          candidate,
          pack
        )
      );
    }
  }

  const sanctuaryTiers: Record<string, 1 | 2 | 3> = {
    [hexKey(playerHome)]: 1,
    [hexKey(rivalHome)]: 1,
  };

  const fog = recomputeFog(tiles, generated.orderedKeys, units);
  const warmthMap = computeWarmthMapForOwner(
    tiles,
    generated.orderedKeys,
    units,
    sanctuaryTiers,
    [],
    [],
    1,
    'player'
  );
  const rivalWarmthMap = computeWarmthMapForOwner(
    tiles,
    generated.orderedKeys,
    units,
    sanctuaryTiers,
    [],
    [],
    1,
    'rival'
  );

  for (const key of generated.orderedKeys) {
    tiles[key].explored = fog[key] !== 'unexplored';
  }

  const luma = units[0];

  return {
    worldId: pack.id,
    seed,
    difficulty,
    turn: 1,
    mode: 'unit_selected',
    resources: {
      sunFruit: pack.mapConfig.startingPrimary,
      glimmer: pack.mapConfig.startingSecondary,
    },
    enemyResources: {
      sunFruit: 4,
      glimmer: 2,
    },
    tiles,
    orderedKeys: generated.orderedKeys,
    units,
    fog,
    warmthMap,
    rivalWarmthMap,
    sanctuaryTiers,
    warmthBeacons: [],
    lumaTalents: [],
    pendingLevelUps: 0,
    lumaRespawnTurns: 0,
    fallenLumaBackup: null,
    matchOutcome: 'ongoing',
    matchStats: {
      turnsPlayed: 1,
      sanctuariesClaimed: 0,
      bonksLanded: 0,
      unitsDefeated: 0,
    },
    selectedHexKey: hexKey({ q: luma.q, r: luma.r }),
    selectedUnitId: luma.id,
    activeSpellId: null,
    activeSanctuaryKey: null,
    previewMove: null,
    previewCombat: null,
    lastSpotted: null,
    floatingPopups: [],
  };
}
