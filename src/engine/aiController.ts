import {
  type AxialCoord,
  createSeededRng,
  hexDistance,
  hexKey,
} from './hexMath';
import {
  type GameState,
  type UnitInstance,
  enterMode,
} from './gameState';
import { getDifficultyConfig } from './difficulty';
import {
  executeMoveStepByStep,
  getReachableHexes,
} from './movement';
import {
  type CombatAnimationData,
  type CombatCutsceneScript,
  executeCombat,
  getAttackableTargetKeys,
  previewCombat,
} from './combat';
import { castSpell } from './spells';
import {
  canClaimSanctuary,
  claimSanctuary,
  endTurn,
  getUnlockedUnitIdsForTier,
  recruitUnitAtSanctuary,
  upgradeSanctuary,
} from './economy';
import type { DifficultyConfig, WorldPack } from '../worlds/types';

export interface AIActionStep {
  id: number;
  kind: 'upgrade' | 'spell' | 'move' | 'attack' | 'claim' | 'recruit';
  unitId?: string;
  path?: AxialCoord[];
  combatAnim?: CombatAnimationData;
  cutsceneScript?: CombatCutsceneScript;
  focusCoord?: AxialCoord;
  wasVisibleToPlayer: boolean;
  postState: GameState;
}

let aiStepCounter = 1;
function nextStepId(): number {
  aiStepCounter += 1;
  return Date.now() + aiStepCounter;
}

function isStepVisibleToPlayer(
  before: GameState,
  after: GameState,
  coords: Array<AxialCoord | undefined | null>
): boolean {
  for (const c of coords) {
    if (!c) continue;
    const k = hexKey(c);
    if (before.fog[k] === 'visible' || after.fog[k] === 'visible') {
      return true;
    }
  }
  return false;
}

function getUnitPriorityOrder(unit: UnitInstance, state: GameState): number {
  const tile = state.tiles[hexKey({ q: unit.q, r: unit.r })];
  if (tile?.terrainId === 'sunfruit_sanctuary' && tile.owner !== 'rival') {
    return 0; // immediate claim
  }
  if (unit.typeId === 'frost_slinger' || unit.typeId === 'brumble_ram') return 1;
  if (unit.typeId === 'bark_guard') return 2;
  return 3;
}

interface ScoredUnitPlan {
  kind: 'claim' | 'attack' | 'retreat' | 'approach' | 'hold';
  destCoord: AxialCoord;
  path: AxialCoord[];
  targetUnitId?: string;
  score: number;
}

function pickBestCandidate(
  candidates: ScoredUnitPlan[],
  diff: DifficultyConfig,
  rng: () => number
): ScoredUnitPlan {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  if (sorted.length === 0) {
    return { kind: 'hold', destCoord: { q: 0, r: 0 }, path: [], score: 0 };
  }
  if (diff.pickRandomTopN <= 1 || sorted.length === 1) {
    return sorted[0];
  }

  const topScore = sorted[0].score;
  const pool = sorted
    .slice(0, diff.pickRandomTopN)
    .filter((c) => topScore - c.score <= 35);

  if (pool.length <= 1) return sorted[0];
  const minS = Math.min(...pool.map((c) => c.score));
  const weights = pool.map((c) => Math.max(1, c.score - minS + 10));
  const total = weights.reduce((acc, w) => acc + w, 0);
  let roll = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return pool[i];
  }
  return pool[0];
}

