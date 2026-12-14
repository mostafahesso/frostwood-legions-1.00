import test from 'node:test';
import assert from 'node:assert/strict';
import {
  axialRound,
  generateFrostwoodMap,
  hexDistance,
  hexKey,
  hexNeighbors,
  hexToPixel,
  pixelToHex,
} from './hexMath';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';

test('hexToPixel and pixelToHex round-trip cleanly across axial coordinates', () => {
  const size = 36;
  const origin = { x: 120, y: 80 };
  const samples = [
    { q: 0, r: 0 },
    { q: 3, r: 4 },
    { q: -2, r: 5 },
    { q: 6, r: 2 },
  ];

  for (const coord of samples) {
    const px = hexToPixel(coord, size, origin);
    const back = pixelToHex(px.x, px.y, size, origin);
    assert.deepEqual(back, coord);
  }
});

test('axialRound snaps fractional cube coords to nearest integer hex', () => {
  assert.deepEqual(axialRound(1.12, -0.08), { q: 1, r: 0 });
  assert.deepEqual(axialRound(-0.1, 2.04), { q: 0, r: 2 });
});

test('hexDistance and hexNeighbors obey hex geometry', () => {
  const origin = { q: 2, r: 3 };
  const neighbors = hexNeighbors(origin);
  assert.equal(neighbors.length, 6);
  for (const n of neighbors) {
    assert.equal(hexDistance(origin, n), 1);
  }
  assert.equal(hexDistance({ q: 0, r: 0 }, { q: 2, r: -1 }), 2);
});

test('generateFrostwoodMap creates a 12x12 playable axial map with sanctuaries and varied terrain', () => {
  const map = generateFrostwoodMap(12, 12, FROSTWOOD_PACK, 2026);
  assert.equal(map.orderedKeys.length, 144);
  assert.equal(Object.keys(map.tiles).length, 144);

  const playerTile = map.tiles[hexKey(map.playerHome)];
  const rivalTile = map.tiles[hexKey(map.rivalHome)];
  assert.equal(playerTile.terrainId, 'sunfruit_sanctuary');
  assert.equal(playerTile.owner, 'player');
  assert.equal(rivalTile.terrainId, 'sunfruit_sanctuary');
  assert.equal(rivalTile.owner, 'rival');

  const terrainSet = new Set(map.orderedKeys.map((k) => map.tiles[k].terrainId));
  assert.ok(terrainSet.has('snow'));
  assert.ok(terrainSet.has('frosted_pine'));
  assert.ok(terrainSet.has('frozen_lake'));
  assert.ok(terrainSet.has('ancient_ruins'));
  assert.ok(terrainSet.has('sunfruit_sanctuary'));
});
