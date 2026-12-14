import {
  type AxialCoord,
  type HexTile,
  hexEquals,
  hexKey,
  hexNeighbors,
} from './hexMath';
import {
  type GameState,
  type MovePreview,
  type SpottedEvent,
  type UnitInstance,
  canUnitEnterTerrain,
  computeWarmthMapForOwner,
  getUnitAtCoord,
  recomputeFog,
} from './gameState';
import type { WorldPack } from '../worlds/types';

export interface ReachableHexInfo {
  coord: AxialCoord;
  key: string;
  cost: number;
  chillPenaltySteps: number;
  path: AxialCoord[];
  stoppedByZoC: boolean;
}

export interface MoveExecutionResult {
  state: GameState;
  traversedPath: AxialCoord[];
  bumped: boolean;
  haltedByZoC: boolean;
  spottedEvent: SpottedEvent | null;
}

/**
 * Checks whether `coord` is adjacent to a currently VISIBLE enemy Bark-Guard (Zone of Control).
 * Fog-honest: hidden Bark-Guards in unexplored/explored fog do NOT project ZoC until revealed.
 */
export function isInVisibleBarkGuardZoC(
  coord: AxialCoord,
  moverOwner: UnitInstance['owner'],
  units: UnitInstance[],
  fog: Record<string, 'unexplored' | 'explored' | 'visible'>
): boolean {
  for (const neighbor of hexNeighbors(coord)) {
    const nKey = hexKey(neighbor);
    if (moverOwner === 'player' && fog[nKey] !== 'visible') continue;
    const occupant = getUnitAtCoord(units, neighbor.q, neighbor.r);
    if (
      occupant &&
      occupant.owner !== moverOwner &&
      occupant.typeId === 'bark_guard'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Calculates single-step MP cost & whether a +1 Chill penalty applies:
 * Outside warmed hexes, snow and frosted_pine incur +1 Chill unless unit has 'scout' tag
 * or is warmed by spell.
 */
export function getStepCost(
  unit: UnitInstance,
  toTile: HexTile,
  warmthMap: Record<string, boolean>,
  pack: WorldPack,
  turn: number = 1
): { cost: number; isChilled: boolean } {
  const unitDef = pack.unitDefinitions[unit.typeId];
  const terrain = pack.terrains[toTile.terrainId];
  if (!unitDef || !terrain) {
    return { cost: Infinity, isChilled: false };
  }

  const isScout = unitDef.tags.includes('scout');
  const isSpellWarmed = (unit.warmedUntilTurn ?? 0) > turn;
  const isWarm = Boolean(warmthMap[toTile.key]) || isSpellWarmed;
  const chillsHere =
    !isWarm &&
    !isScout &&
    (toTile.terrainId === 'snow' || toTile.terrainId === 'frosted_pine');

  const chillBonus = chillsHere ? 1 : 0;
  return {
    cost: Math.max(1, terrain.moveCost) + chillBonus,
    isChilled: chillsHere,
  };
}

/**
 * Computes all reachable destination hexes for a unit using Dijkstra:
 * - Allied pass-through: can traverse friendly units, cannot stop on any occupied tile
 * - Fog-honest: only currently 'visible' enemy/neutral units block pathfinding
 * - Bark-Guard ZoC: stepping onto a hex adjacent to a visible enemy Bark-Guard immediately stops movement there
 */
export function getReachableHexes(
  state: GameState,
  unit: UnitInstance,
  pack: WorldPack
): Record<string, ReachableHexInfo> {
  const result: Record<string, ReachableHexInfo> = {};
  if (unit.mp <= 0) return result;

  const startCoord: AxialCoord = { q: unit.q, r: unit.r };
  const startKey = hexKey(startCoord);

  const bestCost: Record<string, number> = { [startKey]: 0 };
  const queue: Array<{
    coord: AxialCoord;
    cost: number;
    chillSteps: number;
    path: AxialCoord[];
  }> = [{ coord: startCoord, cost: 0, chillSteps: 0, path: [] }];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;
    const currKey = hexKey(current.coord);

    if (current.cost > (bestCost[currKey] ?? Infinity)) continue;

    // Bark-Guard ZoC: once a unit steps onto a hex adjacent to a visible enemy Bark-Guard,
    // it cannot continue moving past that hex this turn.
    if (
      current.cost > 0 &&
      isInVisibleBarkGuardZoC(current.coord, unit.owner, state.units, state.fog)
    ) {
      continue;
    }

    for (const neighbor of hexNeighbors(current.coord)) {
      const nKey = hexKey(neighbor);
      const tile = state.tiles[nKey];
      if (!tile) continue;
      if (!canUnitEnterTerrain(unit.typeId, tile, pack)) continue;

      // Fog-honest obstacle check: player sees only visible non-allied units; Rival knows actual non-allied units
      const occupant = getUnitAtCoord(state.units, neighbor.q, neighbor.r);
      const blockerVisibleToMover =
        unit.owner !== 'player' || state.fog[nKey] === 'visible';
      const isVisibleBlocker =
        Boolean(occupant) &&
        occupant!.owner !== unit.owner &&
        blockerVisibleToMover;

      if (isVisibleBlocker) continue;

      const factionWarmth =
        unit.owner === 'enemy' ? state.rivalWarmthMap : state.warmthMap;
      const { cost: stepCost, isChilled } = getStepCost(
        unit,
        tile,
        factionWarmth,
        pack,
        state.turn
      );
      const nextCost = current.cost + stepCost;
      if (nextCost > unit.mp) continue;

      const prevBest = bestCost[nKey] ?? Infinity;
      if (nextCost < prevBest) {
        bestCost[nKey] = nextCost;
        const nextPath = [...current.path, neighbor];
        const nextChill = current.chillSteps + (isChilled ? 1 : 0);
        const entersZoC = isInVisibleBarkGuardZoC(
          neighbor,
          unit.owner,
          state.units,
          state.fog
        );

        // Only expand further if not stopped by Bark-Guard ZoC
        if (!entersZoC) {
          queue.push({
            coord: neighbor,
            cost: nextCost,
            chillSteps: nextChill,
            path: nextPath,
          });
        }

        const isOccupiedStop =
          Boolean(occupant) &&
          (occupant!.owner === unit.owner || blockerVisibleToMover);

        if (!isOccupiedStop) {
          result[nKey] = {
            coord: neighbor,
            key: nKey,
            cost: nextCost,
            chillPenaltySteps: nextChill,
            path: nextPath,
            stoppedByZoC: entersZoC,
          };
        }
      }
    }
  }

  return result;
}

/**
 * Finds the lowest-MP-cost path from a unit's position to targetCoord,
 * returning null if unreachable within unit.mp.
 */
export function findPath(
  state: GameState,
  unit: UnitInstance,
  targetCoord: AxialCoord,
  pack: WorldPack
): MovePreview | null {
  const reachable = getReachableHexes(state, unit, pack);
  const targetKey = hexKey(targetCoord);
  const info = reachable[targetKey];
  if (!info) return null;

  return {
    unitId: unit.id,
    targetKey,
    path: info.path,
    totalCost: info.cost,
    chillPenaltySteps: info.chillPenaltySteps,
    remainingMp: info.stoppedByZoC ? 0 : Math.max(0, unit.mp - info.cost),
  };
}

/**
 * Step-by-step execution with honest Fog reveal, Warmth update, Bark-Guard ZoC halt, and Bump-Stop.
 */
export function executeMoveStepByStep(
  state: GameState,
  unitId: string,
  path: AxialCoord[],
  pack: WorldPack
): MoveExecutionResult {
  const unitIdx = state.units.findIndex((u) => u.id === unitId);
  if (unitIdx === -1 || path.length === 0) {
    return {
      state,
      traversedPath: [],
      bumped: false,
      haltedByZoC: false,
      spottedEvent: null,
    };
  }

  const unit = { ...state.units[unitIdx] };
  let units = state.units.map((u, idx) => (idx === unitIdx ? unit : u));
  let warmthMap = { ...state.warmthMap };
  let rivalWarmthMap = { ...state.rivalWarmthMap };
  let fog = { ...state.fog };
  const tiles: Record<string, HexTile> = { ...state.tiles };

  const traversedPath: AxialCoord[] = [{ q: unit.q, r: unit.r }];
  let lastValidUnoccupiedCoord: AxialCoord = { q: unit.q, r: unit.r };
  let mpAtLastValidUnoccupied = unit.mp;
  let bumped = false;
  let haltedByZoC = false;
  let spottedEvent: SpottedEvent | null = null;

  for (let i = 0; i < path.length; i++) {
    const nextCoord = path[i];
    const nextKey = hexKey(nextCoord);
    const nextTile = tiles[nextKey];

    if (!nextTile || !canUnitEnterTerrain(unit.typeId, nextTile, pack)) {
      bumped = true;
      break;
    }

    const activeWarmth =
      unit.owner === 'enemy' ? rivalWarmthMap : warmthMap;
    const { cost: stepCost } = getStepCost(
      unit,
      nextTile,
      activeWarmth,
      pack,
      state.turn
    );
    if (unit.mp < stepCost) {
      break;
    }

    const occupant = getUnitAtCoord(
      units.filter((u) => u.id !== unit.id),
      nextCoord.q,
      nextCoord.r
    );

    if (occupant && occupant.owner !== unit.owner) {
      bumped = true;
      if (unit.owner === 'player') {
        fog[nextKey] = 'visible';
        tiles[nextKey] = { ...tiles[nextKey], explored: true };
        spottedEvent = {
          id: Date.now() + i,
          q: unit.q,
          r: unit.r,
          text: 'Spotted!',
        };
      }
      break;
    }

    const isFinalStep = i === path.length - 1;
    if (isFinalStep && occupant) {
      bumped = true;
      break;
    }

    // Enter nextCoord cleanly
    unit.mp -= stepCost;
    unit.q = nextCoord.q;
    unit.r = nextCoord.r;
    traversedPath.push(nextCoord);

    if (!occupant) {
      lastValidUnoccupiedCoord = { q: nextCoord.q, r: nextCoord.r };
      mpAtLastValidUnoccupied = unit.mp;
    }

    units = units.map((u) => (u.id === unit.id ? { ...unit } : u));
    warmthMap = computeWarmthMapForOwner(
      tiles,
      state.orderedKeys,
      units,
      state.sanctuaryTiers,
      state.lumaTalents,
      state.warmthBeacons,
      state.turn,
      'player'
    );
    rivalWarmthMap = computeWarmthMapForOwner(
      tiles,
      state.orderedKeys,
      units,
      state.sanctuaryTiers,
      state.lumaTalents,
      state.warmthBeacons,
      state.turn,
      'rival'
    );
    fog = recomputeFog(
      tiles,
      state.orderedKeys,
      units,
      fog,
      state.warmthBeacons,
      state.turn
    );

    for (const k of state.orderedKeys) {
      if (fog[k] !== 'unexplored' && !tiles[k].explored) {
        tiles[k] = { ...tiles[k], explored: true };
      }
    }

    // Check Bark-Guard ZoC after revealing fog on this hex
    if (
      !occupant &&
      isInVisibleBarkGuardZoC(nextCoord, unit.owner, units, fog)
    ) {
      haltedByZoC = true;
      unit.mp = 0;
      mpAtLastValidUnoccupied = 0;
      units = units.map((u) => (u.id === unit.id ? { ...unit } : u));
      if (!isFinalStep && unit.owner === 'player') {
        spottedEvent = {
          id: Date.now() + 100 + i,
          q: unit.q,
          r: unit.r,
          text: 'ZoC Halt!',
        };
      }
      break;
    }
  }

  if (!hexEquals({ q: unit.q, r: unit.r }, lastValidUnoccupiedCoord)) {
    unit.q = lastValidUnoccupiedCoord.q;
    unit.r = lastValidUnoccupiedCoord.r;
    unit.mp = mpAtLastValidUnoccupied;
    while (
      traversedPath.length > 1 &&
      !hexEquals(
        traversedPath[traversedPath.length - 1],
        lastValidUnoccupiedCoord
      )
    ) {
      traversedPath.pop();
    }
    units = units.map((u) => (u.id === unit.id ? { ...unit } : u));
    warmthMap = computeWarmthMapForOwner(
      tiles,
      state.orderedKeys,
      units,
      state.sanctuaryTiers,
      state.lumaTalents,
      state.warmthBeacons,
      state.turn,
      'player'
    );
    rivalWarmthMap = computeWarmthMapForOwner(
      tiles,
      state.orderedKeys,
      units,
      state.sanctuaryTiers,
      state.lumaTalents,
      state.warmthBeacons,
      state.turn,
      'rival'
    );
    fog = recomputeFog(
      tiles,
      state.orderedKeys,
      units,
      fog,
      state.warmthBeacons,
      state.turn
    );
    if (spottedEvent) {
      spottedEvent = { ...spottedEvent, q: unit.q, r: unit.r };
    }
  }

  const nextMode =
    state.mode === 'enemy_turn'
      ? 'enemy_turn'
      : unit.owner === 'player'
      ? 'unit_selected'
      : state.mode;

  const nextState: GameState = {
    ...state,
    mode: nextMode,
    tiles,
    units,
    fog,
    warmthMap,
    rivalWarmthMap,
    selectedHexKey:
      state.mode === 'enemy_turn'
        ? state.selectedHexKey
        : hexKey({ q: unit.q, r: unit.r }),
    selectedUnitId:
      state.mode === 'enemy_turn' ? state.selectedUnitId : unit.id,
    previewMove: null,
    previewCombat: null,
    lastSpotted: spottedEvent ?? state.lastSpotted,
  };

  return {
    state: nextState,
    traversedPath,
    bumped,
    haltedByZoC,
    spottedEvent,
  };
}
