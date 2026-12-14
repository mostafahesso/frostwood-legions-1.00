import {
  type AxialCoord,
  hexDistance,
  hexKey,
} from './hexMath';
import {
  type CombatPreview,
  type FloatingPopup,
  type GameState,
  type KnockbackOutcome,
  type UnitInstance,
  awardXpToUnit,
  canUnitEnterTerrain,
  computeWarmthMapForOwner,
  enterMode,
  evaluateMatchOutcome,
  getUnitAtCoord,
  recomputeFog,
  recordFallenUnits,
} from './gameState';
import type { WorldPack } from '../worlds/types';

export interface CombatAnimationData {
  id: number;
  attackerId: string;
  defenderId: string;
  attackerCoord: AxialCoord;
  defenderCoord: AxialCoord;
  isRanged: boolean;
  knockbackSlide: {
    unitId: string;
    from: AxialCoord;
    to: AxialCoord;
  } | null;
  sparkArc: {
    from: AxialCoord;
    to: AxialCoord;
  } | null;
  defeatedPositions: Array<{ id: string; q: number; r: number }>;
  popups: FloatingPopup[];
}

export type CinemaMode = 'hero_ko' | 'all' | 'off';

export interface CombatCutsceneScript {
  id: number;
  attackerId: string;
  attackerTypeId: string;
  attackerName: string;
  attackerOwner: 'player' | 'enemy' | 'neutral';
  attackerHpBefore: number;
  attackerHpAfter: number;
  attackerMaxHp: number;
  defenderId: string;
  defenderTypeId: string;
  defenderName: string;
  defenderOwner: 'player' | 'enemy' | 'neutral';
  defenderHpBefore: number;
  defenderHpAfter: number;
  defenderMaxHp: number;
  attackerTerrainId: string;
  defenderTerrainId: string;
  attackerDamage: number;
  attackerBase: number;
  warmthBonus: number;
  flankBonus: number;
  terrainCover: number;
  isRanged: boolean;
  defenderWasDazed: boolean;
  defenderWillCounter: boolean;
  counterDamage: number;
  bonkType: 'pine' | 'wall' | 'push' | 'none';
  bonkBonusDamage: number;
  splashDamage: number;
  pineShakeFruit: boolean;
  sparkChainDamage: number;
  fluffHealAmount: number;
  defenderDefeated: boolean;
  attackerDefeated: boolean;
  isHeroInvolved: boolean;
  isVisibleToPlayer: boolean;
}

export interface CombatExecutionResult {
  state: GameState;
  animation: CombatAnimationData;
  cutsceneScript: CombatCutsceneScript;
}

export function shouldPlayCombatCutscene(
  script: CombatCutsceneScript,
  cinemaMode: CinemaMode,
  overrideVisibleToPlayer?: boolean
): boolean {
  if (cinemaMode === 'off') return false;
  const visible = overrideVisibleToPlayer ?? script.isVisibleToPlayer;
  if (!visible) return false;
  if (cinemaMode === 'all') return true;
  return script.isHeroInvolved || script.defenderDefeated || script.attackerDefeated;
}

let popupCounter = 1000;
function nextPopupId(): number {
  popupCounter += 1;
  return Date.now() + popupCounter;
}

export function getAttackableTargetKeys(
  state: GameState,
  unit: UnitInstance
): string[] {
  if ((unit.owner !== 'player' && unit.owner !== 'enemy') || unit.hasActed) {
    return [];
  }
  const targets: string[] = [];
  for (const other of state.units) {
    if (other.owner === unit.owner) continue;
    const key = hexKey({ q: other.q, r: other.r });
    if (unit.owner === 'player' && state.fog[key] !== 'visible') continue;
    if (hexDistance({ q: unit.q, r: unit.r }, { q: other.q, r: other.r }) <= unit.range) {
      targets.push(key);
    }
  }
  return targets;
}

