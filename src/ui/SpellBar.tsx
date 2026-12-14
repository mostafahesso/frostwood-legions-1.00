import { Sparkles, Sun, X, Zap } from 'lucide-react';
import type { WorldPack } from '../worlds/types';
import { GlimmerIcon } from './GameIcons';

export interface SpellBarProps {
  pack: WorldPack;
  glimmer: number;
  isOpen: boolean;
  isTargeting: boolean;
  activeSpellId: string | null;
  isAnimating: boolean;
  onToggleOpen: () => void;
  onSelectSpell: (spellId: string) => void;
  onCancelTargeting: () => void;
}

export function SpellBar({
  pack,
  glimmer,
  isOpen,
  isTargeting,
  activeSpellId,
  isAnimating,
  onToggleOpen,
  onSelectSpell,
  onCancelTargeting,
}: SpellBarProps) {
  const activeSpell = activeSpellId ? pack.spells[activeSpellId] : null;

  if (isTargeting && activeSpell) {
    return (
      <div
        data-testid="spell-targeting-banner"
        className="pointer-events-auto flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl border shadow-xl max-w-xl mx-auto w-full"
        style={{
          backgroundColor: 'rgba(15, 24, 46, 0.95)',
          borderColor: 'rgba(125, 211, 252, 0.65)',
        }}
      >
        <div className="min-w-0 flex items-center gap-2 text-xs sm:text-sm font-semibold text-sky-200">
          <Sparkles className="w-4 h-4 text-[#7DD3FC] shrink-0" />
          <span className="truncate">
            Select target for{' '}
            <strong className="text-amber-300">{activeSpell.name}</strong>
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onCancelTargeting();
          }}
          data-testid="cancel-spell-btn"
          className="min-h-[44px] px-3 flex items-center gap-1 rounded-xl border border-slate-600/80 bg-slate-800 text-slate-100 text-xs font-semibold hover:bg-slate-700 active:scale-95 transition-transform shrink-0"
        >
          <span>Cancel</span>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative pointer-events-auto flex flex-col items-end gap-1.5">
      <button
        type="button"
        disabled={isAnimating}
        onClick={(e) => {
          e.currentTarget.blur();
          onToggleOpen();
        }}
        data-testid="spells-toggle-btn"
        aria-expanded={isOpen}
        className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-xl border text-xs sm:text-sm font-semibold text-sky-200 hover:text-white active:scale-95 transition-transform disabled:opacity-50"
        style={{
          backgroundColor: isOpen
            ? 'rgba(30, 58, 95, 0.96)'
            : pack.palette.hudSurface,
          borderColor: isOpen
            ? 'rgba(125, 211, 252, 0.65)'
            : pack.palette.hudBorder,
        }}
      >
        <Sparkles className="w-4 h-4 text-[#7DD3FC]" />
        <span>Spells</span>
      </button>

      {isOpen && (
        <div
          data-testid="spells-popover"
          className="w-72 sm:w-80 p-2.5 rounded-2xl border shadow-2xl flex flex-col gap-2"
          style={{
            backgroundColor: 'rgba(15, 24, 46, 0.96)',
            borderColor: 'rgba(125, 211, 252, 0.38)',
          }}
        >
          {pack.spellOrder.map((spellId) => {
            const spell = pack.spells[spellId];
            if (!spell) return null;
            const canAfford = glimmer >= spell.costGlimmer;
            return (
              <button
                key={spell.id}
                type="button"
                disabled={!canAfford || isAnimating}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectSpell(spell.id);
                }}
                data-testid={`spell-btn-${spell.id}`}
                className="w-full min-h-[52px] p-2.5 rounded-xl border text-left transition-transform active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed flex items-start gap-2.5"
                style={{
                  backgroundColor: canAfford
                    ? 'rgba(26, 39, 68, 0.95)'
                    : 'rgba(15, 23, 42, 0.7)',
                  borderColor: canAfford
                    ? 'rgba(125, 211, 252, 0.35)'
                    : 'rgba(71, 85, 105, 0.3)',
                }}
              >
                <div className="mt-0.5 w-7 h-7 rounded-lg bg-slate-900/90 border border-slate-700 flex items-center justify-center shrink-0">
                  {spell.iconId === 'bonk' ? (
                    <Zap className="w-4 h-4 text-[#FFB830]" />
                  ) : (
                    <Sun className="w-4 h-4 text-[#7DD3FC]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-50 truncate">
                      {spell.name}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-mono-num font-bold text-[#7DD3FC] shrink-0">
                      {spell.costGlimmer}
                      <GlimmerIcon className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <p className="text-[11px] leading-snug text-slate-300 mt-0.5">
                    {spell.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
