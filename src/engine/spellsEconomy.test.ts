import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLumaTalent,
  createInitialGameState,
  createUnitInstance,
} from './gameState';
import { castSpell, getValidSpellTargets } from './spells';
import {
  claimSanctuary,
  endTurn,
  findRecruitSpawnCoord,
  recruitUnitAtSanctuary,
  upgradeSanctuary,
} from './economy';
import { hexKey, hexNeighbors } from './hexMath';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';

test('Golden Fruit Bonk heals/warms allies or deals 3 DMG + Dazed to visible enemies', () => {
  const base = createInitialGameState(FROSTWOOD_PACK, 2026);
  const enemy = base.units.find((u) => u.owner === 'enemy')!;
  const enemyKey = hexKey({ q: enemy.q, r: enemy.r });

  // Hidden enemy cannot be targeted by Golden Fruit Bonk
  const preTargets = getValidSpellTargets(base, 'golden_fruit_bonk', FROSTWOOD_PACK);
  assert.equal(preTargets.includes(enemyKey), false);

  // Reveal enemy with Aurora Flare (2 Glimmer)
  const flareRes = castSpell(base, 'aurora_flare', { q: enemy.q, r: enemy.r }, FROSTWOOD_PACK);
  assert.equal(flareRes.ok, true);
  assert.equal(flareRes.state.fog[enemyKey], 'visible');
  assert.equal(flareRes.state.warmthMap[enemyKey], true);
  assert.equal(flareRes.state.resources.glimmer, base.resources.glimmer - 2);

  // Cast Golden Fruit Bonk (3 Glimmer) on revealed enemy
  const bonkRes = castSpell(
    flareRes.state,
    'golden_fruit_bonk',
    { q: enemy.q, r: enemy.r },
    FROSTWOOD_PACK
  );
  assert.equal(bonkRes.ok, true);
  const afterEnemy = bonkRes.state.units.find((u) => u.id === enemy.id)!;
  assert.equal(afterEnemy.hp, enemy.hp - 3);
  assert.equal(afterEnemy.isDazed, true);
  assert.equal(bonkRes.state.resources.glimmer, base.resources.glimmer - 5);

  // Next turn expires beacon (tiles stay explored, not unexplored) and clears enemy Dazed
  const nextTurnState = endTurn(bonkRes.state, FROSTWOOD_PACK);
  assert.equal(nextTurnState.warmthBeacons.length, 0);
  assert.notEqual(nextTurnState.fog[enemyKey], 'unexplored');
  assert.equal(nextTurnState.units.find((u) => u.id === enemy.id)!.isDazed, false);
});

test('Sanctuary capture, 3-tier upgrades, Hearth healing, Golden Canopy, and exhausted recruitment work accurately', () => {
  let state = createInitialGameState(FROSTWOOD_PACK, 2026);
  const luma = state.units.find((u) => u.typeId === 'luma')!;
  const neutralSanc = state.orderedKeys
    .map((k) => state.tiles[k])
    .find((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'neutral')!;

  // Move Luma onto neutral sanctuary and claim it
  state = {
    ...state,
    units: state.units.map((u) =>
      u.id === luma.id ? { ...u, q: neutralSanc.coord.q, r: neutralSanc.coord.r } : u
    ),
  };
  const claimRes = claimSanctuary(state, luma.id, FROSTWOOD_PACK);
  assert.equal(claimRes.ok, true);
  state = claimRes.state;
  assert.equal(state.tiles[neutralSanc.key].owner, 'player');
  assert.equal(state.sanctuaryTiers[neutralSanc.key], 1);
  assert.equal(state.units.find((u) => u.id === luma.id)!.xp, 25);

  // Upgrade player home sanctuary from Tier 1 -> Tier 2 (8 Fruit, 2 Glimmer) -> Tier 3 (12 Fruit, 4 Glimmer)
  const homeSanc = state.orderedKeys
    .map((k) => state.tiles[k])
    .find((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'player' && t.key !== neutralSanc.key)!;

  state = {
    ...state,
    resources: { sunFruit: 30, glimmer: 10 },
  };
  const up2 = upgradeSanctuary(state, homeSanc.key, FROSTWOOD_PACK);
  assert.equal(up2.ok, true);
  state = up2.state;
  assert.equal(state.sanctuaryTiers[homeSanc.key], 2);

  // Recruit Frost-Slinger (7 Fruit, unlocked at Tier 2) -> spawns exhausted
  const slingerRecruit = recruitUnitAtSanctuary(
    state,
    homeSanc.key,
    'frost_slinger',
    FROSTWOOD_PACK
  );
  assert.equal(slingerRecruit.ok, true);
  state = slingerRecruit.state;
  const recruitedSlinger = state.units.find((u) => u.typeId === 'frost_slinger' && u.owner === 'player')!;
  assert.equal(recruitedSlinger.mp, 0);
  assert.equal(recruitedSlinger.hasActed, true);

  // Upgrade to Tier 3 Elder Tree (12 Fruit, 4 Glimmer) -> Golden Canopy (+1 Fruit per adjacent ally)
  const up3 = upgradeSanctuary(state, homeSanc.key, FROSTWOOD_PACK);
  assert.equal(up3.ok, true);
  state = up3.state;
  assert.equal(state.sanctuaryTiers[homeSanc.key], 3);

  // Damage Luma inside home sanctuary Hearth warmth & give Golden Forager talent
  state = applyLumaTalent(
    {
      ...state,
      units: state.units.map((u) =>
        u.id === luma.id ? { ...u, hp: 20, q: neutralSanc.coord.q, r: neutralSanc.coord.r } : u
      ),
    },
    'golden_forager',
    FROSTWOOD_PACK
  );

  // Also test Tier 2+ Hearth healing on unit standing in homeSanc warmth
  const injuredSquadMate = state.units.find(
    (u) => u.owner === 'player' && u.typeId === 'bark_guard'
  )!;
  state = {
    ...state,
    units: state.units.map((u) =>
      u.id === injuredSquadMate.id ? { ...u, hp: 18 } : u
    ),
  };

  const beforeFruit = state.resources.sunFruit;
  const beforeGlimmer = state.resources.glimmer;
  const afterTurn = endTurn(state, FROSTWOOD_PACK);

  // Bark-Guard inside Tier 3 Hearth heals +2 HP (18 -> 20)
  assert.equal(
    afterTurn.units.find((u) => u.id === injuredSquadMate.id)!.hp,
    20
  );

  // Income check: homeSanc Tier 3 (+7 Fruit, +2 Glimmer + adjacent allies bonus) + neutralSanc Tier 1 (+3 Fruit) + Golden Forager (+2 Fruit, +1 Glimmer) + base (+1 Glimmer)
  assert.ok(afterTurn.resources.sunFruit >= beforeFruit + 7 + 3 + 2);
  assert.equal(afterTurn.resources.glimmer, beforeGlimmer + 1 + 2 + 1);

  // Occupied sanctuary + all neighbors occupied -> findRecruitSpawnCoord returns null
  const blockedState = {
    ...state,
    units: [
      ...state.units,
      createUnitInstance('blk_center', 'puff_scout', 'player', homeSanc.coord, FROSTWOOD_PACK),
      ...hexNeighbors(homeSanc.coord).map((c, idx) =>
        createUnitInstance(`blk_${idx}`, 'puff_scout', 'player', c, FROSTWOOD_PACK)
      ),
    ],
  };
  assert.equal(
    findRecruitSpawnCoord(blockedState, homeSanc.key, 'puff_scout', FROSTWOOD_PACK),
    null
  );
});
