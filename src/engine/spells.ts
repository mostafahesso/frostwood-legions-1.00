import { type AxialCoord, hexDistance, hexKey } from './hexMath';
import {
  type FloatingPopup,
  type GameState,
  computeWarmthMapForOwner,
  enterMode,
  evaluateMatchOutcome,
  getUnitAtCoord,
  recomputeFog,
  recordFallenUnits,
} from './gameState';
import type { WorldPack } from '../worlds/types';

export interface SpellCastResult {
  state: GameState;
  ok: boolean;
  reason?: string;
  defeatedPositions: Array<{ id: string; q: number; r: number }>;
  popups: FloatingPopup[];
}

export function getValidSpellTargets(
  state: GameState,
  spellId: string,
  pack: WorldPack
): string[] {
  const spell = pack.spells[spellId];
  if (!spell) return [];
  if (state.resources.glimmer < spell.costGlimmer) return [];

  if (spell.targetRule === 'visible_unit') {
    return state.units
      .filter((u) => state.fog[hexKey({ q: u.q, r: u.r })] === 'visible')
      .map((u) => hexKey({ q: u.q, r: u.r }));
  }

  return [...state.orderedKeys];
}

export function castSpell(
  state: GameState,
  spellId: string,
  targetCoord: AxialCoord,
  pack: WorldPack,
  casterOwner: 'player' | 'enemy' = 'player'
): SpellCastResult {
  const spell = pack.spells[spellId];
  if (!spell) {
    return { state, ok: false, reason: 'Unknown spell', defeatedPositions: [], popups: [] };
  }

  const availableGlimmer =
    casterOwner === 'player'
      ? state.resources.glimmer
      : state.enemyResources.glimmer;

  if (availableGlimmer < spell.costGlimmer) {
    return { state, ok: false, reason: 'Not enough Glimmer', defeatedPositions: [], popups: [] };
  }

  const targetKey = hexKey(targetCoord);
  if (!state.tiles[targetKey]) {
    return { state, ok: false, reason: 'Invalid hex', defeatedPositions: [], popups: [] };
  }

  const popups: FloatingPopup[] = [];
  let sunFruit = state.resources.sunFruit;
  let glimmer =
    casterOwner === 'player'
      ? state.resources.glimmer - spell.costGlimmer
      : state.resources.glimmer;
  let enemySunFruit = state.enemyResources.sunFruit;
  let enemyGlimmer =
    casterOwner === 'enemy'
      ? state.enemyResources.glimmer - spell.costGlimmer
      : state.enemyResources.glimmer;
  let unitsDefeated = state.matchStats.unitsDefeated;

  let units = state.units.map((u) => ({ ...u }));
  let warmthBeacons = [...state.warmthBeacons];
  const tiles = { ...state.tiles };
  const defeatedPositions: Array<{ id: string; q: number; r: number }> = [];

  if (spellId === 'golden_fruit_bonk') {
    if (casterOwner === 'player' && state.fog[targetKey] !== 'visible') {
      return {
        state,
        ok: false,
        reason: 'Target must be visible',
        defeatedPositions: [],
        popups: [],
      };
    }

    const targetUnit = getUnitAtCoord(units, targetCoord.q, targetCoord.r);
    if (!targetUnit) {
      return {
        state,
        ok: false,
        reason: 'Must target a unit',
        defeatedPositions: [],
        popups: [],
      };
    }

    if (targetUnit.owner === casterOwner) {
      const before = targetUnit.hp;
      targetUnit.hp = Math.min(targetUnit.maxHp, targetUnit.hp + 4);
      targetUnit.warmedUntilTurn = state.turn + 1;
      const healed = targetUnit.hp - before;
      popups.push({
        id: Date.now() + 1,
        q: targetUnit.q,
        r: targetUnit.r,
        text: healed > 0 ? `+${healed} HP · Warm` : 'Warmed!',
        tone: 'heal',
      });
    } else {
      targetUnit.hp -= 3;
      targetUnit.isDazed = true;
      popups.push({
        id: Date.now() + 2,
        q: targetUnit.q,
        r: targetUnit.r,
        text: '-3 · Dazed!',
        tone: 'daze',
      });

      if (targetUnit.hp <= 0) {
        defeatedPositions.push({
          id: targetUnit.id,
          q: targetUnit.q,
          r: targetUnit.r,
        });
        if (casterOwner === 'player') {
          unitsDefeated += 1;
          sunFruit += 2;
          glimmer += 1;
          popups.push({
            id: Date.now() + 3,
            q: targetUnit.q,
            r: targetUnit.r,
            text: '+2 🍊 +1 ✦',
            tone: 'fruit',
          });
        } else {
          enemySunFruit += 2;
          enemyGlimmer += 1;
        }
      }
    }
  } else if (spellId === 'aurora_flare') {
    warmthBeacons = warmthBeacons.filter((b) => b.key !== targetKey);
    warmthBeacons.push({
      key: targetKey,
      q: targetCoord.q,
      r: targetCoord.r,
      radius: 1,
      expiresOnTurn: state.turn + 1,
    });

    for (const k of state.orderedKeys) {
      if (hexDistance(tiles[k].coord, targetCoord) <= 2) {
        tiles[k] = { ...tiles[k], explored: true };
      }
    }

    popups.push({
      id: Date.now() + 4,
      q: targetCoord.q,
      r: targetCoord.r,
      text: 'Aurora Flare!',
      tone: 'glimmer',
    });
  }

  const defeatedUnits = units.filter((u) => u.hp <= 0);
  const recoveryUpdate = recordFallenUnits(state, defeatedUnits, pack);
  units = units.filter((u) => u.hp > 0);

  const warmthMap = computeWarmthMapForOwner(
    tiles,
    state.orderedKeys,
    units,
    state.sanctuaryTiers,
    state.lumaTalents,
    warmthBeacons,
    state.turn,
    'player'
  );
  const rivalWarmthMap = computeWarmthMapForOwner(
    tiles,
    state.orderedKeys,
    units,
    state.sanctuaryTiers,
    state.lumaTalents,
    warmthBeacons,
    state.turn,
    'rival'
  );
  const fog = recomputeFog(
    tiles,
    state.orderedKeys,
    units,
    state.fog,
    warmthBeacons,
    state.turn
  );
  for (const k of state.orderedKeys) {
    if (fog[k] !== 'unexplored' && !tiles[k].explored) {
      tiles[k] = { ...tiles[k], explored: true };
    }
  }

  const nextMode = state.mode === 'enemy_turn' ? 'enemy_turn' : 'idle';
  let nextState = enterMode(state, nextMode, {
    tiles,
    units,
    fog,
    warmthMap,
    rivalWarmthMap,
    warmthBeacons,
    resources: {
      sunFruit,
      glimmer,
    },
    enemyResources: {
      sunFruit: enemySunFruit,
      glimmer: enemyGlimmer,
    },
    lumaRespawnTurns: recoveryUpdate.lumaRespawnTurns,
    fallenLumaBackup: recoveryUpdate.fallenLumaBackup,
    matchStats: {
      ...state.matchStats,
      unitsDefeated,
    },
    selectedHexKey:
      casterOwner === 'player' ? targetKey : state.selectedHexKey,
    floatingPopups: popups,
  });

  nextState = evaluateMatchOutcome(nextState, pack);

  return {
    state: nextState,
    ok: true,
    defeatedPositions,
    popups,
  };
}
