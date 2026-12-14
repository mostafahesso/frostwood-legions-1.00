import { useEffect, useRef } from 'react';
import {
  type AxialCoord,
  type HexTile,
  type Point2D,
  getHexCorners,
  hexKey,
  hexToPixel,
  pixelToHex,
} from '../engine/hexMath';
import type {
  FloatingPopup,
  GameState,
  PopupTone,
  SpottedEvent,
  UnitInstance,
} from '../engine/gameState';
import type { ReachableHexInfo } from '../engine/movement';
import type { CombatAnimationData } from '../engine/combat';
import type { UnitDefinition, WorldPack } from '../worlds/types';
import {
  getAssetRevision,
  getSpriteCanvas,
  getTerrainPropAssetId,
  getUnitAssetId,
  preloadWorldAssets,
  subscribeAssetChanges,
} from './spriteLoader';

export interface ActiveTween {
  id: number;
  unitId: string;
  path: AxialCoord[];
}

export interface SpellEffectAnim {
  id: number;
  kind: 'golden_fruit_bonk';
  targetCoord: AxialCoord;
}

export interface CameraPanRequest {
  id: number;
  coord: AxialCoord;
}

export interface CanvasBoardProps {
  gameState: GameState;
  pack: WorldPack;
  reachableMap: Record<string, ReachableHexInfo>;
  attackableKeys: string[];
  spellTargetKeys: string[];
  activeTween: ActiveTween | null;
  activeCombatAnim: CombatAnimationData | null;
  activeSpellEffect?: SpellEffectAnim | null;
  cameraPanRequest: CameraPanRequest | null;
  isTitleBackdrop?: boolean;
  tweenSpeedMultiplier?: 1 | 2;
  onSelectHex: (coord: AxialCoord) => void;
  onTweenComplete: (tweenId: number) => void;
  onCombatAnimComplete: (animId: number) => void;
  onSpellEffectComplete?: (animId: number) => void;
}

interface SnowParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
}

interface EmberParticle {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  alpha: number;
}

interface FloatingBadge {
  id: number;
  x: number;
  y: number;
  text: string;
  tone: PopupTone | 'spotted';
  age: number;
  duration: number;
}

interface PoofBurst {
  x: number;
  y: number;
  age: number;
  duration: number;
}

