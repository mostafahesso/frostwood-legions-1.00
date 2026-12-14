import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialGameState,
  isPassableNonLakeTile,
  recomputeFog,
  recomputeWarmthMap,
} from './gameState';
import { endTurn } from './economy';
import {
  executeMoveStepByStep,
  findPath,
  getReachableHexes,
  getStepCost,
} from './movement';
import { hexDistance, hexKey, hexNeighbors } from './hexMath';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';

test('createInitialGameState guarantees safe interior sanctuary, squad, and distant hidden enemies', () => {
  const state = createInitialGameState(FROSTWOOD_PACK, 2026);

  // Pure JSON serializable check
  const roundTrip = JSON.parse(JSON.stringify(state));
  assert.equal(roundTrip.turn, 1);

  const playerHome = state.orderedKeys
    .map((k) => state.tiles[k])
    .find(
      (t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'player'
    )!;
  assert.ok(playerHome);

  // Interior sanctuary has all 6 neighbors on the 12x12 grid and >= 3 passable non-lake neighbors
  const neighbors = hexNeighbors(playerHome.coord).filter((n) =>
    Boolean(state.tiles[hexKey(n)])
  );
  assert.equal(neighbors.length, 6);
  const passableNeighbors = neighbors.filter((n) =>
    isPassableNonLakeTile(state.tiles[hexKey(n)], FROSTWOOD_PACK)
  );
  assert.ok(passableNeighbors.length >= 3);

  const playerUnits = state.units.filter((u) => u.owner === 'player');
  assert.equal(playerUnits.length, 3);
  assert.ok(playerUnits.some((u) => u.typeId === 'luma' && u.visionRange === 3));
  assert.ok(playerUnits.some((u) => u.typeId === 'puff_scout' && u.visionRange === 3));
  assert.ok(playerUnits.some((u) => u.typeId === 'bark_guard' && u.visionRange === 2));

  for (const u of playerUnits) {
    assert.equal(hexDistance({ q: u.q, r: u.r }, playerHome.coord), 1);
  }

  const neutralSanctuaries = state.orderedKeys
    .map((k) => state.tiles[k])
    .filter((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'neutral');
  assert.ok(neutralSanctuaries.length >= 2);

  const enemyUnits = state.units.filter((u) => u.owner === 'enemy');
  assert.ok(enemyUnits.length >= 2 && enemyUnits.length <= 4);
  for (const e of enemyUnits) {
    assert.ok(hexDistance({ q: e.q, r: e.r }, playerHome.coord) >= 6);
    assert.equal(state.fog[hexKey({ q: e.q, r: e.r })], 'unexplored');
  }
});

test('Warmth aura vs Chill penalty applies +1 MP outside warmth except Puff-Scout', () => {
  const state = createInitialGameState(FROSTWOOD_PACK, 2026);
  const luma = state.units.find((u) => u.typeId === 'luma')!;
  const scout = state.units.find((u) => u.typeId === 'puff_scout')!;

  const coldSnowKey = state.orderedKeys.find(
    (k) => !state.warmthMap[k] && state.tiles[k].terrainId === 'snow'
  )!;
  const coldSnowTile = state.tiles[coldSnowKey];

  const warmSnowKey = state.orderedKeys.find(
    (k) => state.warmthMap[k] && state.tiles[k].terrainId === 'snow'
  )!;
  const warmSnowTile = state.tiles[warmSnowKey];

  const lumaWarm = getStepCost(luma, warmSnowTile, state.warmthMap, FROSTWOOD_PACK);
  assert.equal(lumaWarm.cost, 1);
  assert.equal(lumaWarm.isChilled, false);

  const lumaCold = getStepCost(luma, coldSnowTile, state.warmthMap, FROSTWOOD_PACK);
  assert.equal(lumaCold.cost, 2);
  assert.equal(lumaCold.isChilled, true);

  // Puff-Scout is immune to Chill
  const scoutCold = getStepCost(scout, coldSnowTile, state.warmthMap, FROSTWOOD_PACK);
  assert.equal(scoutCold.cost, 1);
  assert.equal(scoutCold.isChilled, false);
});

test('Allied pass-through allows traversing friendly tile but forbids stopping on it', () => {
  const state = createInitialGameState(FROSTWOOD_PACK, 2026);
  const luma = state.units.find((u) => u.typeId === 'luma')!;
  const scout = state.units.find((u) => u.typeId === 'puff_scout')!;

  const reachable = getReachableHexes(state, luma, FROSTWOOD_PACK);
  const scoutKey = hexKey({ q: scout.q, r: scout.r });

  // Luma cannot stop on Scout's tile
  assert.equal(reachable[scoutKey], undefined);

  // Place Scout directly between Luma and an open neighbor to verify pass-through
  const neighbors = hexNeighbors({ q: luma.q, r: luma.r }).filter(
    (n) => state.tiles[hexKey(n)] && state.tiles[hexKey(n)].terrainId === 'snow'
  );
  if (neighbors.length > 0) {
    const blockerCoord = neighbors[0];
    const beyond = hexNeighbors(blockerCoord).find(
      (n) =>
        state.tiles[hexKey(n)] &&
        state.tiles[hexKey(n)].terrainId === 'snow' &&
        hexDistance(n, { q: luma.q, r: luma.r }) === 2
    );
    if (beyond) {
      const modUnits = state.units.map((u) =>
        u.id === scout.id ? { ...u, q: blockerCoord.q, r: blockerCoord.r } : u
      );
      const modState = {
        ...state,
        units: modUnits,
        warmthMap: recomputeWarmthMap(state.tiles, state.orderedKeys, modUnits),
      };
      const modReachable = getReachableHexes(modState, luma, FROSTWOOD_PACK);
      assert.equal(modReachable[hexKey(blockerCoord)], undefined);
      assert.ok(modReachable[hexKey(beyond)]);
    }
  }
});

test('Fog-honest pathfinding ignores hidden enemies and Bump-Stop halts with MP refund', () => {
  const state = createInitialGameState(FROSTWOOD_PACK, 2026);
  const scout = state.units.find((u) => u.typeId === 'puff_scout')!;

  // Find a straight 3-step snow/open line from scout, and hide an enemy on step 2 in unexplored fog
  const start = { q: scout.q, r: scout.r };
  const step1 = hexNeighbors(start).find(
    (n) =>
      state.tiles[hexKey(n)] &&
      isPassableNonLakeTile(state.tiles[hexKey(n)], FROSTWOOD_PACK) &&
      !state.units.some((u) => u.q === n.q && u.r === n.r)
  )!;
  const dq = step1.q - start.q;
  const dr = step1.r - start.r;
  const step2 = { q: step1.q + dq, r: step1.r + dr };
  const step2Key = hexKey(step2);

  // Force step1 and step2 to snow and put a hidden enemy at step2 with fog[step2] = 'unexplored'
  const modTiles = {
    ...state.tiles,
    [hexKey(step1)]: { ...state.tiles[hexKey(step1)], terrainId: 'snow' },
    [step2Key]: { ...state.tiles[step2Key], terrainId: 'snow' },
  };
  const modFog = { ...state.fog, [step2Key]: 'unexplored' as const };
  const hiddenEnemy = {
    ...state.units.find((u) => u.owner === 'enemy' && u.typeId === 'frost_slinger')!,
    q: step2.q,
    r: step2.r,
  };
  const modUnits = state.units.map((u) =>
    u.id === hiddenEnemy.id ? hiddenEnemy : u
  );

  const testState = {
    ...state,
    tiles: modTiles,
    fog: modFog,
    units: modUnits,
  };

  // Honest pathfinding allows targeting step2 (since it is unexplored!)
  const preview = findPath(testState, scout, step2, FROSTWOOD_PACK);
  assert.ok(preview);

  // Executing step-by-step halts on step1 (Bump-Stop!), refunds MP for skipped step2, and marks Spotted!
  const result = executeMoveStepByStep(
    testState,
    scout.id,
    preview.path,
    FROSTWOOD_PACK
  );
  assert.equal(result.bumped, true);
  assert.ok(result.spottedEvent);
  assert.equal(result.spottedEvent?.text, 'Spotted!');

  const movedScout = result.state.units.find((u) => u.id === scout.id)!;
  assert.equal(movedScout.q, step1.q);
  assert.equal(movedScout.r, step1.r);
  // Scout started with 4 MP, spent 1 MP to enter step1, skipped step2 -> 3 MP left
  assert.equal(movedScout.mp, scout.mp - 1);
  // Enemy hex is now revealed as visible
  assert.equal(result.state.fog[step2Key], 'visible');
});

test('endTurn resets MP, increments turn, and awards passive income (+3 SF per sanctuary, +1 Glimmer)', () => {
  const state = createInitialGameState(FROSTWOOD_PACK, 2026);
  const drained = {
    ...state,
    units: state.units.map((u) =>
      u.owner === 'player' ? { ...u, mp: 0, hasActed: true } : u
    ),
  };

  const next = endTurn(drained);
  assert.equal(next.turn, 2);
  assert.equal(next.resources.sunFruit, state.resources.sunFruit + 3);
  assert.equal(next.resources.glimmer, state.resources.glimmer + 1);

  for (const u of next.units) {
    if (u.owner === 'player') {
      assert.equal(u.mp, u.maxMp);
      assert.equal(u.hasActed, false);
    }
  }
});

test('recomputeFog downgrades previously visible tiles to explored and never back to unexplored', () => {
  const state = createInitialGameState(FROSTWOOD_PACK, 2026);
  const luma = state.units.find((u) => u.typeId === 'luma')!;
  const farTileKey = state.orderedKeys.find(
    (k) => state.fog[k] === 'visible' && hexDistance(state.tiles[k].coord, { q: luma.q, r: luma.r }) === 3
  );
  assert.ok(farTileKey);

  // Move all player units far away so farTileKey is out of visionRange
  const relocatedUnits = state.units.map((u) =>
    u.owner === 'player' ? { ...u, q: 0, r: 0 } : u
  );
  const nextFog = recomputeFog(
    state.tiles,
    state.orderedKeys,
    relocatedUnits,
    state.fog
  );
  assert.equal(nextFog[farTileKey], 'explored');
});
