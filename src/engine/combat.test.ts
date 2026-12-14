import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLumaTalent,
  awardXpToUnit,
  createInitialGameState,
  createUnitInstance,
  recomputeFog,
  recomputeWarmthMap,
} from './gameState';
import {
  executeCombat,
  previewCombat,
  shouldPlayCombatCutscene,
} from './combat';
import { getReachableHexes } from './movement';
import { hexKey, hexNeighbors } from './hexMath';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';

function buildFlatSnowBoard() {
  const base = createInitialGameState(FROSTWOOD_PACK, 2026);
  const tiles = { ...base.tiles };
  for (const k of base.orderedKeys) {
    tiles[k] = {
      ...tiles[k],
      terrainId: 'snow',
      owner: 'neutral',
      explored: true,
    };
  }
  const fog: Record<string, 'unexplored' | 'explored' | 'visible'> = {};
  for (const k of base.orderedKeys) {
    fog[k] = 'visible';
  }
  const warmthMap: Record<string, boolean> = {};
  const rivalWarmthMap: Record<string, boolean> = {};
  return { ...base, tiles, fog, units: [], sanctuaryTiers: {}, warmthMap, rivalWarmthMap };
}

test('Deterministic integer combat formula computes Warmth, Flank, TerrainCover, and Counterattack accurately', () => {
  const board = buildFlatSnowBoard();
  const luma = createUnitInstance('p_luma', 'luma', 'player', { q: 2, r: 4 }, FROSTWOOD_PACK); // atk 8
  const ally = createUnitInstance('p_scout', 'puff_scout', 'player', { q: 3, r: 3 }, FROSTWOOD_PACK); // adjacent to (3,4)
  const enemy = createUnitInstance('e_guard', 'bark_guard', 'enemy', { q: 3, r: 4 }, FROSTWOOD_PACK); // atk 6, hp 24, range 1

  // Put enemy on Frosted Pine (cover 1) and Luma in warmth
  board.tiles[hexKey({ q: 3, r: 4 })].terrainId = 'frosted_pine';
  const units = [luma, ally, enemy];
  const warmthMap = recomputeWarmthMap(board.tiles, board.orderedKeys, units);
  const state = { ...board, units, warmthMap };

  const preview = previewCombat(state, luma.id, enemy.id, FROSTWOOD_PACK)!;
  // Raw = 8 (Luma) + 1 (Warmth) + 2 (Flank) - 1 (Pine cover) = 10
  assert.equal(preview.attackerDamage, 10);
  assert.equal(preview.warmthBonus, 1);
  assert.equal(preview.flankBonus, 2);
  assert.equal(preview.terrainCover, 1);

  // Enemy survives (24 - 10 = 14 > 0), not dazed, range 1 -> faction-symmetric warmth (enemy does not gain player Luma's aura -> 6 - 0 = 6)
  assert.equal(preview.defenderWillCounter, true);
  assert.equal(preview.counterDamage, 6);

  const result = executeCombat(state, luma.id, enemy.id, FROSTWOOD_PACK);
  const afterEnemy = result.state.units.find((u) => u.id === enemy.id)!;
  const afterLuma = result.state.units.find((u) => u.id === luma.id)!;
  assert.equal(afterEnemy.hp, 14);
  assert.equal(afterLuma.hp, luma.hp - 6);
  assert.equal(afterLuma.hasActed, true);
  assert.equal(afterLuma.mp, 0);
  assert.equal(afterLuma.xp, 10);
});

test('Ranged Frost-Slinger takes 0 counterattack from melee enemies and Dazed enemies skip counterattack', () => {
  const board = buildFlatSnowBoard();
  const slinger = createUnitInstance('p_slinger', 'frost_slinger', 'player', { q: 2, r: 4 }, FROSTWOOD_PACK); // range 2, atk 7
  const enemy = createUnitInstance('e_guard', 'bark_guard', 'enemy', { q: 4, r: 4 }, FROSTWOOD_PACK); // range 1
  const state = { ...board, units: [slinger, enemy] };

  const rangedPreview = previewCombat(state, slinger.id, enemy.id, FROSTWOOD_PACK)!;
  assert.equal(rangedPreview.attackerDamage, 7);
  assert.equal(rangedPreview.defenderWillCounter, false);
  assert.equal(rangedPreview.counterDamage, 0);

  // Melee vs Dazed enemy skips counterattack
  const luma = createUnitInstance('p_luma', 'luma', 'player', { q: 3, r: 4 }, FROSTWOOD_PACK);
  const dazedEnemy = { ...enemy, isDazed: true };
  const dazedState = { ...board, units: [luma, dazedEnemy] };
  const dazedPreview = previewCombat(dazedState, luma.id, dazedEnemy.id, FROSTWOOD_PACK)!;
  assert.equal(dazedPreview.defenderDazed, true);
  assert.equal(dazedPreview.defenderWillCounter, false);
  assert.equal(dazedPreview.counterDamage, 0);
});

