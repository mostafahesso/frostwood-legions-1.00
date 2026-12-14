import { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Shield, Sparkles } from 'lucide-react';
import { playAttack, playBonk, playChime } from '../engine/audio';
import type { CombatCutsceneScript } from '../engine/combat';
import {
  getSpriteCanvas,
  getStageBackdropAssetId,
  getUnitAssetId,
} from '../renderer/spriteLoader';
import type { WorldPack } from '../worlds/types';

export interface CombatCutsceneProps {
  script: CombatCutsceneScript;
  pack: WorldPack;
  isFast?: boolean;
  onComplete: () => void;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function easeInOutQuad(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5
    ? 2 * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
}

function drawTerrainHalf(
  ctx: CanvasRenderingContext2D,
  terrainId: string,
  x: number,
  y: number,
  w: number,
  h: number,
  worldId: string
): void {
  const assetId = getStageBackdropAssetId(terrainId);
  const backdrop = getSpriteCanvas(worldId, assetId, 'player');

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  if (backdrop) {
    const scale = Math.max((w * 2) / backdrop.width, h / backdrop.height);
    const drawW = backdrop.width * scale;
    const drawH = backdrop.height * scale;
    const dx = x === 0 ? 0 : x - (drawW - w);
    const dy = (h - drawH) * 0.5;
    ctx.drawImage(backdrop, dx, dy, drawW, drawH);
  } else {
    const skyGrad = ctx.createLinearGradient(x, y, x, y + h);
    if (terrainId === 'sunfruit_sanctuary') {
      skyGrad.addColorStop(0, '#1B2848');
      skyGrad.addColorStop(0.62, '#2B3B5E');
      skyGrad.addColorStop(1, '#1A243C');
    } else if (terrainId === 'frosted_pine') {
      skyGrad.addColorStop(0, '#0E1C36');
      skyGrad.addColorStop(0.6, '#172E4E');
      skyGrad.addColorStop(1, '#122238');
    } else {
      skyGrad.addColorStop(0, '#12203E');
      skyGrad.addColorStop(0.65, '#1D3358');
      skyGrad.addColorStop(1, '#172844');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(x, y, w, h);

    // Distant twilight mountains
    ctx.fillStyle = 'rgba(13, 24, 48, 0.72)';
    ctx.beginPath();
    ctx.moveTo(x - 10, h * 0.72);
    ctx.lineTo(x + w * 0.28, h * 0.38);
    ctx.lineTo(x + w * 0.62, h * 0.6);
    ctx.lineTo(x + w * 0.88, h * 0.42);
    ctx.lineTo(x + w + 10, h * 0.72);
    ctx.closePath();
    ctx.fill();

    // Stylized pine trees / sanctuary silhouettes
    const treeCount = terrainId === 'frosted_pine' ? 5 : 3;
    for (let i = 0; i < treeCount; i += 1) {
      const tx = x + w * (0.14 + (i / Math.max(1, treeCount - 1)) * 0.72);
      const th = h * (0.22 + (i % 2) * 0.06);
      const baseY = h * 0.7;
      ctx.fillStyle =
        terrainId === 'sunfruit_sanctuary' ? '#243C4A' : '#1B3A4B';
      ctx.beginPath();
      ctx.moveTo(tx, baseY - th);
      ctx.lineTo(tx - th * 0.34, baseY);
      ctx.lineTo(tx + th * 0.34, baseY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(226, 242, 255, 0.55)';
      ctx.beginPath();
      ctx.moveTo(tx, baseY - th);
      ctx.lineTo(tx - th * 0.16, baseY - th * 0.48);
      ctx.lineTo(tx + th * 0.16, baseY - th * 0.48);
      ctx.closePath();
      ctx.fill();
    }

    if (terrainId === 'sunfruit_sanctuary') {
      const glow = ctx.createRadialGradient(
        x + w * 0.5,
        h * 0.66,
        6,
        x + w * 0.5,
        h * 0.66,
        w * 0.55
      );
      glow.addColorStop(0, 'rgba(255, 184, 48, 0.36)');
      glow.addColorStop(1, 'rgba(255, 184, 48, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x, y, w, h);
    }

    // Snow bank foreground
    const groundGrad = ctx.createLinearGradient(x, h * 0.68, x, h);
    groundGrad.addColorStop(0, '#CBDDF5');
    groundGrad.addColorStop(0.28, '#93B4D8');
    groundGrad.addColorStop(1, '#36527A');
    ctx.fillStyle = groundGrad;
    ctx.beginPath();
    ctx.moveTo(x - 4, h * 0.71);
    ctx.quadraticCurveTo(x + w * 0.5, h * 0.65, x + w + 4, h * 0.71);
    ctx.lineTo(x + w + 4, h);
    ctx.lineTo(x - 4, h);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawStageUnit(
  ctx: CanvasRenderingContext2D,
  worldId: string,
  typeId: string,
  owner: 'player' | 'enemy' | 'neutral',
  cx: number,
  cy: number,
  size: number,
  facingRight: boolean,
  scaleX: number,
  scaleY: number,
  rotationRad: number,
  alpha: number,
  whiteFlash: number
): void {
  const assetId = getUnitAssetId(typeId);
  const cachedSprite = assetId
    ? getSpriteCanvas(worldId, assetId, owner)
    : null;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  // Ground shadow
  ctx.save();
  ctx.fillStyle = 'rgba(6, 12, 28, 0.48)';
  ctx.beginPath();
  ctx.ellipse(
    cx,
    cy + size * 0.44,
    size * 0.42 * scaleX,
    size * 0.11,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  ctx.translate(cx, cy);
  ctx.rotate(rotationRad);

  const flipX =
    owner === 'enemy' ? (facingRight ? -1 : 1) : facingRight ? 1 : -1;
  ctx.scale(flipX * scaleX, scaleY);

  if (cachedSprite) {
    const aspect = cachedSprite.width / Math.max(1, cachedSprite.height);
    const drawH = size * 1.1;
    const drawW = drawH * aspect;
    ctx.drawImage(cachedSprite, -drawW / 2, -drawH * 0.55, drawW, drawH);
  } else {
    const primary =
      owner === 'enemy'
        ? '#FB7185'
        : owner === 'neutral'
        ? '#FBBF24'
        : '#38BDF8';
    const bodyFill =
      typeId === 'luma'
        ? '#F8FAFC'
        : typeId === 'bark_guard'
        ? '#7C5A3C'
        : typeId === 'brumble_ram'
        ? '#CBD5E1'
        : typeId === 'frost_slinger'
        ? '#67E8F9'
        : '#E2E8F0';

    // Outer team glow ring
    ctx.strokeStyle = primary;
    ctx.lineWidth = Math.max(2, size * 0.045);
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2);
    ctx.stroke();

    // Procedural Frostwood Puppet Silhouette
    if (typeId === 'luma') {
      // Glowing antenna
      ctx.strokeStyle = '#FFB830';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.28);
      ctx.quadraticCurveTo(size * 0.08, -size * 0.48, size * 0.16, -size * 0.52);
      ctx.stroke();
      ctx.fillStyle = '#FFB830';
      ctx.beginPath();
      ctx.arc(size * 0.17, -size * 0.53, size * 0.08, 0, Math.PI * 2);
      ctx.fill();

      // Fluffy spirit body
      ctx.fillStyle = '#F8FAFC';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, size * 0.04, size * 0.34, size * 0.31, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Scarf / cape
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-size * 0.26, size * 0.1);
      ctx.quadraticCurveTo(0, size * 0.24, size * 0.24, size * 0.08);
      ctx.lineTo(size * 0.16, size * 0.28);
      ctx.lineTo(-size * 0.32, size * 0.26);
      ctx.closePath();
      ctx.fill();
    } else if (typeId === 'bark_guard') {
      // Sturdy bark torso + shield
      ctx.fillStyle = '#6B4C35';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-size * 0.28, -size * 0.28, size * 0.56, size * 0.58, 12);
      ctx.fill();
      ctx.stroke();

      // Evergreen moss crest
      ctx.fillStyle = '#34D399';
      ctx.beginPath();
      ctx.arc(-size * 0.06, -size * 0.26, size * 0.15, Math.PI, 0);
      ctx.fill();

      // Shield in front
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.roundRect(size * 0.12, -size * 0.22, size * 0.2, size * 0.44, 7);
      ctx.fill();
      ctx.stroke();
    } else if (typeId === 'brumble_ram') {
      // Heavy wool body
      ctx.fillStyle = bodyFill;
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(-size * 0.03, size * 0.05, size * 0.36, size * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Curled horn
      ctx.strokeStyle = '#FFB830';
      ctx.lineWidth = Math.max(4, size * 0.08);
      ctx.beginPath();
      ctx.arc(size * 0.1, -size * 0.14, size * 0.16, -Math.PI * 0.9, Math.PI * 0.35);
      ctx.stroke();
    } else if (typeId === 'frost_slinger') {
      // Cloak
      ctx.fillStyle = owner === 'enemy' ? '#9F1239' : '#1E3A8A';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.34);
      ctx.lineTo(size * 0.28, size * 0.32);
      ctx.lineTo(-size * 0.3, size * 0.32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Ice crystal staff
      ctx.strokeStyle = '#BAE6FD';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(size * 0.22, size * 0.26);
      ctx.lineTo(size * 0.32, -size * 0.32);
      ctx.stroke();
      ctx.fillStyle = '#7DD3FC';
      ctx.beginPath();
      ctx.arc(size * 0.33, -size * 0.36, size * 0.09, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Puff-Scout hooded runner
      ctx.fillStyle = bodyFill;
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.27, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Twin scout ears
      ctx.beginPath();
      ctx.moveTo(-size * 0.14, -size * 0.2);
      ctx.lineTo(-size * 0.24, -size * 0.44);
      ctx.lineTo(-size * 0.02, -size * 0.26);
      ctx.fill();
      ctx.stroke();

      // Fluttering scarf
      ctx.fillStyle = primary;
      ctx.fillRect(-size * 0.34, size * 0.04, size * 0.28, size * 0.1);
    }

    // Expressive eyes
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(size * 0.11, -size * 0.04, size * 0.045, 0, Math.PI * 2);
    ctx.arc(size * 0.21, -size * 0.04, size * 0.04, 0, Math.PI * 2);
    ctx.fill();
  }

  if (whiteFlash > 0.02) {
    ctx.globalAlpha = Math.min(0.85, whiteFlash);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.44, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function CombatCutscene({
  script,
  pack,
  isFast = false,
  onComplete,
}: CombatCutsceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const finishedRef = useRef(false);
  const hitAudioRef = useRef(false);
  const bonkAudioRef = useRef(false);
  const counterAudioRef = useRef(false);
  const chimeAudioRef = useRef(false);

  const [displayAttackerHp, setDisplayAttackerHp] = useState(
    script.attackerHpBefore
  );
  const [displayDefenderHp, setDisplayDefenderHp] = useState(
    script.defenderHpBefore
  );

  const finishOnce = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    const totalMs = isFast ? 650 : 1150;
    const startTime = performance.now();
    let rafId = 0;
    let defenderHpApplied = false;
    let attackerHpApplied = false;

    const hitParticles: BurstParticle[] = Array.from({ length: 14 }, (_, idx) => {
      const ang = (idx / 14) * Math.PI * 2 + 0.2;
      const spd = 95 + (idx % 4) * 38;
      return {
        x: 0,
        y: 0,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        radius: 2.5 + (idx % 3),
        color:
          idx % 3 === 0
            ? '#FFB830'
            : idx % 2 === 0
            ? '#7DD3FC'
            : '#F8FAFC',
      };
    });

    const snowMotes = Array.from({ length: 24 }, (_, idx) => ({
      x: ((idx * 97) % 100) / 100,
      y: ((idx * 61) % 100) / 100,
      r: 1 + (idx % 3) * 0.8,
      speed: 0.08 + (idx % 4) * 0.04,
    }));

    const renderFrame = (now: number) => {
      if (finishedRef.current) return;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / totalMs);

      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const cssW = Math.max(320, Math.round(rect.width || 640));
        const cssH = Math.max(180, Math.round(rect.height || 360));
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          // 6px damped screen shake during hit impact + bonk/counter
          let shakeX = 0;
          let shakeY = 0;
          if (t >= 0.35 && t <= 0.56) {
            const local = (t - 0.35) / 0.21;
            const amp = 6 * Math.exp(-local * 4.5);
            shakeX = Math.sin(local * 38) * amp;
            shakeY = Math.cos(local * 29) * amp * 0.65;
          } else if (script.defenderWillCounter && t >= 0.84 && t <= 0.98) {
            const local = (t - 0.84) / 0.14;
            const amp = 4.5 * Math.exp(-local * 4);
            shakeX = Math.sin(local * 34) * amp;
          }
          ctx.translate(shakeX, shakeY);

          // 1. Split-Terrain Diorama Backdrop
          drawTerrainHalf(
            ctx,
            script.attackerTerrainId,
            0,
            0,
            cssW / 2,
            cssH,
            pack.id
          );
          drawTerrainHalf(
            ctx,
            script.defenderTerrainId,
            cssW / 2,
            0,
            cssW / 2,
            cssH,
            pack.id
          );

          // Center twilight seam blend
          const seam = ctx.createLinearGradient(
            cssW * 0.42,
            0,
            cssW * 0.58,
            0
          );
          seam.addColorStop(0, 'rgba(11, 19, 38, 0)');
          seam.addColorStop(0.5, 'rgba(11, 19, 38, 0.42)');
          seam.addColorStop(1, 'rgba(11, 19, 38, 0)');
          ctx.fillStyle = seam;
          ctx.fillRect(cssW * 0.4, 0, cssW * 0.2, cssH);

          // Warmth golden aura on Attacker half when Warmth applies
          if (script.warmthBonus > 0) {
            const warmGlow = ctx.createRadialGradient(
              cssW * 0.22,
              cssH * 0.64,
              10,
              cssW * 0.22,
              cssH * 0.64,
              cssW * 0.38
            );
            warmGlow.addColorStop(0, 'rgba(255, 184, 48, 0.26)');
            warmGlow.addColorStop(1, 'rgba(255, 184, 48, 0)');
            ctx.fillStyle = warmGlow;
            ctx.fillRect(0, 0, cssW * 0.55, cssH);
          }

          // Subtle snow motes
          ctx.fillStyle = 'rgba(226, 242, 255, 0.45)';
          for (const mote of snowMotes) {
            const mx = ((mote.x + t * mote.speed * 0.9) % 1) * cssW;
            const my = ((mote.y + t * mote.speed * 1.4) % 1) * cssH;
            ctx.beginPath();
            ctx.arc(mx, my, mote.r, 0, Math.PI * 2);
            ctx.fill();
          }

          // Unit positions & sizes
          const unitSize = Math.min(cssW * 0.16, cssH * 0.36);
          const atkHomeX = cssW * 0.25;
          const defHomeX = cssW * 0.74;
          const baseY = cssH * 0.62;

          let atkX = atkHomeX;
          let atkY = baseY;
          let atkScaleX = 1;
          let atkScaleY = 1;
          let atkRot = 0;
          let atkFlash = 0;

          let defX = defHomeX;
          let defY = baseY;
          let defScaleX = 1;
          let defScaleY = 1;
          let defRot = 0;
          let defAlpha = 1;
          let defFlash = 0;

          // Beat 1: Windup + Lunge / Ranged Cast
          if (t < 0.14) {
            const u = easeOutCubic(t / 0.14);
            atkScaleX = 1 + 0.18 * u;
            atkScaleY = 1 - 0.16 * u;
            atkX = atkHomeX - 10 * u;
          } else if (t < 0.35) {
            const u = easeOutCubic((t - 0.14) / 0.21);
            if (!script.isRanged) {
              atkX = atkHomeX - 10 + (defHomeX - atkHomeX - unitSize * 0.75) * u;
              atkY = baseY - Math.sin(u * Math.PI) * 16;
              atkScaleX = 1.08;
              atkScaleY = 0.93;
              atkRot = 0.08 * u;
            } else {
              atkScaleX = 1.12 - 0.12 * u;
              atkScaleY = 0.9 + 0.1 * u;
            }
          } else if (t < 0.58) {
            // Beat 2: Hit-Stop & Impact Recoil
            const u = (t - 0.35) / 0.23;
            const inHitStop = t <= 0.41;
            if (!script.isRanged) {
              const peakX = defHomeX - unitSize * 0.8;
              atkX = inHitStop
                ? peakX
                : peakX - (peakX - atkHomeX) * easeInOutQuad((t - 0.41) / 0.17);
            }
            defFlash = inHitStop ? 0.9 : Math.max(0, 0.9 * (1 - (t - 0.41) / 0.12));
            defX = defHomeX + Math.sin(Math.min(1, u * 1.4) * Math.PI) * 16;
            defScaleX = 0.86;
            defScaleY = 1.12;
          }

          // Beat 3: Signature Frostwood Beats (0.50 -> 0.78)
          if (t >= 0.5 && t < 0.78) {
            const u = (t - 0.5) / 0.28;
            if (script.bonkType === 'pine' || script.bonkType === 'push') {
              defX = defHomeX + Math.sin(u * Math.PI) * 28;
            } else if (script.bonkType === 'wall') {
              defX = defHomeX + Math.sin(u * Math.PI * 2) * 18;
              defRot = Math.sin(u * Math.PI * 2) * 0.12;
            }
          }

          // Beat 4: KO Tumble-Poof OR Counterattack
          if (t >= 0.72) {
            const u = (t - 0.72) / 0.28;
            if (script.defenderDefeated) {
              defY = baseY - u * cssH * 0.22;
              defRot = u * Math.PI * 2.4;
              defScaleX = Math.max(0.25, 1 - u * 0.7);
              defScaleY = Math.max(0.25, 1 - u * 0.7);
              defAlpha = Math.max(0, 1 - u * 1.15);
            } else if (script.defenderWillCounter && script.counterDamage > 0) {
              if (u < 0.42) {
                const c = easeOutCubic(u / 0.42);
                if (!script.isRanged) {
                  defX = defHomeX - (defHomeX - atkHomeX - unitSize * 0.75) * c;
                  defY = baseY - Math.sin(c * Math.PI) * 12;
                }
              } else {
                const ret = easeInOutQuad((u - 0.42) / 0.58);
                if (!script.isRanged) {
                  const peakDefX = atkHomeX + unitSize * 0.75;
                  defX = peakDefX + (defHomeX - peakDefX) * ret;
                }
                if (u >= 0.42 && u <= 0.65) {
                  atkFlash = 0.75 * (1 - (u - 0.42) / 0.23);
                  atkX = atkHomeX - Math.sin(((u - 0.42) / 0.23) * Math.PI) * 10;
                }
              }
            }
          }

          // Audio + Header HP Triggers (strictly once per playback)
          if (t >= 0.35 && !hitAudioRef.current) {
            hitAudioRef.current = true;
            playAttack();
          }
          if (t >= 0.36 && !defenderHpApplied) {
            defenderHpApplied = true;
            setDisplayDefenderHp(script.defenderHpAfter);
          }
          if (
            (script.bonkType === 'pine' || script.bonkType === 'wall') &&
            t >= 0.52 &&
            !bonkAudioRef.current
          ) {
            bonkAudioRef.current = true;
            playBonk();
          }
          if (script.defenderDefeated && t >= 0.74 && !chimeAudioRef.current) {
            chimeAudioRef.current = true;
            playChime();
          }
          if (
            script.defenderWillCounter &&
            script.counterDamage > 0 &&
            t >= 0.84 &&
            !counterAudioRef.current
          ) {
            counterAudioRef.current = true;
            playAttack();
          }
          if (
            script.defenderWillCounter &&
            script.counterDamage > 0 &&
            t >= 0.84 &&
            !attackerHpApplied
          ) {
            attackerHpApplied = true;
            setDisplayAttackerHp(script.attackerHpAfter);
          }

          // Signature Props: Pine Shake OR Wall Bonk behind Defender
          if (script.bonkType === 'pine' && t >= 0.48) {
            const u = Math.min(1, (t - 0.48) / 0.4);
            const shake = Math.sin(u * Math.PI * 5) * (1 - u) * 0.14;
            const px = cssW * 0.89;
            const py = baseY + unitSize * 0.35;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(shake);
            ctx.fillStyle = '#1B4353';
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(0, -unitSize * 1.15);
            ctx.lineTo(-unitSize * 0.42, 0);
            ctx.lineTo(unitSize * 0.42, 0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            // Bouncing glowing Sun-Fruit drop
            const dropU = Math.min(1, (t - 0.52) / 0.34);
            if (dropU > 0) {
              const fruitX = px - 26 * dropU;
              const fruitY =
                py - unitSize * 0.8 + Math.pow(dropU, 1.6) * unitSize * 0.72 -
                Math.abs(Math.sin(dropU * Math.PI * 2)) * 12;
              ctx.fillStyle = '#FFB830';
              ctx.strokeStyle = '#0F172A';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(fruitX, fruitY, 9, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          } else if (script.bonkType === 'wall' && t >= 0.45 && t <= 0.88) {
            const wallX = cssW * 0.88;
            ctx.save();
            ctx.fillStyle = '#60A5FA';
            ctx.strokeStyle = '#E0F2FE';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(wallX - 18, baseY + unitSize * 0.36);
            ctx.lineTo(wallX - 6, baseY - unitSize * 0.72);
            ctx.lineTo(wallX + 18, baseY - unitSize * 0.52);
            ctx.lineTo(wallX + 26, baseY + unitSize * 0.36);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }

          // Draw Attacker (left) & Defender (right)
          drawStageUnit(
            ctx,
            pack.id,
            script.attackerTypeId,
            script.attackerOwner,
            atkX,
            atkY,
            unitSize,
            true,
            atkScaleX,
            atkScaleY,
            atkRot,
            1,
            atkFlash
          );

          drawStageUnit(
            ctx,
            pack.id,
            script.defenderTypeId,
            script.defenderOwner,
            defX,
            defY,
            unitSize,
            false,
            defScaleX,
            defScaleY,
            defRot,
            defAlpha,
            defFlash
          );

          // Ranged Frost-Slinger Projectile Arc
          if (script.isRanged && t >= 0.14 && t <= 0.36) {
            const pU = (t - 0.14) / 0.22;
            const px = atkHomeX + (defHomeX - atkHomeX) * pU;
            const py = baseY - 12 - Math.sin(pU * Math.PI) * 58;
            ctx.save();
            ctx.fillStyle = '#7DD3FC';
            ctx.shadowColor = '#38BDF8';
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.arc(px, py, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Counterattack Ranged Bolt
          if (
            script.isRanged &&
            script.defenderWillCounter &&
            script.counterDamage > 0 &&
            t >= 0.74 &&
            t <= 0.85
          ) {
            const cU = (t - 0.74) / 0.11;
            const px = defHomeX - (defHomeX - atkHomeX) * cU;
            const py = baseY - 12 - Math.sin(cU * Math.PI) * 44;
            ctx.save();
            ctx.fillStyle = '#FB7185';
            ctx.shadowColor = '#FB7185';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.arc(px, py, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Hit Impact Spark Burst
          if (t >= 0.35 && t <= 0.65) {
            const bU = (t - 0.35) / 0.3;
            for (const p of hitParticles) {
              ctx.save();
              ctx.globalAlpha = Math.max(0, 1 - bU);
              ctx.fillStyle = p.color;
              ctx.beginPath();
              ctx.arc(
                defHomeX + p.x + p.vx * bU * 0.45,
                baseY - 10 + p.y + p.vy * bU * 0.45,
                p.radius,
                0,
                Math.PI * 2
              );
              ctx.fill();
              ctx.restore();
            }
          }

          // Spark-Chain Arc
          if (script.sparkChainDamage > 0 && t >= 0.52 && t <= 0.82) {
            const sU = (t - 0.52) / 0.3;
            ctx.save();
            ctx.globalAlpha = Math.sin(sU * Math.PI);
            ctx.strokeStyle = '#7DD3FC';
            ctx.lineWidth = 3.5;
            ctx.shadowColor = '#38BDF8';
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.moveTo(defHomeX, baseY - 12);
            ctx.lineTo(defHomeX + 36, baseY - 38);
            ctx.lineTo(defHomeX + 68, baseY - 22);
            ctx.stroke();
            ctx.restore();
          }

          // Floating Combat Popups
          ctx.textAlign = 'center';
          if (t >= 0.36 && t <= 0.82) {
            const pU = (t - 0.36) / 0.46;
            const py = baseY - unitSize * 0.72 - pU * 26;
            ctx.save();
            ctx.globalAlpha = pU > 0.78 ? (1 - pU) / 0.22 : 1;
            ctx.font = '800 28px ui-monospace, SFMono-Regular, monospace';
            ctx.strokeStyle = '#070C1A';
            ctx.lineWidth = 5;
            ctx.strokeText(`-${script.attackerDamage}`, defHomeX, py);
            ctx.fillStyle = '#FB7185';
            ctx.fillText(`-${script.attackerDamage}`, defHomeX, py);
            ctx.restore();
          }

          if (script.bonkType === 'pine' && t >= 0.55) {
            const bU = Math.min(1, (t - 0.55) / 0.45);
            ctx.save();
            ctx.font = '700 15px ui-sans-serif, system-ui, sans-serif';
            ctx.strokeStyle = '#070C1A';
            ctx.lineWidth = 4;
            const txt = '+1 Sun-Fruit';
            ctx.strokeText(txt, cssW * 0.82, baseY - unitSize * 0.9 - bU * 14);
            ctx.fillStyle = '#FFB830';
            ctx.fillText(txt, cssW * 0.82, baseY - unitSize * 0.9 - bU * 14);
            ctx.restore();
          } else if (script.bonkType === 'wall' && t >= 0.55) {
            const bU = Math.min(1, (t - 0.55) / 0.45);
            ctx.save();
            ctx.font = '800 16px ui-sans-serif, system-ui, sans-serif';
            ctx.strokeStyle = '#070C1A';
            ctx.lineWidth = 4;
            const txt =
              script.splashDamage > 0
                ? `+${script.bonkBonusDamage} BONK · +${script.splashDamage} SPLASH`
                : `+${script.bonkBonusDamage} BONK!`;
            ctx.strokeText(txt, defHomeX, baseY - unitSize * 0.98 - bU * 12);
            ctx.fillStyle = '#FBBF24';
            ctx.fillText(txt, defHomeX, baseY - unitSize * 0.98 - bU * 12);
            ctx.restore();
          }

          if (script.sparkChainDamage > 0 && t >= 0.56) {
            ctx.save();
            ctx.font = '700 14px ui-sans-serif, system-ui, sans-serif';
            ctx.strokeStyle = '#070C1A';
            ctx.lineWidth = 4;
            const txt = `⚡ +${script.sparkChainDamage} SPARK`;
            ctx.strokeText(txt, defHomeX + 54, baseY - unitSize * 0.65);
            ctx.fillStyle = '#7DD3FC';
            ctx.fillText(txt, defHomeX + 54, baseY - unitSize * 0.65);
            ctx.restore();
          }

          if (script.defenderWasDazed && t >= 0.48) {
            ctx.save();
            ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
            ctx.fillStyle = '#FCD34D';
            ctx.strokeStyle = '#070C1A';
            ctx.lineWidth = 3.5;
            const txt = 'DAZED · NO COUNTER';
            ctx.strokeText(txt, defHomeX, baseY - unitSize * 0.6);
            ctx.fillText(txt, defHomeX, baseY - unitSize * 0.6);
            ctx.restore();
          }

          if (script.defenderDefeated && t >= 0.74) {
            const rU = (t - 0.74) / 0.26;
            ctx.save();
            ctx.font = '700 16px ui-sans-serif, system-ui, sans-serif';
            ctx.strokeStyle = '#070C1A';
            ctx.lineWidth = 4;
            const rewardText =
              script.attackerOwner === 'player'
                ? 'Tumble-Poof! +2 Sun-Fruit · +1 Glimmer'
                : 'Unit Defeated!';
            ctx.strokeText(rewardText, cssW * 0.66, baseY - unitSize * 0.86 - rU * 12);
            ctx.fillStyle =
              script.attackerOwner === 'player' ? '#FFB830' : '#FDA4AF';
            ctx.fillText(rewardText, cssW * 0.66, baseY - unitSize * 0.86 - rU * 12);
            ctx.restore();
          } else if (
            script.defenderWillCounter &&
            script.counterDamage > 0 &&
            t >= 0.84
          ) {
            const cU = (t - 0.84) / 0.16;
            ctx.save();
            ctx.font = '800 22px ui-monospace, SFMono-Regular, monospace';
            ctx.strokeStyle = '#070C1A';
            ctx.lineWidth = 4.5;
            ctx.strokeText(
              `-${script.counterDamage}`,
              atkHomeX,
              baseY - unitSize * 0.65 - cU * 14
            );
            ctx.fillStyle = '#FB7185';
            ctx.fillText(
              `-${script.counterDamage}`,
              atkHomeX,
              baseY - unitSize * 0.65 - cU * 14
            );
            ctx.restore();
          }

          ctx.restore();
        }
      }

      if (t >= 1) {
        finishOnce();
        return;
      }
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [finishOnce, isFast, pack.id, script]);

  const atkPct = Math.max(
    0,
    Math.min(100, (displayAttackerHp / Math.max(1, script.attackerMaxHp)) * 100)
  );
  const defPct = Math.max(
    0,
    Math.min(100, (displayDefenderHp / Math.max(1, script.defenderMaxHp)) * 100)
  );

  const summaryBeat = script.defenderDefeated
    ? 'KO · Tumble-Poof'
    : script.bonkType === 'pine'
    ? 'Pine-Shake +1 Fruit'
    : script.bonkType === 'wall'
    ? `Wall Bonk +${script.bonkBonusDamage}`
    : script.defenderWillCounter && script.counterDamage > 0
    ? `Counter -${script.counterDamage}`
    : script.defenderWasDazed
    ? 'Dazed · Clean Strike'
    : 'Clean Strike';

  return (
    <div
      data-testid="combat-cutscene-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${script.attackerName} versus ${script.defenderName}`}
      onClick={finishOnce}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#060B18]/80 safe-area-hud cursor-pointer"
    >
      <div
        data-testid="combat-cutscene-card"
        className="w-full max-w-2xl rounded-2xl border border-sky-300/35 bg-[#0D162B] shadow-[0_24px_60px_rgba(0,0,0,0.8)] overflow-hidden select-none"
      >
        {/* Stage Header */}
        <div className="px-3 sm:px-4 py-2.5 bg-[#101C38] border-b border-slate-700/75 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
          {/* Attacker Card */}
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <span
                className={`text-xs sm:text-sm font-bold truncate ${
                  script.attackerOwner === 'player'
                    ? 'text-sky-300'
                    : 'text-rose-300'
                }`}
              >
                {script.attackerName}
              </span>
              <span className="font-mono-num text-[11px] sm:text-xs font-bold text-slate-100 shrink-0">
                {displayAttackerHp}/{script.attackerMaxHp}
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-slate-800 overflow-hidden border border-slate-700">
              <div
                className={`h-full ${
                  script.attackerOwner === 'player'
                    ? 'bg-sky-400'
                    : 'bg-rose-400'
                }`}
                style={{ width: `${atkPct}%` }}
              />
            </div>
          </div>

          {/* Center VS & Modifier Chips */}
          <div className="flex flex-col items-center gap-1 shrink-0">
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300 px-2 py-0.5 rounded bg-amber-400/12 border border-amber-400/35">
              VS
            </span>
            {(script.warmthBonus > 0 ||
              script.flankBonus > 0 ||
              script.terrainCover > 0) && (
              <div className="hidden sm:flex items-center gap-1 text-[10px] font-semibold">
                {script.warmthBonus > 0 && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-200">
                    <Flame className="w-2.5 h-2.5" />+{script.warmthBonus}
                  </span>
                )}
                {script.flankBonus > 0 && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-400/15 text-sky-200">
                    <Sparkles className="w-2.5 h-2.5" />+{script.flankBonus}
                  </span>
                )}
                {script.terrainCover > 0 && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-400/15 text-emerald-200">
                    <Shield className="w-2.5 h-2.5" />-{script.terrainCover}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Defender Card */}
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-mono-num text-[11px] sm:text-xs font-bold text-slate-100 shrink-0">
                {displayDefenderHp}/{script.defenderMaxHp}
              </span>
              <span
                className={`text-xs sm:text-sm font-bold truncate text-right ${
                  script.defenderOwner === 'player'
                    ? 'text-sky-300'
                    : script.defenderOwner === 'neutral'
                    ? 'text-amber-300'
                    : 'text-rose-300'
                }`}
              >
                {script.defenderName}
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-slate-800 overflow-hidden border border-slate-700">
              <div
                className={`h-full ml-auto ${
                  script.defenderOwner === 'player'
                    ? 'bg-sky-400'
                    : script.defenderOwner === 'neutral'
                    ? 'bg-amber-400'
                    : 'bg-rose-400'
                }`}
                style={{ width: `${defPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* 16:9 2.5D Diorama Stage */}
        <div className="relative aspect-video w-full bg-[#091224]">
          <canvas
            ref={canvasRef}
            data-testid="combat-cutscene-canvas"
            className="w-full h-full block"
          />
        </div>

        {/* Stage Footer */}
        <div className="px-3 sm:px-4 py-2 bg-[#0A1124] border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
          <span className="font-semibold text-slate-200 truncate">
            {summaryBeat}
          </span>
          <button
            type="button"
            data-testid="skip-cutscene-btn"
            onClick={(e) => {
              e.stopPropagation();
              finishOnce();
            }}
            className="font-semibold text-amber-300 hover:text-amber-200 shrink-0"
          >
            Tap anywhere to skip ▸
          </button>
        </div>
      </div>
    </div>
  );
}
