import { type GameState, enterMode } from './gameState';
import type { CinemaMode } from './combat';

const DB_NAME = 'frostwood_legions_db';
const DB_VERSION = 1;
const STORE_NAME = 'matches';
const ACTIVE_KEY = 'active';
const FALLBACK_MATCH_KEY = 'frostwood_legions_active_v1';
const MUTE_STORAGE_KEY = 'frostwood_audio_muted_v1';
const CINEMA_MODE_STORAGE_KEY = 'frostwood_cinema_mode_v1';

export interface SavedMatchPayload {
  schemaVersion: 1;
  savedAt: number;
  state: GameState;
}

export function sanitizeStateForSave(state: GameState): GameState {
  const transient =
    state.mode === 'unit_selected' ||
    state.mode === 'spell_targeting' ||
    state.mode === 'sanctuary_drawer' ||
    state.mode === 'enemy_turn' ||
    state.mode === 'title';

  const nextMode =
    state.pendingLevelUps > 0
      ? 'level_up_modal'
      : transient
      ? 'idle'
      : state.mode;

  return {
    ...enterMode(state, nextMode),
    floatingPopups: [],
  };
}

export function isValidSavedPayload(raw: unknown): raw is SavedMatchPayload {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<SavedMatchPayload>;
  if (candidate.schemaVersion !== 1 || typeof candidate.savedAt !== 'number') {
    return false;
  }
  const s = candidate.state as Partial<GameState> | undefined;
  if (!s || typeof s !== 'object') return false;
  if (
    typeof s.worldId !== 'string' ||
    typeof s.difficulty !== 'string' ||
    typeof s.turn !== 'number' ||
    s.turn < 1 ||
    s.matchOutcome !== 'ongoing' ||
    !s.tiles ||
    !Array.isArray(s.orderedKeys) ||
    !Array.isArray(s.units) ||
    !s.fog ||
    !s.warmthMap ||
    !s.rivalWarmthMap ||
    !s.resources ||
    !s.enemyResources
  ) {
    return false;
  }
  return true;
}

function openMatchesDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeLocalFallback(payload: SavedMatchPayload): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FALLBACK_MATCH_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readLocalFallback(): SavedMatchPayload | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(FALLBACK_MATCH_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (isValidSavedPayload(parsed)) return parsed;
      window.localStorage.removeItem(FALLBACK_MATCH_KEY);
    }
  } catch {
    return null;
  }
  return null;
}

function clearLocalFallback(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(FALLBACK_MATCH_KEY);
    }
  } catch {
    // Ignore
  }
}

export async function saveMatch(state: GameState): Promise<void> {
  if (state.matchOutcome !== 'ongoing') {
    await clearSavedMatch();
    return;
  }

  const payload: SavedMatchPayload = {
    schemaVersion: 1,
    savedAt: Date.now(),
    state: sanitizeStateForSave(state),
  };

  writeLocalFallback(payload);

  const db = await openMatchesDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload, ACTIVE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadMatch(): Promise<SavedMatchPayload | null> {
  const db = await openMatchesDb();
  if (db) {
    const idbPayload = await new Promise<unknown>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
        req.onsuccess = () => {
          db.close();
          resolve(req.result);
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });

    if (idbPayload !== undefined && idbPayload !== null) {
      if (isValidSavedPayload(idbPayload)) {
        return idbPayload;
      }
      await clearSavedMatch();
      return null;
    }
  }

  return readLocalFallback();
}

export async function clearSavedMatch(): Promise<void> {
  clearLocalFallback();
  const db = await openMatchesDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function getMutePreference(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    }
  } catch {
    // Ignore
  }
  return false;
}

export function setMutePreference(muted: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    }
  } catch {
    // Ignore
  }
}

export function getCinemaModePreference(): CinemaMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(CINEMA_MODE_STORAGE_KEY);
      if (raw === 'hero_ko' || raw === 'all' || raw === 'off') {
        return raw;
      }
    }
  } catch {
    // Ignore
  }
  return 'hero_ko';
}

export function setCinemaModePreference(mode: CinemaMode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CINEMA_MODE_STORAGE_KEY, mode);
    }
  } catch {
    // Ignore
  }
}