function isUnitWarm(unit: UnitInstance, state: GameState): boolean {
  const key = hexKey({ q: unit.q, r: unit.r });
  if (unit.owner === 'player') {
    return Boolean(state.warmthMap[key]) || (unit.warmedUntilTurn ?? 0) > state.turn;
  }
  if (unit.owner === 'enemy') {
    return (
      Boolean(state.rivalWarmthMap?.[key]) ||
      (unit.warmedUntilTurn ?? 0) > state.turn
    );
  }
  return false;
}

function getTerrainCover(
  unit: UnitInstance,
  state: GameState,
  pack: WorldPack
): number {
  const key = hexKey({ q: unit.q, r: unit.r });
  const tile = state.tiles[key];
  if (!tile) return 0;
  const baseCover = pack.terrains[tile.terrainId]?.coverDefense ?? 0;
  const fluffBonus =
    unit.owner === 'player' &&
    unit.typeId === pack.heroUnitId &&
    tile.terrainId === 'frosted_pine' &&
    state.lumaTalents.includes('fluff_tumble')
      ? 2
      : 0;
  return baseCover + fluffBonus;
}

function unitHasKnockback(
  attacker: UnitInstance,
  defender: UnitInstance,
  state: GameState,
  pack: WorldPack
): boolean {
  if (hexDistance({ q: attacker.q, r: attacker.r }, { q: defender.q, r: defender.r }) !== 1) {
    return false;
  }
  const def = pack.unitDefinitions[attacker.typeId];
  if (def?.knockback) return true;
  if (
    attacker.owner === 'player' &&
    attacker.typeId === pack.heroUnitId &&
    state.lumaTalents.includes('star_shove')
  ) {
    return true;
  }
  return false;
}

function resolveKnockbackForTile(
  state: GameState,
  attacker: UnitInstance,
  defender: UnitInstance,
  pack: WorldPack,
  fogSafePreview: boolean
): KnockbackOutcome {
  if (!unitHasKnockback(attacker, defender, state, pack)) {
    return { kind: 'none' };
  }

  const dq = defender.q - attacker.q;
  const dr = defender.r - attacker.r;
  const pushCoord: AxialCoord = { q: defender.q + dq, r: defender.r + dr };
  const pushKey = hexKey(pushCoord);
  const pushTile = state.tiles[pushKey];

  // Fog-Safe Preview: never leak hidden obstacles in 'unexplored' tiles
  if (fogSafePreview && pushTile && state.fog[pushKey] === 'unexplored') {
    return { kind: 'mist', toCoord: pushCoord };
  }

  // Out of map or impassable terrain -> Bonk!
  if (!pushTile || !canUnitEnterTerrain(defender.typeId, pushTile, pack)) {
    return {
      kind: 'bonk',
      bonusDamage: 2,
      splashDamage: 0,
    };
  }

  const blocker = getUnitAtCoord(state.units, pushCoord.q, pushCoord.r);
  const blockerKnown =
    !fogSafePreview ||
    (Boolean(blocker) &&
      (blocker!.owner === attacker.owner || state.fog[pushKey] === 'visible'));

  if (blocker && blockerKnown) {
    return {
      kind: 'bonk',
      blockedByUnitId: blocker.id,
      bonusDamage: 2,
      splashDamage: 1,
    };
  }

  return {
    kind: 'push',
    toCoord: pushCoord,
    pineShakeFruit: pushTile.terrainId === 'frosted_pine',
  };
}

/**
 * Pure deterministic integer-only combat preview (fog-honest).
 */
