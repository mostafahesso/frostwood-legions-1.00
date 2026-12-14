import { Check, Flame, Sparkles, Swords, X } from 'lucide-react';
import type { CombatPreview, MovePreview } from '../engine/gameState';
import type { WorldPack } from '../worlds/types';

export interface ActionPillProps {
  previewMove: MovePreview | null;
  previewCombat: CombatPreview | null;
  canClaimGrove: boolean;
  claimUnitIsHero: boolean;
  pack: WorldPack;
  isAnimating: boolean;
  onConfirmMove: () => void;
  onCancelMove: () => void;
  onConfirmCombat: () => void;
  onCancelCombat: () => void;
  onClaimGrove: () => void;
}

export function ActionPill({
  previewMove,
  previewCombat,
  canClaimGrove,
  claimUnitIsHero,
  pack,
  isAnimating,
  onConfirmMove,
  onCancelMove,
  onConfirmCombat,
  onCancelCombat,
  onClaimGrove,
}: ActionPillProps) {
  if (previewCombat) {
    const modParts: string[] = [`Base ${previewCombat.attackerBase}`];
    if (previewCombat.warmthBonus > 0) modParts.push(`+${previewCombat.warmthBonus} Warm`);
    if (previewCombat.flankBonus > 0) modParts.push(`+${previewCombat.flankBonus} Flank`);
    if (previewCombat.terrainCover > 0) modParts.push(`-${previewCombat.terrainCover} Cover`);

    const counterLabel = previewCombat.defenderDazed
      ? '0 Counter (Dazed!)'
      : !previewCombat.defenderWillCounter
      ? '0 Counter'
      : `Take ${previewCombat.counterDamage} Counter`;

    let kbLabel: string | null = null;
    if (previewCombat.knockback.kind === 'push') {
      kbLabel = previewCombat.knockback.pineShakeFruit
        ? 'Push · Pine +1 🍊!'
        : '1-Hex Push';
    } else if (previewCombat.knockback.kind === 'bonk') {
      kbLabel =
        previewCombat.knockback.splashDamage > 0
          ? '💥 +2 Bonk! (+1 Splash)'
          : '💥 +2 Bonk!';
    } else if (previewCombat.knockback.kind === 'mist') {
      kbLabel = '? Push (Mist)';
    }

    return (
      <div
        data-testid="combat-preview-pill"
        className="pointer-events-auto flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-2xl border shadow-xl max-w-2xl w-full mx-auto"
        style={{
          backgroundColor: pack.palette.hudSurface,
          borderColor: 'rgba(251, 113, 133, 0.58)',
        }}
      >
        <div className="min-w-0 flex-1">
          <div
            data-testid="combat-math"
            className="text-xs sm:text-sm font-semibold text-slate-50 truncate"
          >
            <span className="text-amber-300 font-mono-num">
              Deal {previewCombat.attackerDamage} DMG
            </span>{' '}
            <span className="text-slate-400 font-normal text-xs">
              ({modParts.join(', ')})
            </span>{' '}
            <span className="text-slate-500">|</span>{' '}
            <span
              className={
                previewCombat.counterDamage > 0
                  ? 'text-rose-300 font-mono-num'
                  : 'text-emerald-300'
              }
            >
              {counterLabel}
            </span>
          </div>
          {(kbLabel || previewCombat.sparkChainDamage > 0) && (
            <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] font-semibold">
              {kbLabel && (
                <span className="text-amber-300" data-testid="combat-knockback-badge">
                  {kbLabel}
                </span>
              )}
              {previewCombat.sparkChainDamage > 0 && (
                <span className="text-sky-300">
                  ⚡ +{previewCombat.sparkChainDamage} Spark-Chain
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isAnimating}
            onClick={(e) => {
              e.currentTarget.blur();
              onCancelCombat();
            }}
            data-testid="cancel-combat-btn"
            aria-label="Cancel attack"
            className="min-h-[44px] min-w-[44px] px-3 flex items-center justify-center rounded-xl border border-slate-600/80 bg-slate-800/90 text-slate-200 hover:text-white active:scale-95 transition-transform disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={isAnimating}
            onClick={(e) => {
              e.currentTarget.blur();
              onConfirmCombat();
            }}
            data-testid="confirm-combat-btn"
            className="min-h-[44px] px-4 flex items-center gap-1.5 rounded-xl bg-rose-500 text-white font-bold text-sm hover:bg-rose-400 active:scale-95 transition-transform whitespace-nowrap disabled:opacity-50"
          >
            <Swords className="w-4 h-4" />
            <span>Attack</span>
          </button>
        </div>
      </div>
    );
  }

  if (previewMove) {
    const chillTag =
      previewMove.chillPenaltySteps > 0
        ? ` (Chilled +${previewMove.chillPenaltySteps} ❄)`
        : ' (Warm)';

    return (
      <div
        data-testid="action-pill"
        className="pointer-events-auto flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-2xl border shadow-xl max-w-2xl w-full mx-auto"
        style={{
          backgroundColor: pack.palette.hudSurface,
          borderColor: 'rgba(255, 184, 48, 0.52)',
        }}
      >
        <div className="min-w-0 flex-1">
          <div
            data-testid="move-cost-math"
            className="text-xs sm:text-sm font-semibold text-slate-50 truncate"
          >
            Cost:{' '}
            <span className="font-mono-num text-[#FFB830]">
              {previewMove.totalCost} MP
            </span>
            <span
              className={
                previewMove.chillPenaltySteps > 0
                  ? 'text-sky-300 font-medium'
                  : 'text-amber-200/90 font-medium'
              }
            >
              {chillTag}
            </span>{' '}
            <span aria-hidden="true" className="text-slate-400">
              →
            </span>{' '}
            <span className="font-mono-num text-emerald-300">
              {previewMove.remainingMp} MP Left
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isAnimating}
            onClick={(e) => {
              e.currentTarget.blur();
              onCancelMove();
            }}
            data-testid="cancel-move-btn"
            aria-label="Cancel move"
            className="min-h-[44px] min-w-[44px] px-3 flex items-center justify-center rounded-xl border border-slate-600/80 bg-slate-800/90 text-slate-200 hover:text-white active:scale-95 transition-transform disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={isAnimating}
            onClick={(e) => {
              e.currentTarget.blur();
              onConfirmMove();
            }}
            data-testid="confirm-move-btn"
            className="min-h-[44px] px-4 flex items-center gap-1.5 rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-sm hover:bg-[#FFC759] active:scale-95 transition-transform whitespace-nowrap disabled:opacity-50"
          >
            <Check className="w-4 h-4 stroke-[2.6]" />
            <span>Confirm</span>
          </button>
        </div>
      </div>
    );
  }

  if (canClaimGrove) {
    return (
      <div
        data-testid="claim-grove-pill"
        className="pointer-events-auto flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-2xl border shadow-xl max-w-2xl w-full mx-auto"
        style={{
          backgroundColor: pack.palette.hudSurface,
          borderColor: 'rgba(255, 184, 48, 0.6)',
        }}
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs sm:text-sm font-semibold text-amber-200 truncate flex items-center gap-1.5">
            <Flame className="w-4 h-4 text-[#FFB830] shrink-0" />
            <span>Sun-Fruit Sanctuary</span>
            {claimUnitIsHero && (
              <span className="text-sky-300 font-mono-num text-xs">· +25 XP</span>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={isAnimating}
          onClick={(e) => {
            e.currentTarget.blur();
            onClaimGrove();
          }}
          data-testid="claim-grove-btn"
          className="min-h-[44px] px-4 flex items-center gap-1.5 rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-sm hover:bg-[#FFC759] active:scale-95 transition-transform whitespace-nowrap disabled:opacity-50"
        >
          <Sparkles className="w-4 h-4" />
          <span>Claim Grove</span>
        </button>
      </div>
    );
  }

  return null;
}
