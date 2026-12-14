import assert from 'node:assert/strict';
import test from 'node:test';
import { FROSTWOOD_PACK } from '../worlds/frostwood.pack';
import {
  applyAutoChromaAndSpillClamp,
  getStageBackdropAssetId,
  getTerrainPropAssetId,
  getUnitAssetId,
  isGreenDominantPixel,
  toPngFallbackUrl,
} from './spriteLoader';

test('FROSTWOOD_PACK defines typed asset manifests for units, props, backdrops, UI, and intro', () => {
  const assets = FROSTWOOD_PACK.assets;
  assert.ok(assets);
  assert.equal(assets['units/luma.webp']?.kind, 'cutout');
  assert.equal(assets['units/luma.webp']?.chromaKey, true);
  assert.equal(assets['backdrops/stage_pine.webp']?.kind, 'backdrop');
  assert.equal(assets['backdrops/stage_pine.webp']?.chromaKey, false);
  assert.equal(assets['ui/luma_portrait.webp']?.chromaKey, false);
  assert.equal(FROSTWOOD_PACK.introVideoUrl, '/assets/frostwood/intro.mp4');
});

test('toPngFallbackUrl converts .webp URLs to .png counterparts cleanly', () => {
  assert.equal(
    toPngFallbackUrl('/assets/frostwood/units/luma.webp'),
    '/assets/frostwood/units/luma.png'
  );
  assert.equal(
    toPngFallbackUrl('/assets/frostwood/backdrops/stage_frost.webp?v=2'),
    '/assets/frostwood/backdrops/stage_frost.png?v=2'
  );
  assert.equal(toPngFallbackUrl('/assets/frostwood/intro.mp4'), null);
});

test('isGreenDominantPixel obeys strict G > 110 && G > R*1.25 && G > B*1.25 threshold', () => {
  assert.equal(isGreenDominantPixel(20, 220, 30, 255), true);
  assert.equal(isGreenDominantPixel(235, 245, 255, 255), false); // snowy white fur
  assert.equal(isGreenDominantPixel(20, 95, 20, 255), false); // dark pine shadow
  assert.equal(isGreenDominantPixel(20, 220, 30, 0), false); // pre-transparent
});

test('applyAutoChromaAndSpillClamp strips green corners, preserves white fur, and clamps residual green spill', () => {
  const w = 3;
  const h = 3;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 18;
    rgba[i * 4 + 1] = 240;
    rgba[i * 4 + 2] = 25;
    rgba[i * 4 + 3] = 255;
  }

  // Center pixel: crisp white snow-spirit fur
  const center = 4 * 4;
  rgba[center] = 246;
  rgba[center + 1] = 248;
  rgba[center + 2] = 255;
  rgba[center + 3] = 255;

  // Edge pixel with green spill halo (not pure corner green, but green-skewed fur edge)
  const edge = 3 * 4;
  rgba[edge] = 120;
  rgba[edge + 1] = 148;
  rgba[edge + 2] = 110;
  rgba[edge + 3] = 255;

  const res = applyAutoChromaAndSpillClamp(rgba, w, h);
  assert.equal(res.applied, true);
  assert.equal(rgba[3], 0, 'green corner stripped');
  assert.equal(rgba[center + 3], 255, 'white fur stays opaque');
  assert.ok(
    rgba[edge + 1] <= Math.round((120 + 110) * 0.55) + 1,
    'residual green spill clamped to (R+B)*0.55'
  );
});

test('applyAutoChromaAndSpillClamp skips images that already have transparent corners', () => {
  const w = 2;
  const h = 2;
  const rgba = new Uint8ClampedArray([
    10, 240, 10, 0, // already transparent
    10, 240, 10, 255,
    10, 240, 10, 255,
    255, 255, 255, 255,
  ]);
  const snapshot = new Uint8ClampedArray(rgba);
  const res = applyAutoChromaAndSpillClamp(rgba, w, h);
  assert.equal(res.applied, false);
  assert.deepEqual(rgba, snapshot);
});

test('asset helper mappings resolve unit, terrain prop, and stage backdrop ids', () => {
  assert.equal(getUnitAssetId('luma'), 'units/luma.webp');
  assert.equal(getTerrainPropAssetId('frosted_pine'), 'props/pine_cluster.webp');
  assert.equal(getStageBackdropAssetId('sunfruit_sanctuary'), 'backdrops/stage_sanctuary.webp');
  assert.equal(getStageBackdropAssetId('snow'), 'backdrops/stage_frost.webp');
});