export function previewCombat(
  state: GameState,
  attackerId: string,
  defenderId: string,
  pack: WorldPack
): CombatPreview | null {
  const attacker = state.units.find((u) => u.id === attackerId);
  const defender = state.units.find((u) => u.id === defenderId);
  if (!attacker || !defender || attacker.owner === defender.owner) return null;

  const dist = hexDistance(
    { q: attacker.q, r: attacker.r },
    { q: defender.q, r: defender.r }
  );
  if (dist > attacker.range) return null;

  const warmthBonus = isUnitWarm(attacker, state) ? 1 : 0;
  const flankBonus = state.units.some(
    (u) =>
      u.id !== attacker.id &&
      u.owner === attacker.owner &&
      hexDistance({ q: u.q, r: u.r }, { q: defender.q, r: defender.r }) === 1
  )
    ? 2
    : 0;
  const terrainCover = getTerrainCover(defender, state, pack);

  const rawDamage = attacker.atk + warmthBonus + flankBonus - terrainCover;
  const attackerDamage = Math.max(1, rawDamage);

  const defenderSurvivesInitial = defender.hp - attackerDamage > 0;
  const defenderDazed = Boolean(defender.isDazed);
  const inDefenderRange = dist <= defender.range;
  const defenderWillCounter =
    defenderSurvivesInitial && !defenderDazed && inDefenderRange;

  let counterDamage = 0;
  if (defenderWillCounter) {
    const defWarmth = isUnitWarm(defender, state) ? 1 : 0;
    const atkCover = getTerrainCover(attacker, state, pack);
    counterDamage = Math.max(1, defender.atk + defWarmth - atkCover);
  }

  let sparkChainTargetId: string | undefined;
  let sparkChainDamage = 0;
  if (
    attacker.owner === 'player' &&
    attacker.typeId === pack.heroUnitId &&
    state.lumaTalents.includes('spark_chain')
  ) {
    const arcTarget = state.units.find(
      (u) =>
        u.id !== defender.id &&
        u.owner !== attacker.owner &&
        state.fog[hexKey({ q: u.q, r: u.r })] === 'visible' &&
        hexDistance({ q: u.q, r: u.r }, { q: defender.q, r: defender.r }) === 1
    );
    if (arcTarget) {
      sparkChainTargetId = arcTarget.id;
      sparkChainDamage = 2;
    }
  }

  const knockback = resolveKnockbackForTile(
    state,
    attacker,
    defender,
    pack,
    attacker.owner === 'player'
  );

  return {
    attackerId: attacker.id,
    defenderId: defender.id,
    targetKey: hexKey({ q: defender.q, r: defender.r }),
    attackerDamage,
    attackerBase: attacker.atk,
    warmthBonus,
    flankBonus,
    terrainCover,
    counterDamage,
    defenderWillCounter,
    defenderDazed,
    sparkChainTargetId,
    sparkChainDamage,
    knockback,
  };
}

/**
 * Executes deterministic combat, counterattack, 1-hex Snow-Plop knockback,
 * Pine-Shake, Bonk/Splash, Spark-Chain, Fluff-Tumble, Fruit Drops, and Luma XP.
 */
