import { type AxialCoord, hexDistance, hexKey, hexNeighbors } from './hexMath';
import {
  type FloatingPopup,
  type GameState,
  type UnitInstance,
  awardXpToUnit,
  canUnitEnterTerrain,
  computeWarmthMapForOwner,
  createUnitInstance,
  enterMode,
  evaluateMatchOutcome,
  getSanctuaryWarmthRadius,
  getUnitAtCoord,
  recomputeFog,
  tryRespawnLuma,
} from './gameState';
import { getDifficultyConfig } from './difficulty';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';
import type { WorldPack } from '../worlds/types';

export function canClaimSanctuary(
  state: GameState,
  unit: UnitInstance
): boolean {
  if ((unit.owner !== 'player' && unit.owner !== 'enemy') || unit.hasActed) {
    return false;
  }
  const tile = state.tiles[hexKey({ q: unit.q, r: unit.r })];
  if (!tile || tile.terrainId !== 'sunfruit_sanctuary') return false;
  const targetOwner = unit.owner === 'player' ? 'player' : 'rival';
  return tile.owner !== targetOwner;
}

export function claimSanctuary(
  state: GameState,
  unitId: string,
  pack: WorldPack
): { state: GameState; ok: boolean; popups: FloatingPopup[] } {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || !canClaimSanctuary(state, unit)) {
    return { state, ok: false, popups: [] };
  }

  const newFactionOwner: 'player' | 'rival' =
    unit.owner === 'player' ? 'player' : 'rival';
  const tileKey = hexKey({ q: unit.q, r: unit.r });
  const tiles = {
    ...state.tiles,
    [tileKey]: {
      ...state.tiles[tileKey],
      owner: newFactionOwner,
      explored: state.tiles[tileKey].explored || newFactionOwner === 'player',
    },
  };

  const sanctuaryTiers: Record<string, 1 | 2 | 3> = {
    ...state.sanctuaryTiers,
    [tileKey]: state.sanctuaryTiers[tileKey] ?? 1,
  };

  const units = state.units.map((u) =>
    u.id === unit.id ? { ...u, hasActed: true, mp: 0 } : u
  );

  const popups: FloatingPopup[] =
    newFactionOwner === 'player'
      ? [
          {
            id: Date.now() + 1,
            q: unit.q,
            r: unit.r,
            text: 'Grove Claimed! +25 XP',
            tone: 'xp',
          },
        ]
      : state.fog[tileKey] === 'visible'
      ? [
          {
            id: Date.now() + 1,
            q: unit.q,
            r: unit.r,
            text: 'Rival Claimed Grove!',
            tone: 'damage',
          },
        ]
      : [];

  const warmthMap = computeWarmthMapForOwner(
    tiles,
    state.orderedKeys,
    units,
    sanctuaryTiers,
    state.lumaTalents,
    state.warmthBeacons,
    state.turn,
    'player'
  );
  const rivalWarmthMap = computeWarmthMapForOwner(
    tiles,
    state.orderedKeys,
    units,
    sanctuaryTiers,
    state.lumaTalents,
    state.warmthBeacons,
    state.turn,
    'rival'
  );
  const fog = recomputeFog(
    tiles,
    state.orderedKeys,
    units,
    state.fog,
    state.warmthBeacons,
    state.turn
  );

  const nextMode =
    state.mode === 'enemy_turn'
      ? 'enemy_turn'
      : newFactionOwner === 'player'
      ? 'unit_selected'
      : state.mode;

  let nextState = enterMode(state, nextMode, {
    tiles,
    units,
    sanctuaryTiers,
    warmthMap,
    rivalWarmthMap,
    fog,
    matchStats:
      newFactionOwner === 'player'
        ? {
            ...state.matchStats,
            sanctuariesClaimed: state.matchStats.sanctuariesClaimed + 1,
          }
        : state.matchStats,
    selectedUnitId: nextMode === 'unit_selected' ? unit.id : null,
    selectedHexKey:
      nextMode === 'unit_selected' ? tileKey : state.selectedHexKey,
    floatingPopups: popups,
  });

  if (newFactionOwner === 'player') {
    nextState = awardXpToUnit(nextState, unit.id, 25, pack);
  }

  nextState = evaluateMatchOutcome(nextState, pack);

  return { state: nextState, ok: true, popups };
}

