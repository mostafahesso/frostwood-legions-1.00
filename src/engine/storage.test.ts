import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGameState } from './gameState';
import {
  clearSavedMatch,
  getCinemaModePreference,
  isValidSavedPayload,
  loadMatch,
  sanitizeStateForSave,
  saveMatch,
  setCinemaModePreference,
} from './storage';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mockLocalStorage,
  };
  return store;
}

test('sanitizeStateForSave normalizes transient targeting/enemy modes cleanly', () => {
  const base = createInitialGameState(FROSTWOOD_PACK, 2026, 'hard');
  const transient = {
    ...base,
    mode: 'spell_targeting' as const,
    activeSpellId: 'aurora_flare',
    floatingPopups: [{ id: 1, q: 0, r: 0, text: 'Test', tone: 'xp' as const }],
  };
  const sanitized = sanitizeStateForSave(transient);
  assert.equal(sanitized.mode, 'idle');
  assert.equal(sanitized.activeSpellId, null);
  assert.equal(sanitized.floatingPopups.length, 0);

  const lvlState = { ...base, mode: 'enemy_turn' as const, pendingLevelUps: 1 };
  assert.equal(sanitizeStateForSave(lvlState).mode, 'level_up_modal');
});

test('saveMatch, loadMatch, and clearSavedMatch round-trip and reject corrupt payloads', async () => {
  const store = installMockLocalStorage();
  const state = createInitialGameState(FROSTWOOD_PACK, 2026, 'easy');

  await saveMatch(state);
  const loaded = await loadMatch();
  assert.ok(loaded);
  assert.equal(loaded?.schemaVersion, 1);
  assert.equal(loaded?.state.difficulty, 'easy');
  assert.equal(loaded?.state.mode, 'idle');

  // Corrupt payload is safely discarded
  store.set('frostwood_legions_active_v1', '{"schemaVersion":99,"bad":true}');
  const corruptLoaded = await loadMatch();
  assert.equal(corruptLoaded, null);
  assert.equal(isValidSavedPayload({ schemaVersion: 1, savedAt: 1, state: null }), false);

  await saveMatch(state);
  await clearSavedMatch();
  assert.equal(await loadMatch(), null);
});

test('CinemaMode preference defaults to hero_ko and persists valid modes', () => {
  const store = installMockLocalStorage();
  assert.equal(getCinemaModePreference(), 'hero_ko');
  setCinemaModePreference('all');
  assert.equal(getCinemaModePreference(), 'all');
  setCinemaModePreference('off');
  assert.equal(getCinemaModePreference(), 'off');

  // Invalid stored string falls back safely to hero_ko
  store.set('frostwood_cinema_mode_v1', 'bogus');
  assert.equal(getCinemaModePreference(), 'hero_ko');
});