export function executeCombat(
  state: GameState,
  attackerId: string,
  defenderId: string,
  pack: WorldPack
): CombatExecutionResult {
  const preview = previewCombat(state, attackerId, defenderId, pack);
  const attackerOrig = state.units.find((u) => u.id === attackerId);
  const defenderOrig = state.units.find((u) => u.id === defenderId);

  if (!preview || !attackerOrig || !defenderOrig) {
    const id = Date.now();
    return {
      state,
      animation: {
        id,
        attackerId,
        defenderId,
        attackerCoord: { q: 0, r: 0 },
        defenderCoord: { q: 0, r: 0 },
        isRanged: false,
        knockbackSlide: null,
        sparkArc: null,
        defeatedPositions: [],
        popups: [],
      },
      cutsceneScript: {
        id,
        attackerId,
        attackerTypeId: attackerOrig?.typeId ?? 'luma',
        attackerName: attackerOrig?.typeId ?? 'Attacker',
        attackerOwner: attackerOrig?.owner ?? 'player',
        attackerHpBefore: attackerOrig?.hp ?? 0,
        attackerHpAfter: attackerOrig?.hp ?? 0,
        attackerMaxHp: attackerOrig?.maxHp ?? 1,
        defenderId,
        defenderTypeId: defenderOrig?.typeId ?? 'puff_scout',
        defenderName: defenderOrig?.typeId ?? 'Defender',
        defenderOwner: defenderOrig?.owner ?? 'enemy',
        defenderHpBefore: defenderOrig?.hp ?? 0,
        defenderHpAfter: defenderOrig?.hp ?? 0,
        defenderMaxHp: defenderOrig?.maxHp ?? 1,
        attackerTerrainId: 'snow',
        defenderTerrainId: 'snow',
        attackerDamage: 0,
        attackerBase: 0,
        warmthBonus: 0,
        flankBonus: 0,
        terrainCover: 0,
        isRanged: false,
        defenderWasDazed: false,
        defenderWillCounter: false,
        counterDamage: 0,
        bonkType: 'none',
        bonkBonusDamage: 0,
        splashDamage: 0,
        pineShakeFruit: false,
        sparkChainDamage: 0,
        fluffHealAmount: 0,
        defenderDefeated: false,
        attackerDefeated: false,
        isHeroInvolved: false,
        isVisibleToPlayer: false,
      },
    };
  }

  const popups: FloatingPopup[] = [];
  let units = state.units.map((u) => ({ ...u }));
  let sunFruit = state.resources.sunFruit;
  let glimmer = state.resources.glimmer;
  let enemySunFruit = state.enemyResources.sunFruit;
  let enemyGlimmer = state.enemyResources.glimmer;
  let bonksLanded = state.matchStats.bonksLanded;
  let unitsDefeated = state.matchStats.unitsDefeated;

  const attacker = units.find((u) => u.id === attackerId)!;
  const defender = units.find((u) => u.id === defenderId)!;
  const attackerOrigOwner = attackerOrig.owner;
  const defenderOrigCoord: AxialCoord = { q: defender.q, r: defender.r };

  // 1. Primary hit
  defender.hp -= preview.attackerDamage;
  popups.push({
    id: nextPopupId(),
    q: defender.q,
    r: defender.r,
    text: `-${preview.attackerDamage}`,
    tone: 'damage',
  });

  // 2. Counterattack (only if defender survives initial hit, not dazed, and in range)
  if (preview.defenderWillCounter && preview.counterDamage > 0) {
    attacker.hp -= preview.counterDamage;
    popups.push({
      id: nextPopupId(),
      q: attacker.q,
      r: attacker.r,
      text: `-${preview.counterDamage}`,
      tone: 'damage',
    });
  }

  // 3. Truthful 1-hex Snow-Plop Knockback (if defender still alive after initial clash)
  let knockbackSlide: CombatAnimationData['knockbackSlide'] = null;
  let bonkType: CombatCutsceneScript['bonkType'] = 'none';
  let bonkBonusDamage = 0;
  let splashDamage = 0;
  let pineShakeFruit = false;
  if (defender.hp > 0) {
    const realKb = resolveKnockbackForTile(
      state,
      attackerOrig,
      defenderOrig,
      pack,
      false
    );
    if (realKb.kind === 'push') {
      const from = { q: defender.q, r: defender.r };
      defender.q = realKb.toCoord.q;
      defender.r = realKb.toCoord.r;
      knockbackSlide = {
        unitId: defender.id,
        from,
        to: { ...realKb.toCoord },
      };
      pineShakeFruit = realKb.pineShakeFruit;
      bonkType = realKb.pineShakeFruit ? 'pine' : 'push';
      if (realKb.pineShakeFruit) {
        if (attackerOrigOwner === 'player') {
          sunFruit += 1;
        } else if (attackerOrigOwner === 'enemy') {
          enemySunFruit += 1;
        }
        popups.push({
          id: nextPopupId(),
          q: defender.q,
          r: defender.r,
          text: '+1 🍊',
          tone: 'fruit',
        });
      }
    } else if (realKb.kind === 'bonk') {
      bonkType = 'wall';
      bonkBonusDamage = realKb.bonusDamage;
      splashDamage = realKb.splashDamage;
      if (attackerOrigOwner === 'player') {
        bonksLanded += 1;
      }
      defender.hp -= realKb.bonusDamage;
      popups.push({
        id: nextPopupId(),
        q: defender.q,
        r: defender.r,
        text: `Bonk -${realKb.bonusDamage}`,
        tone: 'bonk',
      });
      if (realKb.blockedByUnitId && realKb.splashDamage > 0) {
        const blocker = units.find((u) => u.id === realKb.blockedByUnitId);
        if (blocker) {
          blocker.hp -= realKb.splashDamage;
          popups.push({
            id: nextPopupId(),
            q: blocker.q,
            r: blocker.r,
            text: `Splash -${realKb.splashDamage}`,
            tone: 'bonk',
          });
        }
      }
    }
  }

  // 4. Spark-Chain (Luma talent): arcs cyan spark to 1 adjacent enemy for 2 DMG
  let sparkArc: CombatAnimationData['sparkArc'] = null;
  let sparkChainDamage = 0;
  if (
    attacker.owner === 'player' &&
    attacker.typeId === pack.heroUnitId &&
    state.lumaTalents.includes('spark_chain')
  ) {
    const arcTarget = units.find(
      (u) =>
        u.id !== defender.id &&
        u.hp > 0 &&
        u.owner !== attacker.owner &&
        state.fog[hexKey({ q: u.q, r: u.r })] === 'visible' &&
        hexDistance({ q: u.q, r: u.r }, defenderOrigCoord) === 1
    );
    if (arcTarget) {
      arcTarget.hp -= 2;
      sparkChainDamage = 2;
      sparkArc = {
        from: defenderOrigCoord,
        to: { q: arcTarget.q, r: arcTarget.r },
      };
      popups.push({
        id: nextPopupId(),
        q: arcTarget.q,
        r: arcTarget.r,
        text: 'Spark -2',
        tone: 'glimmer',
      });
    }
  }

  // 5. Fluff-Tumble (Luma talent): heals +2 HP after surviving any clash (attacker or defender)
  let fluffHealAmount = 0;
  for (const participant of [attacker, defender]) {
    if (
      participant.hp > 0 &&
      participant.owner === 'player' &&
      participant.typeId === pack.heroUnitId &&
      state.lumaTalents.includes('fluff_tumble')
    ) {
      const before = participant.hp;
      participant.hp = Math.min(participant.maxHp, participant.hp + 2);
      const gained = participant.hp - before;
      if (gained > 0) {
        fluffHealAmount += gained;
        popups.push({
          id: nextPopupId(),
          q: participant.q,
          r: participant.r,
          text: `+${gained} HP`,
          tone: 'heal',
        });
      }
    }
  }

  // Attacker spent its action for the turn
  attacker.hasActed = true;
  attacker.mp = 0;

  // 6. Tumble-Poof defeats & Fruit Drops (+2 Sun-Fruit, +1 Glimmer per defeated opponent)
  const defeatedUnits = units.filter((u) => u.hp <= 0);
  const defeatedPositions = defeatedUnits.map((u) => ({
    id: u.id,
    q: u.q,
    r: u.r,
  }));

  let attackerKills = 0;
  for (const dead of defeatedUnits) {
    if (attackerOrigOwner === 'player' && dead.owner !== 'player') {
      attackerKills += 1;
      unitsDefeated += 1;
      sunFruit += 2;
      glimmer += 1;
      popups.push({
        id: nextPopupId(),
        q: dead.q,
        r: dead.r,
        text: '+2 🍊 +1 ✦',
        tone: 'fruit',
      });
    } else if (attackerOrigOwner === 'enemy' && dead.owner !== 'enemy') {
      attackerKills += 1;
      enemySunFruit += 2;
      enemyGlimmer += 1;
    }
  }

  const recoveryUpdate = recordFallenUnits(state, defeatedUnits, pack);
  units = units.filter((u) => u.hp > 0);

  const nextMode =
    state.mode === 'enemy_turn'
      ? 'enemy_turn'
      : attacker.hp > 0 && attacker.owner === 'player'
      ? 'unit_selected'
      : 'idle';

  let nextState: GameState = enterMode(state, nextMode, {
    units,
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
      bonksLanded,
      unitsDefeated,
    },
    selectedUnitId:
      nextMode === 'unit_selected' && attacker.hp > 0 ? attacker.id : null,
    selectedHexKey:
      nextMode === 'enemy_turn'
        ? state.selectedHexKey
        : attacker.hp > 0 && attacker.owner === 'player'
        ? hexKey({ q: attacker.q, r: attacker.r })
        : state.selectedHexKey,
    floatingPopups: popups,
  });

  // 7. Award XP (+10 combat attack, +20 per kill)
  if (attacker.hp > 0 && attackerOrigOwner === 'player') {
    const xpGain = 10 + attackerKills * 20;
    nextState = awardXpToUnit(nextState, attacker.id, xpGain, pack);
  }

  const warmthMap = computeWarmthMapForOwner(
    nextState.tiles,
    nextState.orderedKeys,
    nextState.units,
    nextState.sanctuaryTiers,
    nextState.lumaTalents,
    nextState.warmthBeacons,
    nextState.turn,
    'player'
  );
  const rivalWarmthMap = computeWarmthMapForOwner(
    nextState.tiles,
    nextState.orderedKeys,
    nextState.units,
    nextState.sanctuaryTiers,
    nextState.lumaTalents,
    nextState.warmthBeacons,
    nextState.turn,
    'rival'
  );
  const fog = recomputeFog(
    nextState.tiles,
    nextState.orderedKeys,
    nextState.units,
    nextState.fog,
    nextState.warmthBeacons,
    nextState.turn
  );
  const tiles = { ...nextState.tiles };
  for (const k of nextState.orderedKeys) {
    if (fog[k] !== 'unexplored' && !tiles[k].explored) {
      tiles[k] = { ...tiles[k], explored: true };
    }
  }

  nextState = evaluateMatchOutcome(
    {
      ...nextState,
      tiles,
      fog,
      warmthMap,
      rivalWarmthMap,
    },
    pack
  );

  const animId = nextPopupId();
  const attackerKey = hexKey({ q: attackerOrig.q, r: attackerOrig.r });
  const defenderKey = hexKey(defenderOrigCoord);
  const attackerTerrainId = state.tiles[attackerKey]?.terrainId ?? 'snow';
  const defenderTerrainId = state.tiles[defenderKey]?.terrainId ?? 'snow';
  const attackerName =
    pack.unitDefinitions[attackerOrig.typeId]?.name ?? attackerOrig.typeId;
  const defenderName =
    pack.unitDefinitions[defenderOrig.typeId]?.name ?? defenderOrig.typeId;

  const cutsceneScript: CombatCutsceneScript = {
    id: animId,
    attackerId,
    attackerTypeId: attackerOrig.typeId,
    attackerName,
    attackerOwner: attackerOrig.owner,
    attackerHpBefore: attackerOrig.hp,
    attackerHpAfter: Math.max(0, attacker.hp),
    attackerMaxHp: attackerOrig.maxHp,
    defenderId,
    defenderTypeId: defenderOrig.typeId,
    defenderName,
    defenderOwner: defenderOrig.owner,
    defenderHpBefore: defenderOrig.hp,
    defenderHpAfter: Math.max(0, defender.hp),
    defenderMaxHp: defenderOrig.maxHp,
    attackerTerrainId,
    defenderTerrainId,
    attackerDamage: preview.attackerDamage,
    attackerBase: preview.attackerBase,
    warmthBonus: preview.warmthBonus,
    flankBonus: preview.flankBonus,
    terrainCover: preview.terrainCover,
    isRanged: attackerOrig.range > 1,
    defenderWasDazed: preview.defenderDazed,
    defenderWillCounter: preview.defenderWillCounter,
    counterDamage: preview.counterDamage,
    bonkType,
    bonkBonusDamage,
    splashDamage,
    pineShakeFruit,
    sparkChainDamage,
    fluffHealAmount,
    defenderDefeated: defender.hp <= 0,
    attackerDefeated: attacker.hp <= 0,
    isHeroInvolved:
      attackerOrig.typeId === pack.heroUnitId ||
      defenderOrig.typeId === pack.heroUnitId,
    isVisibleToPlayer:
      state.fog[attackerKey] === 'visible' ||
      state.fog[defenderKey] === 'visible',
  };

  return {
    state: nextState,
    animation: {
      id: animId,
      attackerId,
      defenderId,
      attackerCoord: { q: attackerOrig.q, r: attackerOrig.r },
      defenderCoord: defenderOrigCoord,
      isRanged: attackerOrig.range > 1,
      knockbackSlide,
      sparkArc,
      defeatedPositions,
      popups,
    },
    cutsceneScript,
  };
}
