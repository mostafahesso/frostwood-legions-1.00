import type { WorldAssetManifestEntry, WorldPack } from '../worlds/types';

export const MAX_CUTOUT_DIM = 256;
export const MAX_BACKDROP_W = 640;
export const MAX_BACKDROP_H = 360;

export function toPngFallbackUrl(url: string): string | null {
  if (/\.webp(\?.*)?$/i.test(url)) {
    return url.replace(/\.webp(\?.*)?$/i, '.png$1');
  }
  return null;
}

export function isGreenDominantPixel(
  r: number,
  g: number,
  b: number,
  a: number = 255
): boolean {
  return a >= 240 && g > 110 && g > r * 1.25 && g > b * 1.25;
}

/**
 * Pure RGBA automatic chroma-key + green-spill suppressor.
 * Inspects all 4 corner pixels first; ONLY runs if the image lacks existing transparency
 * and at least 2 corners (or opaque green corners without alpha) are green-dominant
 * (G > 110 && G > R * 1.25 && G > B * 1.25).
 */
export function applyAutoChromaAndSpillClamp(
  data: Uint8ClampedArray,
  width: number,
  height: number
): { applied: boolean; data: Uint8ClampedArray } {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return { applied: false, data };
  }

  const cornerOffsets = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];

  // Guard: skip if any corner already has transparency
  for (const idx of cornerOffsets) {
    if (data[idx + 3] < 240) {
      return { applied: false, data };
    }
  }

  // Require corners to be green-dominant
  let greenCorners = 0;
  for (const idx of cornerOffsets) {
    if (
      isGreenDominantPixel(
        data[idx],
        data[idx + 1],
        data[idx + 2],
        data[idx + 3]
      )
    ) {
      greenCorners += 1;
    }
  }
  if (greenCorners < 2) {
    return { applied: false, data };
  }

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const maxRB = Math.max(r, b);
    const greenExcess = g - Math.max(r * 1.25, b * 1.25);

    if (g > 110 && greenExcess > 0) {
      // Smooth feathered alpha edge across 0..38 green excess
      if (greenExcess >= 38) {
        data[i + 3] = 0;
        continue;
      }
      const fade = 1 - greenExcess / 38;
      data[i + 3] = Math.round(a * fade);
      // Clamp residual green spill on feathered edges
      data[i + 1] = Math.min(g, Math.round((r + b) * 0.55));
      continue;
    }

    // Clamp residual green spill on foreground edge pixels so white fur stays crisp
    if (g > maxRB && g > (r + b) * 0.55) {
      const greenRatio = (g - maxRB) / Math.max(1, g);
      if (greenRatio > 0.08) {
        data[i + 1] = Math.min(g, Math.round((r + b) * 0.55));
      }
    }
  }

  return { applied: true, data };
}

export function getUnitAssetId(typeId: string): string | null {
  switch (typeId) {
    case 'luma':
      return 'units/luma.webp';
    case 'puff_scout':
      return 'units/puff_scout.webp';
    case 'bark_guard':
      return 'units/bark_guard.webp';
    case 'frost_slinger':
      return 'units/frost_slinger.webp';
    case 'brumble_ram':
      return 'units/brumble_ram.webp';
    default:
      return null;
  }
}

export function getTerrainPropAssetId(terrainId: string): string | null {
  switch (terrainId) {
    case 'frosted_pine':
      return 'props/pine_cluster.webp';
    case 'sunfruit_sanctuary':
      return 'props/sanctuary_tree.webp';
    case 'frozen_lake':
      return 'props/frozen_lake.webp';
    case 'ancient_ruins':
      return 'props/ancient_ruin.webp';
    default:
      return null;
  }
}

export function getStageBackdropAssetId(terrainId?: string): string {
  if (terrainId === 'frosted_pine') return 'backdrops/stage_pine.webp';
  if (terrainId === 'sunfruit_sanctuary') return 'backdrops/stage_sanctuary.webp';
  return 'backdrops/stage_frost.webp';
}

interface CachedSpriteEntry {
  playerCanvas: HTMLCanvasElement;
  rivalCanvas: HTMLCanvasElement | null;
  dataUrl: string | null;
}

const spriteCache = new Map<string, CachedSpriteEntry>();
const preloadPromises = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let assetRevision = 0;

function makeCacheKey(worldId: string, assetId: string): string {
  return `${worldId}::${assetId}`;
}