function scoreUnitCandidatePosition(
  state: GameState,
  origUnit: UnitInstance,
  pos: AxialCoord,
  path: AxialCoord[],
  diff: DifficultyConfig,
  pack: WorldPack
): ScoredUnitPlan[] {
  const plans: ScoredUnitPlan[] = [];
  const posKey = hexKey(pos);
  const posTile = state.tiles[posKey];
  const origCoord = { q: origUnit.q, r: origUnit.r };

  const playerUnits = state.units.filter((u) => u.owner === 'player');
  const hostileUnits = state.units.filter((u) => u.owner !== 'enemy');
  const unownedSanctuaries = state.orderedKeys
    .map((k) => state.tiles[k])
    .filter(
      (t) =>
        t.terrainId === 'sunfruit_sanctuary' &&
        t.owner !== 'rival' &&
        (t.owner === 'player' || diff.knowsNeutralSanctuaries)
    );
  const ownedSanctuaries = state.orderedKeys
    .map((k) => state.tiles[k])
    .filter((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'rival');

  // 1. Sanctuary Claim
  if (
    posTile &&
    posTile.terrainId === 'sunfruit_sanctuary' &&
    posTile.owner !== 'rival'
  ) {
    const claimScore = posTile.owner === 'player' ? 145 : 115;
    plans.push({
      kind: 'claim',
      destCoord: pos,
      path,
      score: claimScore,
    });
  }

  // 2. Attack evaluations from `pos`
  const tempUnit: UnitInstance = { ...origUnit, q: pos.q, r: pos.r };
  const tempState: GameState = {
    ...state,
    units: state.units.map((u) => (u.id === origUnit.id ? tempUnit : u)),
  };
  const attackKeys = getAttackableTargetKeys(tempState, tempUnit);

  for (const tKey of attackKeys) {
    const defender = tempState.units.find(
      (u) => hexKey({ q: u.q, r: u.r }) === tKey
    );
    if (!defender) continue;
    if (
      defender.owner === 'neutral' &&
      !diff.knowsNeutralSanctuaries &&
      hexDistance(origCoord, { q: defender.q, r: defender.r }) > origUnit.range
    ) {
      continue;
    }

    const preview = previewCombat(tempState, tempUnit.id, defender.id, pack);
    if (!preview) continue;

    const bonkDmg =
      diff.usesFlanksAndBonks && preview.knockback.kind === 'bonk'
        ? preview.knockback.bonusDamage
        : 0;
    const totalDmg = preview.attackerDamage + bonkDmg;
    const isLethal = defender.hp <= totalDmg;

    let score = 30 + preview.attackerDamage * 5;
    if (isLethal) score += 95;
    if (defender.owner === 'player' && defender.typeId === pack.heroUnitId) {
      score += diff.id === 'hard' ? 45 : 20;
    }
    if (preview.defenderWillCounter) {
      score -= preview.counterDamage * 3;
    } else {
      score += 20;
    }

    // Ranged kiting safety on normal/hard
    if (origUnit.range >= 2 && diff.id !== 'easy') {
      const adjacentThreat = hostileUnits.some(
        (h) => hexDistance(pos, { q: h.q, r: h.r }) === 1
      );
      if (adjacentThreat) score -= 35;
      else score += 12;
    }

    if (diff.usesFlanksAndBonks) {
      if (preview.flankBonus > 0) score += 20;
      if (preview.knockback.kind === 'bonk') score += 25;
      else if (preview.knockback.kind === 'push') score += 8;
    }

    if (state.rivalWarmthMap[posKey]) score += 3;

    plans.push({
      kind: 'attack',
      destCoord: pos,
      path,
      targetUnitId: defender.id,
      score,
    });
  }

  // 3. Retreat when low HP (< 35%) on normal/hard
  if (diff.id !== 'easy' && origUnit.hp / origUnit.maxHp < 0.35 && ownedSanctuaries.length > 0) {
    const nearestHomeDist = Math.min(
      ...ownedSanctuaries.map((s) => hexDistance(pos, s.coord))
    );
    const minEnemyDist =
      playerUnits.length > 0
        ? Math.min(
            ...playerUnits.map((p) => hexDistance(pos, { q: p.q, r: p.r }))
          )
        : 10;
    plans.push({
      kind: 'retreat',
      destCoord: pos,
      path,
      score: 48 - nearestHomeDist * 4 + Math.min(4, minEnemyDist) * 5,
    });
  }

  // 4. Objective Approach (within awareness radius)
  const awarePlayerTargets = playerUnits.filter(
    (p) => hexDistance(origCoord, { q: p.q, r: p.r }) <= diff.awarenessRadius
  );

  let bestObjectiveDist = Infinity;
  let objectiveBonus = 0;

  for (const s of unownedSanctuaries) {
    const d = hexDistance(pos, s.coord);
    if (d < bestObjectiveDist) {
      bestObjectiveDist = d;
      objectiveBonus = s.owner === 'player' ? 14 : 18;
    }
  }
  for (const p of awarePlayerTargets) {
    const desiredRange = origUnit.range >= 2 && diff.id !== 'easy' ? 2 : 1;
    const d = Math.abs(hexDistance(pos, { q: p.q, r: p.r }) - desiredRange) +
      hexDistance(pos, { q: p.q, r: p.r }) * 0.5;
    if (d < bestObjectiveDist) {
      bestObjectiveDist = d;
      objectiveBonus = p.typeId === pack.heroUnitId && diff.id === 'hard' ? 16 : 10;
    }
  }

  if (Number.isFinite(bestObjectiveDist)) {
    const coverBonus =
      posTile?.terrainId === 'frosted_pine'
        ? 4
        : posTile?.terrainId === 'sunfruit_sanctuary'
        ? 6
        : 0;
    const warmthBonus = state.rivalWarmthMap[posKey] ? 3 : 0;
    plans.push({
      kind: 'approach',
      destCoord: pos,
      path,
      score: Math.round(45 - bestObjectiveDist * 4 + objectiveBonus + coverBonus + warmthBonus),
    });
  } else {
    // Stay put peacefully if no aware targets
    plans.push({
      kind: 'hold',
      destCoord: origCoord,
      path: [],
      score: 5,
    });
  }

  return plans;
}

/**
 * Deterministic 3-stage Sequential Utility AI (< 30ms).
 * Clones state sequentially at every action step so allies never collide or waste overkill.
 */
export function planEnemyTurn(
  initialState: GameState,
  pack: WorldPack
): AIActionStep[] {
  if (initialState.matchOutcome !== 'ongoing') return [];

  const diff = getDifficultyConfig(initialState.difficulty);
  const rng = createSeededRng(initialState.seed + initialState.turn * 101);
  const steps: AIActionStep[] = [];

  let curr = enterMode(initialState, 'enemy_turn', {
    floatingPopups: [],
  });

  // ================================================================
  // STAGE A: Economy — Upgrade Rival Sanctuaries above threshold
  // ================================================================
  const rivalSanctuaryKeys = curr.orderedKeys.filter(
    (k) =>
      curr.tiles[k].terrainId === 'sunfruit_sanctuary' &&
      curr.tiles[k].owner === 'rival'
  );

  for (const sKey of rivalSanctuaryKeys) {
    const tier = curr.sanctuaryTiers[sKey] ?? 1;
    if (tier >= 3) continue;
    const nextTier = (tier + 1) as 2 | 3;
    const cfg = pack.sanctuaryTiers[nextTier];
    if (
      curr.enemyResources.sunFruit >=
        Math.max(diff.upgradeFruitThreshold, cfg.upgradeCostPrimary) &&
      curr.enemyResources.glimmer >= cfg.upgradeCostSecondary
    ) {
      const before = curr;
      const upRes = upgradeSanctuary(curr, sKey, pack, 'enemy');
      if (upRes.ok) {
        curr = upRes.state;
        const coord = curr.tiles[sKey].coord;
        steps.push({
          id: nextStepId(),
          kind: 'upgrade',
          focusCoord: coord,
          wasVisibleToPlayer: isStepVisibleToPlayer(before, curr, [coord]),
          postState: curr,
        });
      }
    }
  }

  // ================================================================
  // STAGE B1: Hard-Mode Rival Spell Casting (Golden Fruit Bonk)
  // ================================================================
  if (diff.usesSpells && curr.enemyResources.glimmer >= 3) {
    const bonkTargets = curr.units
      .filter((u) => {
        if (u.owner === 'player') {
          return curr.units.some(
            (r) =>
              r.owner === 'enemy' &&
              hexDistance({ q: r.q, r: r.r }, { q: u.q, r: u.r }) <= 3
          );
        }
        return false;
      })
      .sort((a, b) => {
        const aLethal = a.hp <= 3 ? 1 : 0;
        const bLethal = b.hp <= 3 ? 1 : 0;
        if (aLethal !== bLethal) return bLethal - aLethal;
        const aHero = a.typeId === pack.heroUnitId ? 1 : 0;
        const bHero = b.typeId === pack.heroUnitId ? 1 : 0;
        if (aHero !== bHero) return bHero - aHero;
        return b.atk - a.atk;
      });

    if (bonkTargets.length > 0) {
      const target = bonkTargets[0];
      const before = curr;
      const res = castSpell(
        curr,
        'golden_fruit_bonk',
        { q: target.q, r: target.r },
        pack,
        'enemy'
      );
      if (res.ok) {
        curr = res.state;
        const coord = { q: target.q, r: target.r };
        steps.push({
          id: nextStepId(),
          kind: 'spell',
          focusCoord: coord,
          wasVisibleToPlayer: isStepVisibleToPlayer(before, curr, [coord]),
          postState: curr,
        });
      }
    }
  }

  if (curr.matchOutcome !== 'ongoing') return steps;

  // ================================================================
  // STAGE B2: Sequential Tactical Unit Loop
  // ================================================================
  const activeUnitIds = curr.units
    .filter((u) => u.owner === 'enemy' && !u.hasActed)
    .sort(
      (a, b) =>
        getUnitPriorityOrder(a, curr) - getUnitPriorityOrder(b, curr)
    )
    .map((u) => u.id);

  for (const unitId of activeUnitIds) {
    if (curr.matchOutcome !== 'ongoing') break;
    const unit = curr.units.find((u) => u.id === unitId);
    if (!unit || unit.hasActed) continue;

    const origCoord: AxialCoord = { q: unit.q, r: unit.r };
    const reachable = getReachableHexes(curr, unit, pack);

    const candidates: ScoredUnitPlan[] = [
      ...scoreUnitCandidatePosition(curr, unit, origCoord, [], diff, pack),
    ];
    for (const info of Object.values(reachable)) {
      candidates.push(
        ...scoreUnitCandidatePosition(
          curr,
          unit,
          info.coord,
          info.path,
          diff,
          pack
        )
      );
    }

    const chosen = pickBestCandidate(candidates, diff, rng);
    if (chosen.kind === 'hold' && chosen.path.length === 0) {
      continue;
    }

    // Step 1: Execute Movement if path non-empty
    if (chosen.path.length > 0) {
      const beforeMove = curr;
      const moveRes = executeMoveStepByStep(curr, unit.id, chosen.path, pack);
      curr = moveRes.state;
      if (moveRes.traversedPath.length >= 2) {
        steps.push({
          id: nextStepId(),
          kind: 'move',
          unitId: unit.id,
          path: moveRes.traversedPath,
          focusCoord: moveRes.traversedPath[moveRes.traversedPath.length - 1],
          wasVisibleToPlayer: isStepVisibleToPlayer(
            beforeMove,
            curr,
            moveRes.traversedPath
          ),
          postState: curr,
        });
      }
    }

    // Refresh unit after movement (in case ZoC or Bump stopped it short)
    const movedUnit = curr.units.find((u) => u.id === unit.id);
    if (!movedUnit || curr.matchOutcome !== 'ongoing') continue;

    // Step 2a: Claim Sanctuary if standing on one
    if (
      chosen.kind === 'claim' &&
      canClaimSanctuary(curr, movedUnit)
    ) {
      const beforeClaim = curr;
      const claimRes = claimSanctuary(curr, movedUnit.id, pack);
      if (claimRes.ok) {
        curr = claimRes.state;
        const coord = { q: movedUnit.q, r: movedUnit.r };
        steps.push({
          id: nextStepId(),
          kind: 'claim',
          unitId: movedUnit.id,
          focusCoord: coord,
          wasVisibleToPlayer: isStepVisibleToPlayer(beforeClaim, curr, [coord]),
          postState: curr,
        });
      }
      continue;
    }

    // Step 2b: Attack target if chosen and still in range
    if (chosen.kind === 'attack' && chosen.targetUnitId) {
      const target = curr.units.find((u) => u.id === chosen.targetUnitId);
      if (
        target &&
        !movedUnit.hasActed &&
        hexDistance(
          { q: movedUnit.q, r: movedUnit.r },
          { q: target.q, r: target.r }
        ) <= movedUnit.range
      ) {
        const beforeAtk = curr;
        const atkRes = executeCombat(curr, movedUnit.id, target.id, pack);
        curr = atkRes.state;
        const vis = isStepVisibleToPlayer(beforeAtk, curr, [
          atkRes.animation.attackerCoord,
          atkRes.animation.defenderCoord,
          atkRes.animation.knockbackSlide?.to,
        ]);
        steps.push({
          id: nextStepId(),
          kind: 'attack',
          unitId: movedUnit.id,
          combatAnim: atkRes.animation,
          cutsceneScript: {
            ...atkRes.cutsceneScript,
            isVisibleToPlayer: vis,
          },
          focusCoord: atkRes.animation.defenderCoord,
          wasVisibleToPlayer: vis,
          postState: curr,
        });
      }
    }
  }

  if (curr.matchOutcome !== 'ongoing') return steps;

  // ================================================================
  // STAGE C: Safe Recruitment at Rival Sanctuaries
  // ================================================================
  const playerGuards = curr.units.filter(
    (u) => u.owner === 'player' && u.typeId === 'bark_guard'
  ).length;

  for (const sKey of rivalSanctuaryKeys) {
    const tier = curr.sanctuaryTiers[sKey] ?? 1;
    const unlocked = getUnlockedUnitIdsForTier(tier, pack);

    const priorityPool: string[] =
      diff.id === 'hard'
        ? playerGuards >= 2
          ? ['frost_slinger', 'brumble_ram', 'bark_guard', 'puff_scout']
          : ['brumble_ram', 'frost_slinger', 'bark_guard', 'puff_scout']
        : diff.id === 'normal'
        ? ['frost_slinger', 'bark_guard', 'brumble_ram', 'puff_scout']
        : ['puff_scout', 'bark_guard'];

    const chosenType = priorityPool.find((id) => {
      if (!unlocked.includes(id)) return false;
      const def = pack.unitDefinitions[id];
      return (
        Boolean(def) &&
        curr.enemyResources.sunFruit >= def.cost.primary &&
        curr.enemyResources.glimmer >= def.cost.secondary
      );
    });

    if (chosenType) {
      const beforeRecruit = curr;
      const recRes = recruitUnitAtSanctuary(curr, sKey, chosenType, pack, 'enemy');
      if (recRes.ok) {
        curr = recRes.state;
        const spawned = curr.units[curr.units.length - 1];
        const coord = spawned
          ? { q: spawned.q, r: spawned.r }
          : curr.tiles[sKey].coord;
        steps.push({
          id: nextStepId(),
          kind: 'recruit',
          unitId: spawned?.id,
          focusCoord: coord,
          wasVisibleToPlayer: isStepVisibleToPlayer(beforeRecruit, curr, [coord]),
          postState: curr,
        });
      }
    }
  }

  return steps;
}

/**
 * Finalizes the Rival turn: awards Rival + Player income, Hearth heals,
 * clears expired Beacons/Daze, ticks Luma recovery, and returns to Player 'idle'
 * (or preserves 'match_end' if decisive).
 */
export function finalizeEnemyTurn(
  state: GameState,
  pack: WorldPack
): GameState {
  if (state.matchOutcome !== 'ongoing') {
    return enterMode(state, 'match_end');
  }
  return endTurn(state, pack, true);
}