const HEX_SIZE = 38;
const SNOW_POOL_SIZE = 96;
const MS_PER_HEX = 180;
const COMBAT_STRIKE_MS = 250;
const COMBAT_KNOCKBACK_MS = 150;
const CAMERA_PAN_DURATION_SEC = 0.3;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function CanvasBoard({
  gameState,
  pack,
  reachableMap,
  attackableKeys,
  spellTargetKeys,
  activeTween,
  activeCombatAnim,
  activeSpellEffect = null,
  cameraPanRequest,
  isTitleBackdrop = false,
  tweenSpeedMultiplier = 1,
  onSelectHex,
  onTweenComplete,
  onCombatAnimComplete,
  onSpellEffectComplete,
}: CanvasBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const propsRef = useRef({
    gameState,
    pack,
    reachableMap,
    attackableKeys,
    spellTargetKeys,
    isTitleBackdrop,
    tweenSpeedMultiplier,
    onSelectHex,
    onTweenComplete,
    onCombatAnimComplete,
    onSpellEffectComplete,
  });
  propsRef.current = {
    gameState,
    pack,
    reachableMap,
    attackableKeys,
    spellTargetKeys,
    isTitleBackdrop,
    tweenSpeedMultiplier,
    onSelectHex,
    onTweenComplete,
    onCombatAnimComplete,
    onSpellEffectComplete,
  };

  const cameraRef = useRef({
    x: 0,
    y: 0,
    zoom: 1,
    panActive: false,
    panStartX: 0,
    panStartY: 0,
    panEndX: 0,
    panEndY: 0,
    panElapsed: 0,
    initialized: false,
  });

  const tweenStateRef = useRef<{
    id: number;
    unitId: string;
    path: AxialCoord[];
    elapsedMs: number;
    completed: boolean;
  } | null>(null);

  const combatAnimRef = useRef<{
    data: CombatAnimationData;
    elapsedMs: number;
    totalMs: number;
    poofsSpawned: boolean;
    completed: boolean;
  } | null>(null);

  const spellEffectRef = useRef<{
    data: SpellEffectAnim;
    elapsedMs: number;
    durationMs: number;
    completed: boolean;
  } | null>(null);

  const isAnimatingRef = useRef(false);
  const spriteCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const snowPoolRef = useRef<SnowParticle[]>([]);
  const emberPoolRef = useRef<EmberParticle[]>([]);
  const badgesRef = useRef<FloatingBadge[]>([]);
  const poofsRef = useRef<PoofBurst[]>([]);
  const lastSpottedIdRef = useRef<number | null>(null);
  const seenPopupIdsRef = useRef<Set<number>>(new Set());

  // Non-blocking manifest preload on world pack mount/change
  useEffect(() => {
    void preloadWorldAssets(pack);
  }, [pack]);

  // Sync active movement tween
  useEffect(() => {
    if (!activeTween || activeTween.path.length < 2) {
      tweenStateRef.current = null;
      if (!combatAnimRef.current || combatAnimRef.current.completed) {
        isAnimatingRef.current = false;
      }
      return;
    }
    if (tweenStateRef.current?.id === activeTween.id) return;
    tweenStateRef.current = {
      id: activeTween.id,
      unitId: activeTween.unitId,
      path: activeTween.path,
      elapsedMs: 0,
      completed: false,
    };
    isAnimatingRef.current = true;
  }, [activeTween]);

  // Sync active combat animation
  useEffect(() => {
    if (!activeCombatAnim) {
      combatAnimRef.current = null;
      if (!tweenStateRef.current || tweenStateRef.current.completed) {
        isAnimatingRef.current = false;
      }
      return;
    }
    if (combatAnimRef.current?.data.id === activeCombatAnim.id) return;
    const totalMs = activeCombatAnim.knockbackSlide
      ? COMBAT_STRIKE_MS + COMBAT_KNOCKBACK_MS
      : COMBAT_STRIKE_MS + 120;
    combatAnimRef.current = {
      data: activeCombatAnim,
      elapsedMs: 0,
      totalMs,
      poofsSpawned: false,
      completed: false,
    };
    isAnimatingRef.current = true;
  }, [activeCombatAnim]);

  // Sync active 450ms Golden Fruit Bonk drop animation
  useEffect(() => {
    if (!activeSpellEffect) {
      spellEffectRef.current = null;
      return;
    }
    if (spellEffectRef.current?.data.id === activeSpellEffect.id) return;
    spellEffectRef.current = {
      data: activeSpellEffect,
      elapsedMs: 0,
      durationMs: 450,
      completed: false,
    };
  }, [activeSpellEffect]);

  // Smooth ~300ms camera pan
  useEffect(() => {
    if (!cameraPanRequest) return;
    const pt = hexToPixel(cameraPanRequest.coord, HEX_SIZE);
    const cam = cameraRef.current;
    if (!cam.initialized) {
      cam.x = pt.x;
      cam.y = pt.y;
      cam.initialized = true;
      return;
    }
    cam.panActive = true;
    cam.panStartX = cam.x;
    cam.panStartY = cam.y;
    cam.panEndX = pt.x;
    cam.panEndY = pt.y;
    cam.panElapsed = 0;
  }, [cameraPanRequest]);

  // Floating "Spotted!" / "ZoC Halt!" badge
  useEffect(() => {
    const spotted: SpottedEvent | null = gameState.lastSpotted;
    if (!spotted || spotted.id === lastSpottedIdRef.current) return;
    lastSpottedIdRef.current = spotted.id;
    const pt = hexToPixel({ q: spotted.q, r: spotted.r }, HEX_SIZE);
    badgesRef.current.push({
      id: spotted.id,
      x: pt.x,
      y: pt.y - 24,
      text: spotted.text,
      tone: 'spotted',
      age: 0,
      duration: 1.5,
    });
  }, [gameState.lastSpotted]);

  // Floating combat / harvest popups
  useEffect(() => {
    const popups: FloatingPopup[] = gameState.floatingPopups ?? [];
    popups.forEach((p, idx) => {
      if (seenPopupIdsRef.current.has(p.id)) return;
      seenPopupIdsRef.current.add(p.id);
      const pt = hexToPixel({ q: p.q, r: p.r }, HEX_SIZE);
      badgesRef.current.push({
        id: p.id,
        x: pt.x + (idx % 2 === 0 ? 0 : 12),
        y: pt.y - 20 - idx * 14,
        text: p.text,
        tone: p.tone,
        age: 0,
        duration: 1.45,
      });
    });
    if (seenPopupIdsRef.current.size > 120) {
      seenPopupIdsRef.current.clear();
    }
  }, [gameState.floatingPopups]);

  // Initial framing on Title vs Playing
  useEffect(() => {
    const { gameState: gs, isTitleBackdrop: titleMode } = propsRef.current;
    const keys = gs.orderedKeys;
    if (keys.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const k of keys) {
      const p = hexToPixel(gs.tiles[k].coord, HEX_SIZE);
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const rect = canvasRef.current?.getBoundingClientRect();
    const viewW = rect?.width ?? 390;
    const viewH = rect?.height ?? 844;
    const isNarrow = viewW < 720;

    let targetX = (minX + maxX) * 0.5;
    let targetY = (minY + maxY) * 0.5;
    let fitZoom = Math.max(
      0.55,
      Math.min(
        1.15,
        Math.min(
          (viewW * 0.86) / Math.max(300, maxX - minX + HEX_SIZE * 2),
          (viewH * 0.68) / Math.max(300, maxY - minY + HEX_SIZE * 2)
        )
      )
    );

    if (!titleMode && isNarrow) {
      const luma =
        gs.units.find((u) => u.owner === 'player' && u.typeId === 'luma') ??
        gs.units.find((u) => u.owner === 'player');
      if (luma) {
        const pt = hexToPixel({ q: luma.q, r: luma.r }, HEX_SIZE);
        targetX = pt.x + HEX_SIZE * 0.4;
        targetY = pt.y - HEX_SIZE * 0.6;
        fitZoom = 0.96;
      }
    }

    const cam = cameraRef.current;
    if (!cam.initialized || titleMode) {
      cam.x = targetX;
      cam.y = targetY;
      cam.zoom = fitZoom;
      cam.initialized = true;
    } else if (!cam.panActive) {
      cam.panActive = true;
      cam.panStartX = cam.x;
      cam.panStartY = cam.y;
      cam.panEndX = targetX;
      cam.panEndY = targetY;
      cam.panElapsed = 0;
      cam.zoom = fitZoom;
    }
  }, [isTitleBackdrop]);

  // Main Canvas lifecycle
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cssWidth = container.clientWidth || 390;
    let cssHeight = container.clientHeight || 844;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let cachedBgGrad: CanvasGradient | null = null;
    let cachedBgW = 0;
    let cachedBgH = 0;

    const baseCacheCanvas = document.createElement('canvas');
    const baseCacheCtx = baseCacheCanvas.getContext('2d');
    const propsCacheCanvas = document.createElement('canvas');
    const propsCacheCtx = propsCacheCanvas.getContext('2d');

    const glowSpriteCanvas = document.createElement('canvas');
    glowSpriteCanvas.width = 128;
    glowSpriteCanvas.height = 128;
    const glowSpriteCtx = glowSpriteCanvas.getContext('2d');
    if (glowSpriteCtx) {
      const grad = glowSpriteCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255, 184, 48, 0.32)');
      grad.addColorStop(0.55, 'rgba(255, 184, 48, 0.10)');
      grad.addColorStop(1, 'rgba(255, 184, 48, 0)');
      glowSpriteCtx.fillStyle = grad;
      glowSpriteCtx.fillRect(0, 0, 128, 128);
    }

    let cachedTilesRef: Record<string, HexTile> | null = null;
    let cachedAssetRev = getAssetRevision();
    let terrainBounds = { minX: 0, minY: 0, width: 1, height: 1 };
    const unsubAssets = subscribeAssetChanges(() => {
      cachedTilesRef = null;
      cachedAssetRev = getAssetRevision();
    });

    const rebuildStaticTerrainCaches = (gs: GameState, wp: WorldPack) => {
      if (!baseCacheCtx || !propsCacheCtx || gs.orderedKeys.length === 0) return;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const k of gs.orderedKeys) {
        const p = hexToPixel(gs.tiles[k].coord, HEX_SIZE);
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = HEX_SIZE * 1.6;
      minX -= pad;
      minY -= pad;
      const worldW = maxX - minX + pad;
      const worldH = maxY - minY + pad;
      const cacheScale = 1.25;

      terrainBounds = { minX, minY, width: worldW, height: worldH };
      baseCacheCanvas.width = Math.ceil(worldW * cacheScale);
      baseCacheCanvas.height = Math.ceil(worldH * cacheScale);
      propsCacheCanvas.width = Math.ceil(worldW * cacheScale);
      propsCacheCanvas.height = Math.ceil(worldH * cacheScale);

      baseCacheCtx.setTransform(
        cacheScale,
        0,
        0,
        cacheScale,
        -minX * cacheScale,
        -minY * cacheScale
      );
      baseCacheCtx.clearRect(minX, minY, worldW, worldH);

      propsCacheCtx.setTransform(
        cacheScale,
        0,
        0,
        cacheScale,
        -minX * cacheScale,
        -minY * cacheScale
      );
      propsCacheCtx.clearRect(minX, minY, worldW, worldH);

      for (const key of gs.orderedKeys) {
        const tile = gs.tiles[key];
        const center = hexToPixel(tile.coord, HEX_SIZE);
        drawHexBaseLayer(baseCacheCtx, tile, center, HEX_SIZE, wp);
        drawHexPropsLayer(propsCacheCtx, tile, center, wp);
      }

      cachedTilesRef = gs.tiles;
    };

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      const prevW = cssWidth;
      cssWidth = Math.max(1, rect.width);
      cssHeight = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      cachedBgGrad = null;

      for (const s of snowPoolRef.current) {
        if (s.x > cssWidth || s.y > cssHeight || Math.abs(prevW - cssWidth) > 80) {
          s.x = Math.random() * cssWidth;
          s.y = Math.random() * cssHeight;
        }
      }

      if ((prevW >= 720 && cssWidth < 720) || (prevW < 720 && cssWidth >= 720)) {
        const { gameState: gs, isTitleBackdrop: titleMode } = propsRef.current;
        if (!titleMode && cssWidth < 720) {
          const luma =
            gs.units.find((u) => u.owner === 'player' && u.typeId === 'luma') ??
            gs.units.find((u) => u.owner === 'player');
          if (luma) {
            const pt = hexToPixel({ q: luma.q, r: luma.r }, HEX_SIZE);
            cameraRef.current.x = pt.x + HEX_SIZE * 0.4;
            cameraRef.current.y = pt.y - HEX_SIZE * 0.6;
            cameraRef.current.zoom = 0.96;
            cameraRef.current.panActive = false;
          }
        } else if (!titleMode && cssWidth >= 720 && gs.orderedKeys.length > 0) {
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          for (const k of gs.orderedKeys) {
            const p = hexToPixel(gs.tiles[k].coord, HEX_SIZE);
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }
          cameraRef.current.x = (minX + maxX) * 0.5;
          cameraRef.current.y = (minY + maxY) * 0.5;
          cameraRef.current.zoom = Math.max(
            0.55,
            Math.min(
              1.15,
              Math.min(
                (cssWidth * 0.86) / Math.max(300, maxX - minX + HEX_SIZE * 2),
                (cssHeight * 0.68) / Math.max(300, maxY - minY + HEX_SIZE * 2)
              )
            )
          );
          cameraRef.current.panActive = false;
        }
      }
    };
    syncSize();

    const resizeObserver = new ResizeObserver(() => {
      syncSize();
    });
    resizeObserver.observe(container);

    if (snowPoolRef.current.length === 0) {
      for (let i = 0; i < SNOW_POOL_SIZE; i++) {
        snowPoolRef.current.push({
          x: Math.random() * cssWidth,
          y: Math.random() * cssHeight,
          vx: -10 - Math.random() * 14,
          vy: 18 + Math.random() * 28,
          radius: 1 + Math.random() * 2.1,
          alpha: 0.16 + Math.random() * 0.42,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    if (emberPoolRef.current.length === 0) {
      for (let i = 0; i < 24; i++) {
        emberPoolRef.current.push({
          x: (Math.random() - 0.5) * 32,
          y: 0,
          vy: 10 + Math.random() * 14,
          life: Math.random() * 2,
          maxLife: 1.4 + Math.random() * 1.2,
          alpha: 0.4 + Math.random() * 0.4,
        });
      }
    }

    const defs = Object.values(propsRef.current.pack.unitDefinitions);
    for (const def of defs) {
      if (def.spriteUrl && !spriteCacheRef.current.has(def.spriteUrl)) {
        const img = new Image();
        img.src = def.spriteUrl;
        spriteCacheRef.current.set(def.spriteUrl, img);
      }
    }

    // Touch vs Drag & Pinch-to-Zoom Disambiguation
    const activePointers = new Map<number, Point2D>();
    let pointerDownPos: Point2D | null = null;
    let totalDragDist = 0;
    let multiTouchOccurred = false;
    let prevPinchDist = 0;
    let prevPinchMid: Point2D | null = null;

    const screenToWorld = (clientX: number, clientY: number): Point2D => {
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const cam = cameraRef.current;
      return {
        x: (sx - cssWidth * 0.5) / cam.zoom + cam.x,
        y: (sy - cssHeight * 0.5) / cam.zoom + cam.y,
      };
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (propsRef.current.isTitleBackdrop || isAnimatingRef.current) return;
      canvas.setPointerCapture(e.pointerId);
      const pt = { x: e.clientX, y: e.clientY };
      activePointers.set(e.pointerId, pt);

      if (activePointers.size === 1) {
        pointerDownPos = pt;
        totalDragDist = 0;
        multiTouchOccurred = false;
        prevPinchDist = 0;
        prevPinchMid = null;
      } else if (activePointers.size >= 2) {
        multiTouchOccurred = true;
        const pts = Array.from(activePointers.values());
        prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        prevPinchMid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (propsRef.current.isTitleBackdrop || isAnimatingRef.current) return;
      const prev = activePointers.get(e.pointerId);
      if (!prev) return;
      const next = { x: e.clientX, y: e.clientY };
      activePointers.set(e.pointerId, next);

      const cam = cameraRef.current;

      if (activePointers.size === 1 && pointerDownPos && !multiTouchOccurred) {
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        totalDragDist = Math.max(
          totalDragDist,
          Math.hypot(next.x - pointerDownPos.x, next.y - pointerDownPos.y)
        );
        if (totalDragDist >= 4) {
          cam.panActive = false;
          cam.x -= dx / cam.zoom;
          cam.y -= dy / cam.zoom;
        }
      } else if (activePointers.size === 2) {
        multiTouchOccurred = true;
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };

        if (prevPinchDist > 0 && prevPinchMid) {
          cam.panActive = false;
          const scaleFactor = dist / prevPinchDist;
          const nextZoom = Math.max(0.55, Math.min(2.2, cam.zoom * scaleFactor));
          const rect = canvas.getBoundingClientRect();
          const midLocalX = mid.x - rect.left - cssWidth * 0.5;
          const midLocalY = mid.y - rect.top - cssHeight * 0.5;

          const worldBeforeX = midLocalX / cam.zoom + cam.x;
          const worldBeforeY = midLocalY / cam.zoom + cam.y;

          cam.zoom = nextZoom;
          cam.x = worldBeforeX - midLocalX / nextZoom;
          cam.y = worldBeforeY - midLocalY / nextZoom;

          const panDx = mid.x - prevPinchMid.x;
          const panDy = mid.y - prevPinchMid.y;
          cam.x -= panDx / cam.zoom;
          cam.y -= panDy / cam.zoom;
        }

        prevPinchDist = dist;
        prevPinchMid = mid;
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      const wasSinglePointer = activePointers.size === 1;
      activePointers.delete(e.pointerId);

      if (activePointers.size === 0) {
        if (
          wasSinglePointer &&
          !multiTouchOccurred &&
          !propsRef.current.isTitleBackdrop &&
          !isAnimatingRef.current &&
          totalDragDist < 8
        ) {
          const world = screenToWorld(e.clientX, e.clientY);
          const hexCoord = pixelToHex(world.x, world.y, HEX_SIZE);
          const key = hexKey(hexCoord);
          const curMode = propsRef.current.gameState.mode;
          if (
            curMode !== 'enemy_turn' &&
            curMode !== 'match_end' &&
            propsRef.current.gameState.tiles[key]
          ) {
            propsRef.current.onSelectHex(hexCoord);
          }
        }
        pointerDownPos = null;
        multiTouchOccurred = false;
        prevPinchDist = 0;
        prevPinchMid = null;
      } else if (activePointers.size === 1) {
        const remaining = Array.from(activePointers.values())[0];
        pointerDownPos = remaining;
        prevPinchDist = 0;
        prevPinchMid = null;
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (propsRef.current.isTitleBackdrop || isAnimatingRef.current) return;
      e.preventDefault();
      const cam = cameraRef.current;
      cam.panActive = false;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const nextZoom = Math.max(0.55, Math.min(2.2, cam.zoom * factor));

      const rect = canvas.getBoundingClientRect();
      const localX = e.clientX - rect.left - cssWidth * 0.5;
      const localY = e.clientY - rect.top - cssHeight * 0.5;
      const worldBeforeX = localX / cam.zoom + cam.x;
      const worldBeforeY = localY / cam.zoom + cam.y;

      cam.zoom = nextZoom;
      cam.x = worldBeforeX - localX / nextZoom;
      cam.y = worldBeforeY - localY / nextZoom;
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointercancel', handlePointerUp);
    canvas.addEventListener('wheel', handleWheel, { passive: false });

    let rafId = 0;
    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(rawDt, 0.05);
      const timeSec = now / 1000;

      const {
        gameState: gs,
        pack: wp,
        reachableMap: reachMap,
        attackableKeys: atkKeys,
        spellTargetKeys: spellKeys,
        isTitleBackdrop: titleMode,
        tweenSpeedMultiplier: speedMult,
        onTweenComplete: completeTweenCb,
        onCombatAnimComplete: completeCombatCb,
      } = propsRef.current;

      const cam = cameraRef.current;
      if (titleMode) {
        cam.x += Math.sin(timeSec * 0.5) * 0.08;
        cam.y += Math.cos(timeSec * 0.4) * 0.05;
      } else if (cam.panActive) {
        cam.panElapsed += dt;
        const t = Math.min(1, cam.panElapsed / CAMERA_PAN_DURATION_SEC);
        const eased = easeOutCubic(t);
        cam.x = cam.panStartX + (cam.panEndX - cam.panStartX) * eased;
        cam.y = cam.panStartY + (cam.panEndY - cam.panStartY) * eased;
        if (t >= 1) {
          cam.panActive = false;
        }
      }

      // Advance movement tween
      const unitOverrides = new Map<string, Point2D>();
      const tw = tweenStateRef.current;
      if (tw && !tw.completed) {
        tw.elapsedMs += dt * 1000 * speedMult;
        const segments = tw.path.length - 1;
        const totalMs = Math.max(1, segments * MS_PER_HEX);
        const rawProgress = Math.min(1, tw.elapsedMs / totalMs);
        const exactSegment = rawProgress * segments;
        const segIdx = Math.min(segments - 1, Math.floor(exactSegment));
        const segT = easeOutCubic(exactSegment - segIdx);

        const pA = hexToPixel(tw.path[segIdx], HEX_SIZE);
        const pB = hexToPixel(tw.path[segIdx + 1], HEX_SIZE);
        unitOverrides.set(tw.unitId, {
          x: pA.x + (pB.x - pA.x) * segT,
          y: pA.y + (pB.y - pA.y) * segT,
        });

        if (rawProgress >= 1) {
          tw.completed = true;
          isAnimatingRef.current = false;
          completeTweenCb(tw.id);
        }
      }

      // Advance combat tween (lunge/projectile + knockback slide + poof)
      let projectilePos: Point2D | null = null;
      let sparkArcLine: { from: Point2D; to: Point2D } | null = null;
      const ca = combatAnimRef.current;
      if (ca && !ca.completed) {
        ca.elapsedMs += dt * 1000 * speedMult;
        const strikeT = Math.min(1, ca.elapsedMs / COMBAT_STRIKE_MS);
        const atkPt = hexToPixel(ca.data.attackerCoord, HEX_SIZE);
        const defPt = hexToPixel(ca.data.defenderCoord, HEX_SIZE);

        if (ca.data.isRanged && ca.elapsedMs <= COMBAT_STRIKE_MS) {
          const projT = easeOutCubic(strikeT);
          projectilePos = {
            x: atkPt.x + (defPt.x - atkPt.x) * projT,
            y: atkPt.y + (defPt.y - atkPt.y) * projT,
          };
        } else if (!ca.data.isRanged && ca.elapsedMs <= COMBAT_STRIKE_MS) {
          const lungeAmt = Math.sin(strikeT * Math.PI) * 0.46;
          unitOverrides.set(ca.data.attackerId, {
            x: atkPt.x + (defPt.x - atkPt.x) * lungeAmt,
            y: atkPt.y + (defPt.y - atkPt.y) * lungeAmt,
          });
        }

        if (
          ca.data.sparkArc &&
          ca.elapsedMs >= 110 &&
          ca.elapsedMs <= COMBAT_STRIKE_MS + 70
        ) {
          sparkArcLine = {
            from: hexToPixel(ca.data.sparkArc.from, HEX_SIZE),
            to: hexToPixel(ca.data.sparkArc.to, HEX_SIZE),
          };
        }

        if (ca.data.knockbackSlide && ca.elapsedMs >= COMBAT_STRIKE_MS) {
          const kbT = easeOutCubic(
            Math.min(1, (ca.elapsedMs - COMBAT_STRIKE_MS) / COMBAT_KNOCKBACK_MS)
          );
          const fromPt = hexToPixel(ca.data.knockbackSlide.from, HEX_SIZE);
          const toPt = hexToPixel(ca.data.knockbackSlide.to, HEX_SIZE);
          unitOverrides.set(ca.data.knockbackSlide.unitId, {
            x: fromPt.x + (toPt.x - fromPt.x) * kbT,
            y: fromPt.y + (toPt.y - fromPt.y) * kbT,
          });
        }

        if (!ca.poofsSpawned && ca.elapsedMs >= COMBAT_STRIKE_MS * 0.72) {
          ca.poofsSpawned = true;
          for (const dp of ca.data.defeatedPositions) {
            const p = hexToPixel({ q: dp.q, r: dp.r }, HEX_SIZE);
            poofsRef.current.push({ x: p.x, y: p.y, age: 0, duration: 0.45 });
          }
        }

        if (ca.elapsedMs >= ca.totalMs) {
          ca.completed = true;
          isAnimatingRef.current = false;
          completeCombatCb(ca.data.id);
        }
      }

      // Paint background void
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!cachedBgGrad || cachedBgW !== cssWidth || cachedBgH !== cssHeight) {
        cachedBgGrad = ctx.createRadialGradient(
          cssWidth * 0.5,
          cssHeight * 0.42,
          40,
          cssWidth * 0.5,
          cssHeight * 0.5,
          Math.max(cssWidth, cssHeight) * 0.85
        );
        cachedBgGrad.addColorStop(0, '#162442');
        cachedBgGrad.addColorStop(1, wp.palette.voidBg);
        cachedBgW = cssWidth;
        cachedBgH = cssHeight;
      }
      ctx.fillStyle = cachedBgGrad;
      ctx.fillRect(0, 0, cssWidth, cssHeight);

      if (cachedTilesRef !== gs.tiles || cachedAssetRev !== getAssetRevision()) {
        cachedAssetRev = getAssetRevision();
        rebuildStaticTerrainCaches(gs, wp);
      }

      ctx.save();
      ctx.translate(cssWidth * 0.5, cssHeight * 0.5);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // ================================================================
      // LAYER 1: Base hex terrain fill & subtle Frostwood palette shading
      // ================================================================
      ctx.drawImage(
        baseCacheCanvas,
        terrainBounds.minX,
        terrainBounds.minY,
        terrainBounds.width,
        terrainBounds.height
      );

      // ================================================================
      // LAYER 2: Warmth Aura indicator (golden inner-edge shimmer)
      // ================================================================
      if (!titleMode) {
        const shimmer = 0.28 + Math.sin(timeSec * 2.4) * 0.08;
        ctx.strokeStyle = `rgba(255, 184, 48, ${shimmer})`;
        ctx.lineWidth = 2.2;
        for (const key of gs.orderedKeys) {
          if (gs.warmthMap[key] && gs.fog[key] !== 'unexplored') {
            const center = hexToPixel(gs.tiles[key].coord, HEX_SIZE);
            traceHexPath(ctx, center, HEX_SIZE - 4.2);
            ctx.stroke();
          }
        }
      }

      // ================================================================
      // LAYER 3: Reachable hexes, Attackable reticles, Spell targets & Selection
      // ================================================================
      if (!titleMode) {
        if (gs.mode !== 'spell_targeting') {
          for (const rKey of Object.keys(reachMap)) {
            const rTile = gs.tiles[rKey];
            if (!rTile) continue;
            const center = hexToPixel(rTile.coord, HEX_SIZE);
            traceHexPath(ctx, center, HEX_SIZE - 2.4);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(125, 211, 252, 0.82)';
            ctx.lineWidth = 1.9;
            ctx.stroke();
          }

          // Glowing amber target reticles on attackable visible enemies
          const atkPulse = 0.72 + Math.sin(timeSec * 5) * 0.25;
          for (const aKey of atkKeys) {
            const aTile = gs.tiles[aKey];
            if (!aTile) continue;
            const c = hexToPixel(aTile.coord, HEX_SIZE);
            traceHexPath(ctx, c, HEX_SIZE - 2.6);
            ctx.fillStyle = 'rgba(251, 113, 133, 0.16)';
            ctx.fill();
            ctx.strokeStyle = `rgba(255, 184, 48, ${atkPulse})`;
            ctx.lineWidth = 2.6;
            ctx.stroke();
          }
        } else if (gs.activeSpellId === 'golden_fruit_bonk') {
          for (const sKey of spellKeys) {
            const sTile = gs.tiles[sKey];
            if (!sTile) continue;
            const c = hexToPixel(sTile.coord, HEX_SIZE);
            traceHexPath(ctx, c, HEX_SIZE - 2.4);
            ctx.fillStyle = 'rgba(125, 211, 252, 0.22)';
            ctx.fill();
            ctx.strokeStyle = '#FFB830';
            ctx.lineWidth = 2.6;
            ctx.stroke();
          }
        }

        if (gs.selectedHexKey && gs.tiles[gs.selectedHexKey]) {
          const selCenter = hexToPixel(gs.tiles[gs.selectedHexKey].coord, HEX_SIZE);
          traceHexPath(ctx, selCenter, HEX_SIZE - 1.4);
          ctx.strokeStyle = '#F8FAFC';
          ctx.lineWidth = 2.6;
          ctx.stroke();
        }
      }

      // ================================================================
      // LAYER 4: Terrain props (Pines, Sanctuaries, Ruins, Frozen Lakes)
      // ================================================================
      ctx.drawImage(
        propsCacheCanvas,
        terrainBounds.minX,
        terrainBounds.minY,
        terrainBounds.width,
        terrainBounds.height
      );

      // ================================================================
      // LAYER 5: Explored Fog dimming overlay
      // ================================================================
      if (!titleMode) {
        ctx.fillStyle = 'rgba(10, 17, 36, 0.46)';
        for (const key of gs.orderedKeys) {
          if (gs.fog[key] === 'explored') {
            const center = hexToPixel(gs.tiles[key].coord, HEX_SIZE);
            traceHexPath(ctx, center, HEX_SIZE - 0.6);
            ctx.fill();
          }
        }
      }

      // ================================================================
      // LAYER 6: Units (Player always; enemy/neutral ONLY on 'visible' hexes)
      // ================================================================
      for (const unit of gs.units) {
        const override = unitOverrides.get(unit.id);
        const effectiveCoord = override
          ? pixelToHex(override.x, override.y, HEX_SIZE)
          : { q: unit.q, r: unit.r };
        const uKey = hexKey(effectiveCoord);
        if (!titleMode && unit.owner !== 'player' && gs.fog[uKey] !== 'visible') {
          continue;
        }
        const def = wp.unitDefinitions[unit.typeId];
        if (!def) continue;

        const center = override ?? hexToPixel({ q: unit.q, r: unit.r }, HEX_SIZE);
        const isSelected = !titleMode && gs.selectedUnitId === unit.id;

        drawUnitDualMode(
          ctx,
          unit,
          def,
          center,
          wp,
          timeSec,
          isSelected,
          spriteCacheRef.current
        );
      }

      // Projectile & Spark-Chain arc during combat animation
      if (projectilePos) {
        ctx.save();
        ctx.fillStyle = '#7DD3FC';
        ctx.shadowColor = '#38BDF8';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(projectilePos.x, projectilePos.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (sparkArcLine) {
        ctx.save();
        ctx.strokeStyle = '#7DD3FC';
        ctx.lineWidth = 3;
        ctx.beginPath();
        const mx = (sparkArcLine.from.x + sparkArcLine.to.x) * 0.5 + 8;
        const my = (sparkArcLine.from.y + sparkArcLine.to.y) * 0.5 - 8;
        ctx.moveTo(sparkArcLine.from.x, sparkArcLine.from.y);
        ctx.lineTo(mx, my);
        ctx.lineTo(sparkArcLine.to.x, sparkArcLine.to.y);
        ctx.stroke();
        ctx.restore();
      }

      // ================================================================
      // LAYER 7: Movement preview curve & Combat knockback preview arrow
      // ================================================================
      if (!titleMode && gs.previewMove && !unitOverrides.size) {
        const movingUnit = gs.units.find((u) => u.id === gs.previewMove?.unitId);
        if (movingUnit && gs.previewMove.path.length > 0) {
          const pts: Point2D[] = [
            hexToPixel({ q: movingUnit.q, r: movingUnit.r }, HEX_SIZE),
            ...gs.previewMove.path.map((c) => hexToPixel(c, HEX_SIZE)),
          ];

          ctx.save();
          ctx.strokeStyle =
            gs.previewMove.chillPenaltySteps > 0 ? '#7DD3FC' : '#FFB830';
          ctx.lineWidth = 3.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.setLineDash([7, 6]);
          ctx.lineDashOffset = -timeSec * 24;
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) {
            if (i < pts.length - 1) {
              const midX = (pts[i].x + pts[i + 1].x) * 0.5;
              const midY = (pts[i].y + pts[i + 1].y) * 0.5;
              ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
            } else {
              ctx.lineTo(pts[i].x, pts[i].y);
            }
          }
          ctx.stroke();

          const dest = pts[pts.length - 1];
          const pulseR = 13 + Math.sin(timeSec * 5) * 2;
          ctx.setLineDash([]);
          ctx.strokeStyle = '#FFB830';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(dest.x, dest.y, pulseR, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = 'rgba(255, 184, 48, 0.22)';
          ctx.beginPath();
          ctx.arc(dest.x, dest.y, pulseR - 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      if (!titleMode && gs.previewCombat && !ca) {
        const defUnit = gs.units.find(
          (u) => u.id === gs.previewCombat?.defenderId
        );
        if (defUnit) {
          const defPt = hexToPixel({ q: defUnit.q, r: defUnit.r }, HEX_SIZE);
          const kb = gs.previewCombat.knockback;
          if (kb.kind === 'push' || kb.kind === 'mist') {
            const toPt = hexToPixel(kb.toCoord, HEX_SIZE);
            drawGoldenArrow(ctx, defPt, toPt, kb.kind === 'mist');
          } else if (kb.kind === 'bonk') {
            ctx.save();
            ctx.strokeStyle = '#FFB830';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            for (let i = 0; i < 8; i++) {
              const ang = (i * Math.PI) / 4;
              ctx.moveTo(defPt.x + Math.cos(ang) * 14, defPt.y + Math.sin(ang) * 14);
              ctx.lineTo(defPt.x + Math.cos(ang) * 21, defPt.y + Math.sin(ang) * 21);
            }
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // ================================================================
      // LAYER 8: Unexplored Fog of War layer
      // ================================================================
      if (!titleMode) {
        ctx.fillStyle = '#0D162B';
        ctx.strokeStyle = 'rgba(71, 102, 150, 0.14)';
        ctx.lineWidth = 1;
        for (const key of gs.orderedKeys) {
          if (gs.fog[key] === 'unexplored') {
            const center = hexToPixel(gs.tiles[key].coord, HEX_SIZE);
            traceHexPath(ctx, center, HEX_SIZE - 0.2);
            ctx.fill();
            ctx.stroke();
          }
        }
      }

      // ================================================================
      // LAYER 9 (World): Sanctuary glow & tier pips, Beacons, Poofs, Popups
      // ================================================================
      const embers = emberPoolRef.current;
      for (let i = 0; i < embers.length; i++) {
        const em = embers[i];
        em.life += dt;
        if (em.life >= em.maxLife) {
          em.life = 0;
          em.x = (Math.random() - 0.5) * 34;
          em.y = 4;
        }
      }

      for (const key of gs.orderedKeys) {
        const tile = gs.tiles[key];
        if (
          tile.terrainId === 'sunfruit_sanctuary' &&
          (titleMode || gs.fog[key] !== 'unexplored')
        ) {
          const sc = hexToPixel(tile.coord, HEX_SIZE);
          const pulse = 0.85 + Math.sin(timeSec * 2.4 + sc.x * 0.02) * 0.15;
          const glowR = HEX_SIZE * 1.45 * pulse;
          ctx.drawImage(
            glowSpriteCanvas,
            sc.x - glowR,
            sc.y - glowR,
            glowR * 2,
            glowR * 2
          );

          for (let i = 0; i < 4; i++) {
            const em = embers[(i + Math.abs(Math.round(sc.x))) % embers.length];
            const progress = em.life / em.maxLife;
            ctx.fillStyle = `rgba(255, 206, 102, ${(1 - progress) * em.alpha})`;
            ctx.beginPath();
            ctx.arc(sc.x + em.x * 0.55, sc.y - progress * 24, 1.6, 0, Math.PI * 2);
            ctx.fill();
          }

          // Tier indicator pips for player & rival owned sanctuaries
          if (tile.owner === 'player' || tile.owner === 'rival') {
            const tier = gs.sanctuaryTiers[key] ?? 1;
            const pipColor = tile.owner === 'player' ? '#FFB830' : '#FB7185';
            for (let t = 0; t < tier; t++) {
              const px = sc.x + (t - (tier - 1) * 0.5) * 7;
              ctx.fillStyle = pipColor;
              ctx.strokeStyle = '#0B1326';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.arc(px, sc.y - 21, 2.7, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
        }
      }

      // Active Aurora Flare Warmth Beacons
      if (!titleMode) {
        for (const beacon of gs.warmthBeacons) {
          if (beacon.expiresOnTurn <= gs.turn) continue;
          const bc = hexToPixel({ q: beacon.q, r: beacon.r }, HEX_SIZE);
          const rPulse = 18 + Math.sin(timeSec * 4) * 3;
          ctx.save();
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(bc.x, bc.y, rPulse, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255, 184, 48, 0.25)';
          ctx.beginPath();
          ctx.arc(bc.x, bc.y, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Tumble-Poof defeat sparkles
      poofsRef.current = poofsRef.current.filter((p) => {
        p.age += dt;
        if (p.age >= p.duration) return false;
        const prog = p.age / p.duration;
        ctx.save();
        ctx.globalAlpha = 1 - prog;
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + prog * 1.4;
          const dist = 6 + prog * 22;
          ctx.fillStyle = i % 2 === 0 ? '#F8FAFC' : '#FFB830';
          ctx.beginPath();
          ctx.arc(
            p.x + Math.cos(ang) * dist,
            p.y + Math.sin(ang) * dist,
            3 * (1 - prog * 0.5),
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        ctx.restore();
        return true;
      });

      // 450ms Golden Fruit Bonk overhead drop + bounce flash
      const se = spellEffectRef.current;
      if (se && !se.completed) {
        se.elapsedMs += dt * 1000;
        const prog = Math.min(1, se.elapsedMs / se.durationMs);
        const tc = hexToPixel(se.data.targetCoord, HEX_SIZE);

        ctx.save();
        if (prog < 0.58) {
          const dropT = prog / 0.58;
          const easeIn = dropT * dropT;
          const fy = tc.y - (1 - easeIn) * 72;
          ctx.fillStyle = '#FFB830';
          ctx.strokeStyle = '#0B1326';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(tc.x, fy, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FEF3C7';
          ctx.beginPath();
          ctx.arc(tc.x - 3, fy - 3, 3.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const bounceT = (prog - 0.58) / 0.42;
          const arcY = tc.y - Math.sin(bounceT * Math.PI) * 24;
          const ringR = 10 + bounceT * 26;
          ctx.globalAlpha = 1 - bounceT;
          ctx.strokeStyle = '#FFB830';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(tc.x, tc.y, ringR, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = '#FFB830';
          ctx.beginPath();
          ctx.arc(tc.x + bounceT * 14, arcY, 7 * (1 - bounceT * 0.4), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        if (prog >= 1) {
          se.completed = true;
          propsRef.current.onSpellEffectComplete?.(se.data.id);
        }
      }

      // Floating combat / harvest / spotted badges
      badgesRef.current = badgesRef.current.filter((badge) => {
        badge.age += dt;
        if (badge.age >= badge.duration) return false;
        const prog = badge.age / badge.duration;
        const alpha = prog < 0.72 ? 1 : 1 - (prog - 0.72) / 0.28;
        const by = badge.y - prog * 22;
        const bgColor =
          badge.tone === 'damage' || badge.tone === 'spotted'
            ? '#FB7185'
            : badge.tone === 'heal'
            ? '#34D399'
            : badge.tone === 'glimmer' || badge.tone === 'xp'
            ? '#7DD3FC'
            : '#FFB830';

        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
        const textW = Math.max(46, ctx.measureText(badge.text).width + 16);
        ctx.fillStyle = bgColor;
        ctx.strokeStyle = '#0B1326';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.roundRect(badge.x - textW * 0.5, by - 11, textW, 22, 11);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#0B1326';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge.text, badge.x, by);
        ctx.restore();
        return true;
      });

      ctx.restore();

      // ================================================================
      // LAYER 9 (Screen): Ambient snow particles
      // ================================================================
      const snow = snowPoolRef.current;
      ctx.fillStyle = '#E2EEFF';
      for (let i = 0; i < snow.length; i++) {
        const s = snow[i];
        s.x += (s.vx + Math.sin(timeSec * 1.1 + s.phase) * 8) * dt;
        s.y += s.vy * dt;
        if (s.y > cssHeight + 6) {
          s.y = -6;
          s.x = Math.random() * cssWidth;
        }
        if (s.x < -6) {
          s.x = cssWidth + 6;
        } else if (s.x > cssWidth + 6) {
          s.x = -6;
        }
        ctx.globalAlpha = s.alpha;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      unsubAssets();
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointercancel', handlePointerUp);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden"
      data-testid="board-container"
    >
      <canvas
        ref={canvasRef}
        data-testid="frostwood-canvas"
        aria-label="Frostwood 12 by 12 tactical hex map"
        className="block w-full h-full cursor-grab active:cursor-grabbing"
      />
    </div>
  );
}

function drawGoldenArrow(
  ctx: CanvasRenderingContext2D,
  from: Point2D,
  to: Point2D,
  isMist: boolean
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ux = dx / len;
  const uy = dy / len;
  const startX = from.x + ux * 18;
  const startY = from.y + uy * 18;
  const endX = to.x - ux * 12;
  const endY = to.y - uy * 12;
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.strokeStyle = isMist ? '#7DD3FC' : '#FFB830';
  ctx.fillStyle = isMist ? '#7DD3FC' : '#FFB830';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  if (isMist) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(endX + Math.cos(angle) * 5, endY + Math.sin(angle) * 5);
  ctx.lineTo(
    endX - Math.cos(angle - 0.55) * 9,
    endY - Math.sin(angle - 0.55) * 9
  );
  ctx.lineTo(
    endX - Math.cos(angle + 0.55) * 9,
    endY - Math.sin(angle + 0.55) * 9
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function traceHexPath(
  ctx: CanvasRenderingContext2D,
  center: Point2D,
  size: number
): void {
  const corners = getHexCorners(center, size);
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < 6; i++) {
    ctx.lineTo(corners[i].x, corners[i].y);
  }
  ctx.closePath();
}

function drawHexBaseLayer(
  ctx: CanvasRenderingContext2D,
  tile: HexTile,
  center: Point2D,
  size: number,
  pack: WorldPack
): void {
  traceHexPath(ctx, center, size - 0.8);

  const grad = ctx.createLinearGradient(
    center.x - size * 0.6,
    center.y - size * 0.7,
    center.x + size * 0.6,
    center.y + size * 0.7
  );

  if (tile.terrainId === 'frozen_lake') {
    grad.addColorStop(0, '#13314F');
    grad.addColorStop(1, '#1E4E79');
  } else if (tile.terrainId === 'sunfruit_sanctuary') {
    grad.addColorStop(0, '#243154');
    grad.addColorStop(1, '#3D3B46');
  } else {
    grad.addColorStop(0, pack.palette.terrainDark);
    grad.addColorStop(1, pack.palette.terrainLight);
  }

  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = pack.palette.hexStroke;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  if (tile.terrainId === 'snow') {
    ctx.strokeStyle = 'rgba(203, 224, 255, 0.14)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(center.x - 4, center.y + 8, 11, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
}

function drawHexPropsLayer(
  ctx: CanvasRenderingContext2D,
  tile: HexTile,
  center: Point2D,
  pack: WorldPack
): void {
  const propAssetId = getTerrainPropAssetId(tile.terrainId);
  const propCanvas = propAssetId
    ? getSpriteCanvas(pack.id, propAssetId, 'player')
    : null;

  if (propCanvas) {
    if (tile.terrainId === 'sunfruit_sanctuary') {
      ctx.strokeStyle =
        tile.owner === 'player'
          ? pack.palette.playerTeam
          : tile.owner === 'rival'
          ? pack.palette.rivalTeam
          : 'rgba(255, 184, 48, 0.72)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(center.x, center.y + 2, 16, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.drawImage(propCanvas, center.x - 16, center.y - 16, 32, 32);
    if (tile.terrainId === 'ancient_ruins' && !tile.ruinsLooted) {
      ctx.fillStyle = pack.palette.glimmerAccent;
      ctx.beginPath();
      ctx.arc(center.x, center.y + 4, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (tile.terrainId === 'frosted_pine') {
    drawPineCluster(ctx, center);
  } else if (tile.terrainId === 'frozen_lake') {
    drawFrozenLakeCracks(ctx, center);
  } else if (tile.terrainId === 'ancient_ruins') {
    drawAncientRuins(ctx, center, tile.ruinsLooted, pack.palette.glimmerAccent);
  } else if (tile.terrainId === 'sunfruit_sanctuary') {
    drawSunFruitSanctuary(ctx, center, tile.owner, pack);
  }
}

function drawPineCluster(ctx: CanvasRenderingContext2D, c: Point2D): void {
  const trees = [
    { x: c.x - 8, y: c.y + 4, s: 0.82 },
    { x: c.x + 8, y: c.y + 5, s: 0.78 },
    { x: c.x, y: c.y - 4, s: 1.0 },
  ];
  for (const t of trees) {
    const h = 15 * t.s;
    const w = 10 * t.s;
    ctx.fillStyle = '#153147';
    ctx.beginPath();
    ctx.moveTo(t.x, t.y - h);
    ctx.lineTo(t.x + w, t.y + 4);
    ctx.lineTo(t.x - w, t.y + 4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#93C5FD';
    ctx.beginPath();
    ctx.moveTo(t.x, t.y - h);
    ctx.lineTo(t.x + w * 0.55, t.y - h * 0.28);
    ctx.lineTo(t.x - w * 0.45, t.y - h * 0.22);
    ctx.closePath();
    ctx.fill();
  }
}

function drawFrozenLakeCracks(ctx: CanvasRenderingContext2D, c: Point2D): void {
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.44)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(c.x - 14, c.y - 6);
  ctx.lineTo(c.x - 2, c.y + 1);
  ctx.lineTo(c.x + 12, c.y - 4);
  ctx.moveTo(c.x - 2, c.y + 1);
  ctx.lineTo(c.x + 4, c.y + 12);
  ctx.stroke();

  ctx.fillStyle = 'rgba(224, 242, 254, 0.24)';
  ctx.beginPath();
  ctx.ellipse(c.x - 6, c.y - 10, 7, 2.2, -0.35, 0, Math.PI * 2);
  ctx.fill();
}

function drawAncientRuins(
  ctx: CanvasRenderingContext2D,
  c: Point2D,
  looted: boolean,
  glimmerColor: string
): void {
  ctx.fillStyle = '#64748B';
  ctx.fillRect(c.x - 11, c.y - 6, 4.5, 14);
  ctx.fillRect(c.x + 6.5, c.y - 9, 4.5, 17);
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(c.x - 12, c.y - 9, 13, 3.5);

  if (!looted) {
    ctx.fillStyle = glimmerColor;
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - 4);
    ctx.lineTo(c.x + 4.5, c.y + 3);
    ctx.lineTo(c.x, c.y + 10);
    ctx.lineTo(c.x - 4.5, c.y + 3);
    ctx.closePath();
    ctx.fill();
  }
}

function drawSunFruitSanctuary(
  ctx: CanvasRenderingContext2D,
  c: Point2D,
  owner: 'player' | 'rival' | 'neutral',
  pack: WorldPack
): void {
  ctx.strokeStyle =
    owner === 'player'
      ? pack.palette.playerTeam
      : owner === 'rival'
      ? pack.palette.rivalTeam
      : 'rgba(255, 184, 48, 0.72)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(c.x, c.y + 2, 16, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#78350F';
  ctx.fillRect(c.x - 2.5, c.y + 1, 5, 10);

  ctx.fillStyle = '#FFB830';
  ctx.beginPath();
  ctx.arc(c.x, c.y - 4, 8.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FEF3C7';
  ctx.beginPath();
  ctx.arc(c.x - 2.2, c.y - 6.2, 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawUnitDualMode(
  ctx: CanvasRenderingContext2D,
  unit: UnitInstance,
  def: UnitDefinition,
  center: Point2D,
  pack: WorldPack,
  timeSec: number,
  isSelected: boolean,
  spriteCache: Map<string, HTMLImageElement>
): void {
  const teamColor =
    unit.owner === 'player'
      ? pack.palette.playerTeam
      : unit.owner === 'enemy'
      ? pack.palette.rivalTeam
      : '#CBD5E1';
  const bobY = def.isHero ? Math.sin(timeSec * 3.2) * 2 : 0;
  const cy = center.y - 2 + bobY;

  ctx.save();

  if (unit.owner === 'player' && unit.mp <= 0 && unit.hasActed) {
    ctx.globalAlpha = 0.72;
  }

  if (isSelected) {
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(center.x, cy, 20.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(center.x, cy, 16.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(center.x, cy, 16.5, 0, Math.PI * 2);
  ctx.stroke();

  const unitAssetId = getUnitAssetId(unit.typeId);
  const spriteCanvas = unitAssetId
    ? getSpriteCanvas(pack.id, unitAssetId, unit.owner)
    : null;
  const cachedImg = def.spriteUrl ? spriteCache.get(def.spriteUrl) : undefined;
  if (spriteCanvas) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(center.x, cy, 14, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(spriteCanvas, center.x - 14, cy - 14, 28, 28);
    ctx.restore();
  } else if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(center.x, cy, 14, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(cachedImg, center.x - 14, cy - 14, 28, 28);
    ctx.restore();
  } else {
    drawProceduralUnitIcon(ctx, def.iconId, center.x, cy, unit.owner, timeSec);
  }

  // Spinning star icon when Dazed
  if (unit.isDazed) {
    for (let s = 0; s < 3; s++) {
      const ang = timeSec * 4.5 + (s * Math.PI * 2) / 3;
      const sx = center.x + Math.cos(ang) * 11;
      const sy = cy - 19 + Math.sin(ang) * 3.5;
      ctx.fillStyle = '#FFB830';
      ctx.beginPath();
      ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Micro HP bar
  const hpRatio = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
  const barW = 24;
  const barH = 3.5;
  const barX = center.x - barW * 0.5;
  const barY = center.y + 16;
  ctx.fillStyle = '#090F1E';
  ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
  ctx.fillStyle = unit.owner === 'player' ? '#38BDF8' : '#FB7185';
  ctx.fillRect(barX, barY, barW * hpRatio, barH);

  // Micro MP pips for player units
  if (unit.owner === 'player' && unit.maxMp > 0) {
    const pipSpacing = 5.5;
    const totalW = (unit.maxMp - 1) * pipSpacing;
    const startX = center.x - totalW * 0.5;
    const pipY = barY + 6.5;
    for (let i = 0; i < unit.maxMp; i++) {
      ctx.fillStyle = i < unit.mp ? '#FFB830' : '#334155';
      ctx.beginPath();
      ctx.arc(startX + i * pipSpacing, pipY, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawProceduralUnitIcon(
  ctx: CanvasRenderingContext2D,
  iconId: string,
  cx: number,
  cy: number,
  owner: 'player' | 'enemy' | 'neutral',
  timeSec: number
): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (iconId === 'luma') {
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 15);
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    glow.addColorStop(0.65, 'rgba(186, 230, 253, 0.35)');
    glow.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 15, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 3);
    ctx.lineTo(cx - 9, cy - 11);
    ctx.lineTo(cx - 2, cy - 6);
    ctx.arc(cx, cy, 7.5, -Math.PI * 0.4, Math.PI * 1.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + 2, cy - 6);
    ctx.lineTo(cx + 9, cy - 11);
    ctx.lineTo(cx + 7, cy - 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(cx - 2.6, cy - 1, 1.3, 0, Math.PI * 2);
    ctx.arc(cx + 2.6, cy - 1, 1.3, 0, Math.PI * 2);
    ctx.fill();

    const lantern = 0.85 + Math.sin(timeSec * 4) * 0.15;
    ctx.fillStyle = '#FFB830';
    ctx.beginPath();
    ctx.arc(cx, cy + 4, 2.5 * lantern, 0, Math.PI * 2);
    ctx.fill();
  } else if (iconId === 'puff_scout') {
    ctx.fillStyle = owner === 'player' ? '#E0F2FE' : '#FFE4E6';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy + 1, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = owner === 'player' ? '#38BDF8' : '#FB7185';
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy - 3);
    ctx.lineTo(cx + 2, cy - 10);
    ctx.lineTo(cx + 7, cy - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFB830';
    ctx.beginPath();
    ctx.moveTo(cx + 2, cy);
    ctx.lineTo(cx + 8, cy + 1.5);
    ctx.lineTo(cx + 2, cy + 3);
    ctx.closePath();
    ctx.fill();
  } else if (iconId === 'bark_guard') {
    ctx.fillStyle = owner === 'player' ? '#78350F' : '#881337';
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 7);
    ctx.lineTo(cx + 7, cy - 7);
    ctx.lineTo(cx + 6.5, cy + 2);
    ctx.lineTo(cx, cy + 9.5);
    ctx.lineTo(cx - 6.5, cy + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx, cy + 6);
    ctx.moveTo(cx - 4, cy - 1);
    ctx.lineTo(cx + 4, cy - 1);
    ctx.stroke();
  } else if (iconId === 'frost_slinger') {
    ctx.strokeStyle = owner === 'player' ? '#BAE6FD' : '#FECDD3';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx - 2, cy, 8.5, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + 1, cy - 8);
    ctx.lineTo(cx + 1, cy + 8);
    ctx.stroke();

    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.moveTo(cx + 9, cy);
    ctx.lineTo(cx - 4, cy - 2.6);
    ctx.lineTo(cx - 4, cy + 2.6);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = owner === 'player' ? '#CBD5E1' : '#FDA4AF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy + 2, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx - 6, cy - 3, 5, Math.PI * 0.3, Math.PI * 1.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 6, cy - 3, 5, -Math.PI * 0.45, Math.PI * 0.7);
    ctx.stroke();
  }

  ctx.restore();
}