export function upgradeSanctuary(
  state: GameState,
  sanctuaryKey: string,
  pack: WorldPack,
  actorOwner: 'player' | 'enemy' = 'player'
): { state: GameState; ok: boolean; reason?: string } {
  const tileOwner = actorOwner === 'player' ? 'player' : 'rival';
  const tile = state.tiles[sanctuaryKey];
  if (!tile || tile.terrainId !== 'sunfruit_sanctuary' || tile.owner !== tileOwner) {
    return { state, ok: false, reason: 'Not an owned Sanctuary' };
  }

  const currentTier = state.sanctuaryTiers[sanctuaryKey] ?? 1;
  if (currentTier >= 3) {
    return { state, ok: false, reason: 'Max Tier reached' };
  }

  const nextTier = (currentTier + 1) as 2 | 3;
  const cfg = pack.sanctuaryTiers[nextTier];

  const pool = actorOwner === 'player' ? state.resources : state.enemyResources;
  if (
    pool.sunFruit < cfg.upgradeCostPrimary ||
    pool.glimmer < cfg.upgradeCostSecondary
  ) {
    return { state, ok: false, reason: 'Not enough resources' };
  }

  const sanctuaryTiers: Record<string, 1 | 2 | 3> = {
    ...state.sanctuaryTiers,
    [sanctuaryKey]: nextTier,
  };

  const warmthMap = computeWarmthMapForOwner(
    state.tiles,
    state.orderedKeys,
    state.units,
    sanctuaryTiers,
    state.lumaTalents,
    state.warmthBeacons,
    state.turn,
    'player'
  );
  const rivalWarmthMap = computeWarmthMapForOwner(
    state.tiles,
    state.orderedKeys,
    state.units,
    sanctuaryTiers,
    state.lumaTalents,
    state.warmthBeacons,
    state.turn,
    'rival'
  );

  const nextResources =
    actorOwner === 'player'
      ? {
          sunFruit: state.resources.sunFruit - cfg.upgradeCostPrimary,
          glimmer: state.resources.glimmer - cfg.upgradeCostSecondary,
        }
      : state.resources;
  const nextEnemyResources =
    actorOwner === 'enemy'
      ? {
          sunFruit: state.enemyResources.sunFruit - cfg.upgradeCostPrimary,
          glimmer: state.enemyResources.glimmer - cfg.upgradeCostSecondary,
        }
      : state.enemyResources;

  return {
    state: {
      ...state,
      resources: nextResources,
      enemyResources: nextEnemyResources,
      sanctuaryTiers,
      warmthMap,
      rivalWarmthMap,
      floatingPopups:
        actorOwner === 'player' || state.fog[sanctuaryKey] === 'visible'
          ? [
              {
                id: Date.now() + 1,
                q: tile.coord.q,
                r: tile.coord.r,
                text: `${cfg.name}!`,
                tone: 'fruit',
              },
            ]
          : state.floatingPopups,
    },
    ok: true,
  };
}

export function getUnlockedUnitIdsForTier(
  tier: 1 | 2 | 3,
  pack: WorldPack
): string[] {
  const unlocked: string[] = [];
  for (const t of [1, 2, 3] as const) {
    if (t <= tier) {
      unlocked.push(...pack.sanctuaryTiers[t].unlocksUnitIds);
    }
  }
  return unlocked;
}

export function findRecruitSpawnCoord(
  state: GameState,
  sanctuaryKey: string,
  unitTypeId: string,
  pack: WorldPack
): AxialCoord | null {
  const tile = state.tiles[sanctuaryKey];
  if (!tile) return null;

  if (!getUnitAtCoord(state.units, tile.coord.q, tile.coord.r)) {
    return tile.coord;
  }

  for (const neighbor of hexNeighbors(tile.coord)) {
    const nKey = hexKey(neighbor);
    const nTile = state.tiles[nKey];
    if (!nTile) continue;
    if (!canUnitEnterTerrain(unitTypeId, nTile, pack)) continue;
    if (!getUnitAtCoord(state.units, neighbor.q, neighbor.r)) {
      return neighbor;
    }
  }

  return null;
}

