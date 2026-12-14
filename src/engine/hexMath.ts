import type { TerrainId, WorldPack } from '../worlds/types';

export interface AxialCoord {
  q: number;
  r: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export type Faction = 'player' | 'rival' | 'neutral';

export interface HexTile {
  coord: AxialCoord;
  key: string;
  terrainId: TerrainId;
  owner: Faction;
  explored: boolean;
  ruinsLooted: boolean;
  elevation: number;
}

const SQRT3 = Math.sqrt(3);

export const AXIAL_DIRECTIONS: readonly AxialCoord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
] as const;

export function hexKey(coord: AxialCoord): string {
  return `${coord.q},${coord.r}`;
}

export function parseHexKey(key: string): AxialCoord {
  const [qStr, rStr] = key.split(',');
  return { q: Number(qStr), r: Number(rStr) };
}

export function hexEquals(a: AxialCoord, b: AxialCoord): boolean {
  return a.q === b.q && a.r === b.r;
}

/**
 * Pointy-top axial hex-to-pixel conversion.
 */
export function hexToPixel(
  coord: AxialCoord,
  hexSize: number,
  origin: Point2D = { x: 0, y: 0 }
): Point2D {
  const x = hexSize * SQRT3 * (coord.q + coord.r / 2) + origin.x;
  const y = hexSize * 1.5 * coord.r + origin.y;
  return { x, y };
}

/**
 * Pointy-top pixel-to-axial-hex conversion with exact cube rounding.
 */
export function pixelToHex(
  px: number,
  py: number,
  hexSize: number,
  origin: Point2D = { x: 0, y: 0 }
): AxialCoord {
  const relX = px - origin.x;
  const relY = py - origin.y;
  const q = ((SQRT3 / 3) * relX - (1 / 3) * relY) / hexSize;
  const r = ((2 / 3) * relY) / hexSize;
  return axialRound(q, r);
}

export function axialRound(fracQ: number, fracR: number): AxialCoord {
  const fracS = -fracQ - fracR;
  let q = Math.round(fracQ);
  let r = Math.round(fracR);
  const s = Math.round(fracS);

  const qDiff = Math.abs(q - fracQ);
  const rDiff = Math.abs(r - fracR);
  const sDiff = Math.abs(s - fracS);

  if (qDiff > rDiff && qDiff > sDiff) {
    q = -r - s;
  } else if (rDiff > sDiff) {
    r = -q - s;
  }

  return { q: q === 0 ? 0 : q, r: r === 0 ? 0 : r };
}

export function hexDistance(a: AxialCoord, b: AxialCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = -a.q - a.r - (-b.q - b.r);
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(ds)) / 2;
}

export function hexNeighbors(coord: AxialCoord): AxialCoord[] {
  return AXIAL_DIRECTIONS.map((dir) => ({
    q: coord.q + dir.q,
    r: coord.r + dir.r,
  }));
}

export function getHexCorners(center: Point2D, hexSize: number): Point2D[] {
  const corners: Point2D[] = [];
  for (let i = 0; i < 6; i++) {
    const angleRad = ((60 * i - 30) * Math.PI) / 180;
    corners.push({
      x: center.x + hexSize * Math.cos(angleRad),
      y: center.y + hexSize * Math.sin(angleRad),
    });
  }
  return corners;
}

/**
 * Converts odd-r grid column/row indices (0..width-1, 0..height-1) to strict axial coordinates.
 */
export function offsetToAxial(col: number, row: number): AxialCoord {
  const q = col - Math.floor(row / 2);
  const r = row;
  return { q, r };
}

/**
 * Deterministic mulberry32 PRNG for reproducible procedural maps.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a 12x12 playable Frostwood hex island/forest map using strict axial coordinates.
 */
export function generateFrostwoodMap(
  width: number,
  height: number,
  _pack: WorldPack,
  seed: number = 2026
): {
  tiles: Record<string, HexTile>;
  orderedKeys: string[];
  playerHome: AxialCoord;
  rivalHome: AxialCoord;
} {
  const rng = createSeededRng(seed);
  const tiles: Record<string, HexTile> = {};
  const orderedKeys: string[] = [];

  const playerHome = offsetToAxial(1, height - 2);
  const rivalHome = offsetToAxial(width - 2, 1);

  const sanctuaryCoords: AxialCoord[] = [
    playerHome,
    rivalHome,
    offsetToAxial(Math.floor(width / 2), Math.floor(height / 2)),
    offsetToAxial(2, 2),
    offsetToAxial(width - 3, height - 3),
  ];

  const sanctuaryKeySet = new Set(sanctuaryCoords.map(hexKey));

  // Precompute island noise centers for lakes & pine forests
  const lakeCenterA = offsetToAxial(Math.floor(width * 0.38), Math.floor(height * 0.56));
  const lakeCenterB = offsetToAxial(Math.floor(width * 0.64), Math.floor(height * 0.42));

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const coord = offsetToAxial(col, row);
      const key = hexKey(coord);
      orderedKeys.push(key);

      const distPlayer = hexDistance(coord, playerHome);
      const distRival = hexDistance(coord, rivalHome);
      const isEdge = col === 0 || row === 0 || col === width - 1 || row === height - 1;

      let terrainId: TerrainId = 'snow';
      let owner: Faction = 'neutral';

      if (sanctuaryKeySet.has(key)) {
        terrainId = 'sunfruit_sanctuary';
        if (hexEquals(coord, playerHome)) owner = 'player';
        else if (hexEquals(coord, rivalHome)) owner = 'rival';
      } else if (distPlayer <= 1 || distRival <= 1) {
        // Keep home approaches navigable with occasional frosted pine cover
        terrainId = rng() < 0.28 ? 'frosted_pine' : 'snow';
      } else {
        const nearLakeA = hexDistance(coord, lakeCenterA) <= 1;
        const nearLakeB = hexDistance(coord, lakeCenterB) <= 1;
        const roll = rng();

        if ((nearLakeA && roll < 0.72) || (nearLakeB && roll < 0.72)) {
          terrainId = 'frozen_lake';
        } else if (isEdge && roll < 0.34) {
          terrainId = 'frozen_lake';
        } else if (roll < 0.32) {
          terrainId = 'frosted_pine';
        } else if (roll < 0.42) {
          terrainId = 'ancient_ruins';
        } else if (roll < 0.50) {
          terrainId = 'frozen_lake';
        } else {
          terrainId = 'snow';
        }
      }

      tiles[key] = {
        coord,
        key,
        terrainId,
        owner,
        explored: false,
        ruinsLooted: false,
        elevation: (Math.sin(coord.q * 0.7 + coord.r * 0.5) + 1) * 0.5,
      };
    }
  }

  // Guarantee a walkable non-lake lane around the central sanctuary so non-scouts never deadlock
  const centerCoord = sanctuaryCoords[2];
  for (const neighbor of hexNeighbors(centerCoord)) {
    const nKey = hexKey(neighbor);
    if (tiles[nKey] && tiles[nKey].terrainId === 'frozen_lake') {
      tiles[nKey].terrainId = 'snow';
    }
  }

  // Reveal initial vision around player home
  for (const key of orderedKeys) {
    if (hexDistance(tiles[key].coord, playerHome) <= 3) {
      tiles[key].explored = true;
    }
  }

  return { tiles, orderedKeys, playerHome, rivalHome };
}