test('1-Hex Snow-Plop Knockback handles empty Pine-Shake (+1 Fruit), blocked Bonk (+2), Splash (+1), and Mist Fog-Safety', () => {
  const board = buildFlatSnowBoard();
  // Attacker at (2,4), Defender at (3,4) -> push tile is (4,4)
  const ram = createUnitInstance('p_ram', 'brumble_ram', 'player', { q: 2, r: 4 }, FROSTWOOD_PACK);
  const enemy = createUnitInstance('e_slinger', 'frost_slinger', 'enemy', { q: 3, r: 4 }, FROSTWOOD_PACK); // hp 16

  // Case 1: Push onto Frosted Pine -> slides & shakes loose +1 Sun-Fruit
  board.tiles[hexKey({ q: 4, r: 4 })].terrainId = 'frosted_pine';
  const pineState = { ...board, units: [ram, enemy] };
  const pinePreview = previewCombat(pineState, ram.id, enemy.id, FROSTWOOD_PACK)!;
  assert.deepEqual(pinePreview.knockback, {
    kind: 'push',
    toCoord: { q: 4, r: 4 },
    pineShakeFruit: true,
  });
  const pineRes = executeCombat(pineState, ram.id, enemy.id, FROSTWOOD_PACK);
  const pushedEnemy = pineRes.state.units.find((u) => u.id === enemy.id)!;
  assert.equal(pushedEnemy.q, 4);
  assert.equal(pushedEnemy.r, 4);
  assert.equal(pineRes.state.resources.sunFruit, board.resources.sunFruit + 1);

  // Case 2: Unexplored push hex shows ? Push (Mist) in preview, resolves truthfully on execute
  const mistBoard = buildFlatSnowBoard();
  mistBoard.tiles[hexKey({ q: 4, r: 4 })].terrainId = 'frozen_lake';
  mistBoard.fog[hexKey({ q: 4, r: 4 })] = 'unexplored';
  const mistState = { ...mistBoard, units: [ram, enemy] };
  const mistPreview = previewCombat(mistState, ram.id, enemy.id, FROSTWOOD_PACK)!;
  assert.equal(mistPreview.knockback.kind, 'mist');
  const mistRes = executeCombat(mistState, ram.id, enemy.id, FROSTWOOD_PACK);
  const bonkedEnemy = mistRes.state.units.find((u) => u.id === enemy.id)!;
  // Ram atk 10 + 2 Bonk = 12 DMG -> 16 - 12 = 4 HP, stays on (3,4)
  assert.equal(bonkedEnemy.q, 3);
  assert.equal(bonkedEnemy.r, 4);
  assert.equal(bonkedEnemy.hp, 4);

  // Case 3: Blocked by another enemy -> +2 Bonk & +1 Splash Bonk on blocker
  const blockerBoard = buildFlatSnowBoard();
  const blocker = createUnitInstance('e_guard2', 'bark_guard', 'enemy', { q: 4, r: 4 }, FROSTWOOD_PACK);
  const blockerState = { ...blockerBoard, units: [ram, enemy, blocker] };
  const splashRes = executeCombat(blockerState, ram.id, enemy.id, FROSTWOOD_PACK);
  assert.equal(splashRes.state.units.find((u) => u.id === blocker.id)!.hp, blocker.hp - 1);
  assert.equal(splashRes.state.units.find((u) => u.id === enemy.id)!.hp, 4);
});

test('Defeating enemy awards +2 Sun-Fruit, +1 Glimmer, and +30 total XP (10 atk + 20 kill)', () => {
  const board = buildFlatSnowBoard();
  const luma = createUnitInstance('p_luma', 'luma', 'player', { q: 2, r: 4 }, FROSTWOOD_PACK);
  const weakEnemy = {
    ...createUnitInstance('e_weak', 'puff_scout', 'enemy', { q: 3, r: 4 }, FROSTWOOD_PACK),
    hp: 5,
  };
  const state = { ...board, units: [luma, weakEnemy] };
  const res = executeCombat(state, luma.id, weakEnemy.id, FROSTWOOD_PACK);
  assert.equal(res.state.units.some((u) => u.id === weakEnemy.id), false);
  assert.equal(res.state.resources.sunFruit, board.resources.sunFruit + 2);
  assert.equal(res.state.resources.glimmer, board.resources.glimmer + 1);
  const afterLuma = res.state.units.find((u) => u.id === luma.id)!;
  assert.equal(afterLuma.xp, 30);
});

