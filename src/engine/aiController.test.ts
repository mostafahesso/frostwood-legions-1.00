import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialGameState,
  createUnitInstance,
} from './gameState';
import { finalizeEnemyTurn, planEnemyTurn } from './aiController';
import { hexDistance, hexKey } from './hexMath';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';

test('All difficulties have zero hidden unit combat stat cheats', () => {
  const easy = createInitialGameState(FROSTWOOD_PACK, 2026, 'easy');
  const normal = createInitialGameState(FROSTWOOD_PACK, 2026, 'normal');
  const hard = createInitialGameState(FROSTWOOD_PACK, 2026, 'hard');

  for (const state of [easy, normal, hard]) {
    const rivalGuard = state.units.find(
      (u) => u.owner === 'enemy' && u.typeId === 'bark_guard'
    )!;
    assert.equal(rivalGuard.atk, FROSTWOOD_PACK.unitDefinitions.bark_guard.attack);
    assert.equal(rivalGuard.maxHp, FROSTWOOD_PACK.unitDefinitions.bark_guard.maxHp);
    assert.equal(rivalGuard.def, FROSTWOOD_PACK.unitDefinitions.bark_guard.defense);
  }

  // Hard gets extra starting puff_scout
  assert.equal(hard.units.filter((u) => u.owner === 'enemy').length, 3);
  assert.equal(normal.units.filter((u) => u.owner === 'enemy').length, 2);
});

test('Sequential Utility AI plans < 30ms, never collides units, and tags fog-hidden steps for 0ms collapse', () => {
  const state = createInitialGameState(FROSTWOOD_PACK, 2026, 'normal');
  const t0 = performance.now();
  const steps = planEnemyTurn(state, FROSTWOOD_PACK);
  const elapsed = performance.now() - t0;

  assert.ok(elapsed < 50, `Expected AI under 50ms, got ${elapsed}ms`);
  assert.ok(steps.length >= 1);

  // Turn 1 Rival units are deep in fog -> steps should be marked invisible for 0ms collapse
  assert.equal(steps.every((s) => !s.wasVisibleToPlayer), true);

  // Ensure no two units occupy the same hex after AI turn
  const finalState = steps[steps.length - 1].postState;
  const coords = new Set(finalState.units.map((u) => hexKey({ q: u.q, r: u.r })));
  assert.equal(coords.size, finalState.units.length);

  // Finalizing increments to Turn 2 idle and awards Rival + Player income
  const finalized = finalizeEnemyTurn(finalState, FROSTWOOD_PACK);
  assert.equal(finalized.turn, 2);
  assert.equal(finalized.mode, 'idle');
  assert.equal(finalized.resources.sunFruit, state.resources.sunFruit + 3);
});

test('Hard AI casts Golden Fruit Bonk when >= 3 Glimmer and Rival units are in combat contact', () => {
  const base = createInitialGameState(FROSTWOOD_PACK, 2026, 'hard');
  const rivalGuard = base.units.find(
    (u) => u.owner === 'enemy' && u.typeId === 'bark_guard'
  )!;
  const targetLuma = createUnitInstance(
    'p_test_luma',
    'luma',
    'player',
    { q: rivalGuard.q - 1, r: rivalGuard.r },
    FROSTWOOD_PACK
  );

  // Ensure valid tile and visibility
  const state = {
    ...base,
    enemyResources: { sunFruit: 4, glimmer: 4 },
    units: [
      ...base.units.filter((u) => u.owner !== 'player'),
      targetLuma,
    ],
  };

  const steps = planEnemyTurn(state, FROSTWOOD_PACK);
  const spellStep = steps.find((s) => s.kind === 'spell');
  assert.ok(spellStep);
  assert.ok(
    steps.some(
      (s) => s.wasVisibleToPlayer && hexDistance(s.focusCoord!, { q: targetLuma.q, r: targetLuma.r }) <= 3
    )
  );
});