function notifyAssetListeners(): void {
  assetRevision += 1;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeAssetChanges(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getAssetRevision(): number {
  return assetRevision;
}

async function fetchValidAssetImage(url: string): Promise<HTMLImageElement | null> {
  if (typeof fetch === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  try {
    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    // Vite SPA fallback serves text/html for missing static files
    if (ct.includes('text/html')) return null;
    if (ct && !ct.includes('image/') && !ct.includes('octet-stream')) {
      return null;
    }
    const blob = await res.blob();
    if (!blob || blob.size === 0) return null;

    return await new Promise<HTMLImageElement | null>((resolve) => {
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        resolve(img.naturalWidth > 0 ? img : null);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve(null);
      };
      img.src = objUrl;
    });
  } catch {
    return null;
  }
}

function downscaleToCanvas(
  img: HTMLImageElement,
  entry: WorldAssetManifestEntry
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const srcW = Math.max(1, img.naturalWidth || img.width);
  const srcH = Math.max(1, img.naturalHeight || img.height);

  let targetW: number;
  let targetH: number;

  if (entry.kind === 'backdrop') {
    const scale = Math.min(1, MAX_BACKDROP_W / srcW, MAX_BACKDROP_H / srcH);
    targetW = Math.max(1, Math.round(srcW * scale));
    targetH = Math.max(1, Math.round(srcH * scale));
  } else {
    const scale = Math.min(1, MAX_CUTOUT_DIM / srcW, MAX_CUTOUT_DIM / srcH);
    targetW = Math.max(1, Math.round(srcW * scale));
    targetH = Math.max(1, Math.round(srcH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  if (entry.kind === 'cutout' && entry.chromaKey !== false) {
    try {
      const imgData = ctx.getImageData(0, 0, targetW, targetH);
      const res = applyAutoChromaAndSpillClamp(imgData.data, targetW, targetH);
      if (res.applied) {
        ctx.putImageData(imgData, 0, 0);
      }
    } catch {
      // Ignore tainted canvas errors
    }
  }

  return canvas;
}

function synthesizeRivalVariant(
  sourceCanvas: HTMLCanvasElement
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const rival = document.createElement('canvas');
  rival.width = w;
  rival.height = h;
  const ctx = rival.getContext('2d');
  if (!ctx) return null;

  // 1. Mirrored facing + subtle crimson/coral frost rim halo
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.shadowColor = '#FB7185';
  ctx.shadowBlur = Math.max(3, Math.round(w * 0.04));
  ctx.drawImage(sourceCanvas, 0, 0);
  ctx.restore();

  // 2. Subtle crimson/coral tint masked strictly to opaque pixels (source-atop)
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(251, 113, 133, 0.24)';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  return rival;
}

async function loadManifestEntry(
  worldId: string,
  entry: WorldAssetManifestEntry
): Promise<boolean> {
  let img = await fetchValidAssetImage(entry.url);
  if (!img) {
    const pngUrl = toPngFallbackUrl(entry.url);
    if (pngUrl) {
      img = await fetchValidAssetImage(pngUrl);
    }
  }
  if (!img) return false;

  const canvas = downscaleToCanvas(img, entry);
  if (!canvas) return false;

  const rivalCanvas =
    entry.id.startsWith('units/') ? synthesizeRivalVariant(canvas) : null;

  let dataUrl: string | null = null;
  if (entry.id.startsWith('ui/')) {
    try {
      dataUrl = canvas.toDataURL('image/png');
    } catch {
      dataUrl = null;
    }
  }

  spriteCache.set(makeCacheKey(worldId, entry.id), {
    playerCanvas: canvas,
    rivalCanvas,
    dataUrl,
  });
  return true;
}

export function preloadWorldAssets(pack: WorldPack): Promise<void> {
  if (!pack.assets || typeof window === 'undefined') {
    return Promise.resolve();
  }
  const existing = preloadPromises.get(pack.id);
  if (existing) return existing;

  const entries = Object.values(pack.assets);
  const promise = Promise.all(
    entries.map((entry) => loadManifestEntry(pack.id, entry))
  ).then((loadedFlags) => {
    if (loadedFlags.some(Boolean)) {
      notifyAssetListeners();
    }
  });

  preloadPromises.set(pack.id, promise);
  return promise;
}

export function getSpriteCanvas(
  worldId: string,
  assetId: string,
  owner: 'player' | 'enemy' | 'neutral' = 'player'
): HTMLCanvasElement | null {
  const cached = spriteCache.get(makeCacheKey(worldId, assetId));
  if (!cached) return null;
  if (owner === 'enemy' && cached.rivalCanvas) {
    return cached.rivalCanvas;
  }
  return cached.playerCanvas;
}

export function getAssetDataUrl(
  worldId: string,
  assetId: string
): string | null {
  const cached = spriteCache.get(makeCacheKey(worldId, assetId));
  return cached?.dataUrl ?? null;
}

export async function probeIntroVideoAvailable(url?: string): Promise<boolean> {
  if (!url || typeof fetch === 'undefined') return false;
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return false;
    return ct.includes('video/') || ct === '' || ct.includes('octet-stream');
  } catch {
    return false;
  }
}