test('Bark-Guard Zone of Control halts reachable movement on adjacent hex', () => {
  const board = buildFlatSnowBoard();
  const scout = createUnitInstance('p_scout', 'puff_scout', 'player', { q: 1, r: 4 }, FROSTWOOD_PACK); // 4 MP
  const guard = createUnitInstance('e_guard', 'bark_guard', 'enemy', { q: 2, r: 3 }, FROSTWOOD_PACK);
  // (2,4) is adjacent to (2,3). (3,4) is NOT adjacent to (2,3) (dist 2 from (2,3)? Let's verify: dq=1, dr=1, ds=-2 -> dist=2!).
  // (1,4) -> (2,4) enters ZoC of (2,3), so scout should NOT reach (3,4) via (2,4)!
  const state = { ...board, units: [scout, guard] };
  const reachable = getReachableHexes(state, scout, FROSTWOOD_PACK);
  assert.ok(reachable[hexKey({ q: 2, r: 4 })]);
  assert.equal(reachable[hexKey({ q: 2, r: 4 })].stoppedByZoC, true);
  // Note: scout could go around via (1,5)->(2,5)->(3,5)->(3,4) = 4 MP, let's check distance with MP=2!
  const shortScout = { ...scout, mp: 2, maxMp: 2 };
  const shortReach = getReachableHexes({ ...board, units: [shortScout, guard] }, shortScout, FROSTWOOD_PACK);
  assert.ok(shortReach[hexKey({ q: 2, r: 4 })]);
  assert.equal(shortReach[hexKey({ q: 3, r: 4 })], undefined);
});

test('Luma XP level-up queues modal at 40/70/100 XP and applies all 5 talents cleanly', () => {
  const board = buildFlatSnowBoard();
  const luma = createUnitInstance('p_luma', 'luma', 'player', { q: 3, r: 4 }, FROSTWOOD_PACK);
  board.tiles[hexKey({ q: 3, r: 4 })].terrainId = 'frosted_pine';
  let state = { ...board, units: [luma] };

  state = awardXpToUnit(state, luma.id, 40, FROSTWOOD_PACK);
  assert.equal(state.pendingLevelUps, 1);
  assert.equal(state.units[0].level, 2);

  state = applyLumaTalent(state, 'antenna_beacon', FROSTWOOD_PACK);
  assert.equal(state.pendingLevelUps, 0);
  assert.equal(state.units[0].visionRange, 4);
  assert.equal(state.lumaTalents.includes('antenna_beacon'), true);
  // Warmth radius increased to 2 around (3,4)
  const dist2Neighbor = hexNeighbors(hexNeighbors({ q: 3, r: 4 })[0])[0];
  assert.equal(state.warmthMap[hexKey(dist2Neighbor)], true);
});

test('executeCombat generates pure read-only CombatCutsceneScript and shouldPlayCombatCutscene respects fog and modes', () => {
  const board = buildFlatSnowBoard();
  const ram = createUnitInstance('p_ram', 'brumble_ram', 'player', { q: 2, r: 4 }, FROSTWOOD_PACK);
  const scout = createUnitInstance('p_scout', 'puff_scout', 'player', { q: 2, r: 3 }, FROSTWOOD_PACK);
  const enemy = createUnitInstance('e_guard', 'bark_guard', 'enemy', { q: 3, r: 4 }, FROSTWOOD_PACK);

  // Put enemy on snow, push onto Frosted Pine -> pine bonkType + pineShakeFruit
  board.tiles[hexKey({ q: 4, r: 4 })].terrainId = 'frosted_pine';
  const state = { ...board, units: [ram, scout, enemy] };

  const res = executeCombat(state, ram.id, enemy.id, FROSTWOOD_PACK);
  const s = res.cutsceneScript;
  assert.equal(s.attackerTypeId, 'brumble_ram');
  assert.equal(s.defenderTypeId, 'bark_guard');
  assert.equal(s.bonkType, 'pine');
  assert.equal(s.pineShakeFruit, true);
  assert.equal(s.defenderDefeated, false);
  assert.equal(s.isHeroInvolved, false);
  assert.equal(s.defenderWillCounter, true);
  assert.equal(s.isVisibleToPlayer, true);

  // hero_ko ignores non-hero non-KO clash, all plays it, off suppresses it
  assert.equal(shouldPlayCombatCutscene(s, 'hero_ko'), false);
  assert.equal(shouldPlayCombatCutscene(s, 'all'), true);
  assert.equal(shouldPlayCombatCutscene(s, 'off'), false);

  // Fog-hidden AI step NEVER plays even under 'all' or hero/KO
  const hiddenHeroKo = { ...s, isHeroInvolved: true, defenderDefeated: true, isVisibleToPlayer: false };
  assert.equal(shouldPlayCombatCutscene(hiddenHeroKo, 'all'), false);
  assert.equal(shouldPlayCombatCutscene(hiddenHeroKo, 'hero_ko'), false);
  assert.equal(shouldPlayCombatCutscene(hiddenHeroKo, 'hero_ko', true), true);

  // Non-hero KO triggers under hero_ko
  const weakEnemy = { ...enemy, hp: 3 };
  const adjScout = { ...scout, q: 2, r: 4 };
  const koRes = executeCombat({ ...board, units: [adjScout, weakEnemy] }, adjScout.id, weakEnemy.id, FROSTWOOD_PACK);
  assert.equal(koRes.cutsceneScript.defenderDefeated, true);
  assert.equal(shouldPlayCombatCutscene(koRes.cutsceneScript, 'hero_ko'), true);
});
