import test from 'node:test';
import assert from 'node:assert/strict';
import {
  awardXpToUnit,
  createInitialGameState,
  createUnitInstance,
} from './gameState';
import { executeCombat } from './combat';
import { claimSanctuary, endTurn, upgradeSanctuary } from './economy';
import { hexKey } from './hexMath';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';

test('Luma defeat with >= 1 owned Sanctuary triggers 2-turn recovery and respawns at 50% HP on highest-tier Sanctuary', () => {
  let state = createInitialGameState(FROSTWOOD_PACK, 2026, 'normal');
  const homeSanc = state.orderedKeys
    .map((k) => state.tiles[k])
    .find((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'player')!;

  // Upgrade player home sanctuary to Tier 2 so it is prioritized
  state = {
    ...state,
    resources: { sunFruit: 20, glimmer: 10 },
  };
  state = upgradeSanctuary(state, homeSanc.key, FROSTWOOD_PACK).state;

  // Give Luma 40 XP & Lv 2 and place adjacent to a strong attacker at 1 HP
  const luma = state.units.find((u) => u.typeId === 'luma')!;
  state = awardXpToUnit(state, luma.id, 40, FROSTWOOD_PACK);
  const attacker = createUnitInstance(
    'e_killer',
    'brumble_ram',
    'enemy',
    { q: homeSanc.coord.q, r: homeSanc.coord.r },
    FROSTWOOD_PACK
  );
  state = {
    ...state,
    units: [
      ...state.units.map((u) =>
        u.id === luma.id
          ? { ...u, hp: 1, q: homeSanc.coord.q + 1, r: homeSanc.coord.r }
          : u
      ),
      attacker,
    ],
  };

  const afterKill = executeCombat(state, attacker.id, luma.id, FROSTWOOD_PACK).state;
  assert.equal(afterKill.matchOutcome, 'ongoing');
  assert.equal(afterKill.lumaRespawnTurns, 2);
  assert.ok(afterKill.fallenLumaBackup);
  assert.equal(afterKill.fallenLumaBackup?.level, 2);
  assert.equal(
    afterKill.units.some((u) => u.owner === 'player' && u.typeId === 'luma'),
    false
  );

  // End Turn 1 -> lumaRespawnTurns becomes 1
  const turn2 = endTurn(afterKill, FROSTWOOD_PACK);
  assert.equal(turn2.lumaRespawnTurns, 1);
  assert.equal(
    turn2.units.some((u) => u.owner === 'player' && u.typeId === 'luma'),
    false
  );

  // End Turn 2 -> Luma respawns at 50% Max HP (14) with preserved level & XP!
  const turn3 = endTurn(turn2, FROSTWOOD_PACK);
  assert.equal(turn3.lumaRespawnTurns, 0);
  assert.equal(turn3.fallenLumaBackup, null);
  const respawned = turn3.units.find(
    (u) => u.owner === 'player' && u.typeId === 'luma'
  )!;
  assert.ok(respawned);
  assert.equal(respawned.hp, 14);
  assert.equal(respawned.level, 2);
  assert.equal(respawned.xp, 40);
});

test('Victory triggers immediately when Rival has 0 Sanctuaries and 0 units, and Defeat triggers when player loses last Sanctuary + Luma', () => {
  let state = createInitialGameState(FROSTWOOD_PACK, 2026, 'normal');

  // Victory by claiming Rival sanctuary with no rival units remaining
  const rivalSanc = state.orderedKeys
    .map((k) => state.tiles[k])
    .find((t) => t.terrainId === 'sunfruit_sanctuary' && t.owner === 'rival')!;
  const scout = state.units.find((u) => u.typeId === 'puff_scout')!;

  const vicSetup = {
    ...state,
    units: [
      { ...scout, q: rivalSanc.coord.q, r: rivalSanc.coord.r, hasActed: false },
    ],
  };
  const vicResult = claimSanctuary(vicSetup, scout.id, FROSTWOOD_PACK);
  assert.equal(vicResult.ok, true);
  assert.equal(vicResult.state.matchOutcome, 'victory');
  assert.equal(vicResult.state.mode, 'match_end');

  // Defeat when player has 0 sanctuaries and Luma is defeated
  const tilesNoPlayerSanc = { ...state.tiles };
  for (const k of state.orderedKeys) {
    if (tilesNoPlayerSanc[k].owner === 'player') {
      tilesNoPlayerSanc[k] = { ...tilesNoPlayerSanc[k], owner: 'rival' };
    }
  }
  const luma = state.units.find((u) => u.typeId === 'luma')!;
  const killer = state.units.find((u) => u.owner === 'enemy')!;
  const defeatSetup = {
    ...state,
    tiles: tilesNoPlayerSanc,
    units: [
      { ...luma, hp: 1, q: 4, r: 4 },
      { ...killer, q: 3, r: 4 },
    ],
    fog: {
      ...state.fog,
      [hexKey({ q: 4, r: 4 })]: 'visible' as const,
      [hexKey({ q: 3, r: 4 })]: 'visible' as const,
    },
  };
  const defResult = executeCombat(defeatSetup, killer.id, luma.id, FROSTWOOD_PACK);
  assert.equal(defResult.state.matchOutcome, 'defeat');
  assert.equal(defResult.state.mode, 'match_end');
});