export function recruitUnitAtSanctuary(
  state: GameState,
  sanctuaryKey: string,
  unitTypeId: string,
  pack: WorldPack,
  actorOwner: 'player' | 'enemy' = 'player'
): { state: GameState; ok: boolean; reason?: string } {
  const tileOwner = actorOwner === 'player' ? 'player' : 'rival';
  const tile = state.tiles[sanctuaryKey];
  if (!tile || tile.terrainId !== 'sunfruit_sanctuary' || tile.owner !== tileOwner) {
    return { state, ok: false, reason: 'Not an owned Sanctuary' };
  }

  const tier = state.sanctuaryTiers[sanctuaryKey] ?? 1;
  const unlocked = getUnlockedUnitIdsForTier(tier, pack);
  if (!unlocked.includes(unitTypeId)) {
    return { state, ok: false, reason: 'Unit locked behind Sanctuary upgrade' };
  }

  const unitDef = pack.unitDefinitions[unitTypeId];
  if (!unitDef) {
    return { state, ok: false, reason: 'Unknown unit' };
  }

  const pool = actorOwner === 'player' ? state.resources : state.enemyResources;
  if (
    pool.sunFruit < unitDef.cost.primary ||
    pool.glimmer < unitDef.cost.secondary
  ) {
    return { state, ok: false, reason: 'Not enough resources' };
  }

  const spawnCoord = findRecruitSpawnCoord(state, sanctuaryKey, unitTypeId, pack);
  if (!spawnCoord) {
    return { state, ok: false, reason: 'Clear a space nearby' };
  }

  const prefix = actorOwner === 'player' ? 'p' : 'e';
  const newId = `${prefix}_${unitTypeId}_${state.turn}_${state.units.length + 1}_${Math.abs(spawnCoord.q)}_${Math.abs(spawnCoord.r)}`;
  const spawned = createUnitInstance(
    newId,
    unitTypeId,
    actorOwner,
    spawnCoord,
    pack,
    true // exhausted: mp: 0, hasActed: true
  );

  const units = [...state.units, spawned];
  const warmthMap = computeWarmthMapForOwner(
    state.tiles,
    state.orderedKeys,
    units,
    state.sanctuaryTiers,
    state.lumaTalents,
    state.warmthBeacons,
    state.turn,
    'player'
  );
  const rivalWarmthMap = computeWarmthMapForOwner(
    state.tiles,
    state.orderedKeys,
    units,
    state.sanctuaryTiers,
    state.lumaTalents,
    state.warmthBeacons,
    state.turn,
    'rival'
  );
  const fog = recomputeFog(
    state.tiles,
    state.orderedKeys,
    units,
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

  const nextResources =
    actorOwner === 'player'
      ? {
          sunFruit: state.resources.sunFruit - unitDef.cost.primary,
          glimmer: state.resources.glimmer - unitDef.cost.secondary,
        }
      : state.resources;
  const nextEnemyResources =
    actorOwner === 'enemy'
      ? {
          sunFruit: state.enemyResources.sunFruit - unitDef.cost.primary,
          glimmer: state.enemyResources.glimmer - unitDef.cost.secondary,
        }
      : state.enemyResources;

  return {
    state: {
      ...state,
      tiles,
      units,
      fog,
      warmthMap,
      rivalWarmthMap,
      resources: nextResources,
      enemyResources: nextEnemyResources,
      floatingPopups:
        actorOwner === 'player' || fog[hexKey(spawnCoord)] === 'visible'
          ? [
              {
                id: Date.now() + 2,
                q: spawnCoord.q,
                r: spawnCoord.r,
                text: `+${unitDef.name}`,
                tone: 'xp',
              },
            ]
          : state.floatingPopups,
    },
    ok: true,
  };
}

/**
 * Resolves end-of-round economy, Rival income + Hearth healing (when `includeRivalIncome` is true),
 * player income + Golden Canopy + Golden Forager + Hearth healing,
 * Luma recovery countdown & respawn, Beacon/Daze cleanup, and Turn advancement.
 */
export function endTurn(
  state: GameState,
  pack: WorldPack = FROSTWOOD_PACK,
  includeRivalIncome: boolean = true
): GameState {
  const diffConfig = getDifficultyConfig(state.difficulty);
  const nextTurn = state.turn + 1;
  let fruitGain = 0;
  let glimmerGain = 1; // base passive Glimmer per turn
  let enemyFruitGain = 0;
  let enemyGlimmerGain = 0;
  const popups: FloatingPopup[] = [];

  const ownedSanctuaries = state.orderedKeys
    .map((k) => state.tiles[k])
    .filter((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'player');

  for (const s of ownedSanctuaries) {
    const tier = state.sanctuaryTiers[s.key] ?? 1;
    const cfg = pack.sanctuaryTiers[tier];
    fruitGain += cfg.primaryPerTurn;
    glimmerGain += cfg.secondaryPerTurn;

    if (cfg.adjacentUnitPrimaryBonus > 0) {
      const adjacentAllies = state.units.filter(
        (u) =>
          u.owner === 'player' &&
          hexDistance({ q: u.q, r: u.r }, s.coord) === 1
      ).length;
      fruitGain += adjacentAllies * cfg.adjacentUnitPrimaryBonus;
    }
  }

  const rivalSanctuaries = state.orderedKeys
    .map((k) => state.tiles[k])
    .filter((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'rival');

  if (includeRivalIncome && rivalSanctuaries.length > 0) {
    enemyGlimmerGain = 1;
    for (const s of rivalSanctuaries) {
      const tier = state.sanctuaryTiers[s.key] ?? 1;
      const cfg = pack.sanctuaryTiers[tier];
      enemyFruitGain += cfg.primaryPerTurn;
      enemyGlimmerGain += cfg.secondaryPerTurn;
      if (cfg.adjacentUnitPrimaryBonus > 0) {
        const adjacentRivals = state.units.filter(
          (u) =>
            u.owner === 'enemy' &&
            hexDistance({ q: u.q, r: u.r }, s.coord) === 1
        ).length;
        enemyFruitGain += adjacentRivals * cfg.adjacentUnitPrimaryBonus;
      }
    }
    enemyFruitGain = Math.max(1, enemyFruitGain + diffConfig.enemyPassiveFruitMod);
  }

  // Luma Golden Forager talent
  const luma = state.units.find(
    (u) => u.owner === 'player' && u.typeId === pack.heroUnitId
  );
  if (luma && state.lumaTalents.includes('golden_forager')) {
    const lumaCoord = { q: luma.q, r: luma.r };
    const nearPineOrSanctuary =
      ['frosted_pine', 'sunfruit_sanctuary'].includes(
        state.tiles[hexKey(lumaCoord)]?.terrainId ?? ''
      ) ||
      hexNeighbors(lumaCoord).some((n) => {
        const nt = state.tiles[hexKey(n)];
        return (
          nt &&
          (nt.terrainId === 'frosted_pine' ||
            nt.terrainId === 'sunfruit_sanctuary')
        );
      });

    if (nearPineOrSanctuary) {
      fruitGain += 2;
      glimmerGain += 1;
      popups.push({
        id: Date.now() + 10,
        q: luma.q,
        r: luma.r,
        text: '+2 🍊 +1 ✦',
        tone: 'fruit',
      });
    }
  }

  // Tier 2/3 Hearth Warmth Heal (+2 HP) & unit turn reset
  let nextUnits: UnitInstance[] = state.units.map((u): UnitInstance => {
    if (u.owner === 'player') {
      const inHearthWarmth = ownedSanctuaries.some((s) => {
        const tier = state.sanctuaryTiers[s.key] ?? 1;
        const cfg = pack.sanctuaryTiers[tier];
        if (cfg.healPerTurnInWarmth <= 0) return false;
        const radius = getSanctuaryWarmthRadius(tier);
        return hexDistance({ q: u.q, r: u.r }, s.coord) <= radius;
      });
      const nextHp = inHearthWarmth ? Math.min(u.maxHp, u.hp + 2) : u.hp;
      if (nextHp > u.hp) {
        popups.push({
          id: Date.now() + 20 + nextHp,
          q: u.q,
          r: u.r,
          text: `+${nextHp - u.hp} HP`,
          tone: 'heal',
        });
      }
      return {
        ...u,
        hp: nextHp,
        mp: u.maxMp,
        hasActed: false,
        warmedUntilTurn:
          (u.warmedUntilTurn ?? 0) > nextTurn ? u.warmedUntilTurn : undefined,
      };
    }

    if (u.owner === 'enemy') {
      const inRivalHearth =
        includeRivalIncome &&
        rivalSanctuaries.some((s) => {
          const tier = state.sanctuaryTiers[s.key] ?? 1;
          const cfg = pack.sanctuaryTiers[tier];
          if (cfg.healPerTurnInWarmth <= 0) return false;
          const radius = getSanctuaryWarmthRadius(tier);
          return hexDistance({ q: u.q, r: u.r }, s.coord) <= radius;
        });
      const nextHp = inRivalHearth ? Math.min(u.maxHp, u.hp + 2) : u.hp;
      return {
        ...u,
        hp: nextHp,
        mp: u.maxMp,
        hasActed: false,
        isDazed: false,
        warmedUntilTurn:
          (u.warmedUntilTurn ?? 0) > nextTurn ? u.warmedUntilTurn : undefined,
      };
    }

    // Neutral units recover from Dazed on the next turn
    return {
      ...u,
      isDazed: false,
    };
  });

  // Luma recovery countdown & respawn
  let lumaRespawnTurns = state.lumaRespawnTurns;
  let fallenLumaBackup = state.fallenLumaBackup;
  if (lumaRespawnTurns > 0) {
    lumaRespawnTurns = Math.max(0, lumaRespawnTurns - 1);
  }
  const respawnResult = tryRespawnLuma(
    {
      ...state,
      units: nextUnits,
      lumaRespawnTurns,
      fallenLumaBackup,
    },
    pack
  );
  nextUnits = respawnResult.units;
  lumaRespawnTurns = respawnResult.lumaRespawnTurns;
  fallenLumaBackup = respawnResult.fallenLumaBackup;
  if (respawnResult.respawnedAt) {
    popups.push({
      id: Date.now() + 99,
      q: respawnResult.respawnedAt.q,
      r: respawnResult.respawnedAt.r,
      text: 'Luma Returned!',
      tone: 'heal',
    });
  }

  const activeBeacons = state.warmthBeacons.filter(
    (b) => b.expiresOnTurn > nextTurn
  );

  const warmthMap = computeWarmthMapForOwner(
    state.tiles,
    state.orderedKeys,
    nextUnits,
    state.sanctuaryTiers,
    state.lumaTalents,
    activeBeacons,
    nextTurn,
    'player'
  );
  const rivalWarmthMap = computeWarmthMapForOwner(
    state.tiles,
    state.orderedKeys,
    nextUnits,
    state.sanctuaryTiers,
    state.lumaTalents,
    activeBeacons,
    nextTurn,
    'rival'
  );
  const fog = recomputeFog(
    state.tiles,
    state.orderedKeys,
    nextUnits,
    state.fog,
    activeBeacons,
    nextTurn
  );
  const tiles = { ...state.tiles };
  for (const k of state.orderedKeys) {
    if (fog[k] !== 'unexplored' && !tiles[k].explored) {
      tiles[k] = { ...tiles[k], explored: true };
    }
  }

  const nextState = enterMode(state, 'idle', {
    turn: nextTurn,
    tiles,
    resources: {
      sunFruit: state.resources.sunFruit + fruitGain,
      glimmer: state.resources.glimmer + glimmerGain,
    },
    enemyResources: {
      sunFruit: state.enemyResources.sunFruit + enemyFruitGain,
      glimmer: state.enemyResources.glimmer + enemyGlimmerGain,
    },
    units: nextUnits,
    warmthBeacons: activeBeacons,
    warmthMap,
    rivalWarmthMap,
    fog,
    lumaRespawnTurns,
    fallenLumaBackup,
    matchStats: {
      ...state.matchStats,
      turnsPlayed: nextTurn,
    },
    floatingPopups: popups,
  });

  return evaluateMatchOutcome(nextState, pack);
}
