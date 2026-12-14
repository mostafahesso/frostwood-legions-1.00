import { Sparkles } from 'lucide-react';
import type { HeroTalentDefinition, WorldPack } from '../worlds/types';
import { useResolvedAssetUrl } from './GameIcons';

export interface LevelUpModalProps {
  lumaLevel: number;
  talents: HeroTalentDefinition[];
  pack: WorldPack;
  onSelectTalent: (talentId: string) => void;
}

export function LevelUpModal({
  lumaLevel,
  talents,
  pack,
  onSelectTalent,
}: LevelUpModalProps) {
  const lumaPortraitUrl = useResolvedAssetUrl('ui/luma_portrait.webp');

  return (
    <div
      data-testid="level-up-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="luma-levelup-title"
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(7, 12, 24, 0.82)' }}
    >
      <div
        className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
        style={{
          backgroundColor: 'rgba(15, 24, 46, 0.98)',
          borderColor: 'rgba(255, 184, 48, 0.55)',
        }}
      >
        <div className="flex items-center gap-3">
          {lumaPortraitUrl && (
            <img
              src={lumaPortraitUrl}
              alt="Luma"
              className="w-12 h-12 rounded-xl border border-amber-400/50 bg-[#1A2744] object-contain shrink-0"
            />
          )}
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FFB830]">
              <Sparkles className="w-4 h-4" />
              <span>Luma Reached Level {lumaLevel}</span>
            </div>

            <h2
              id="luma-levelup-title"
              className="text-xl font-bold text-slate-50 mt-0.5"
            >
              Choose a Radiant Talent
            </h2>
          </div>
        </div>
        <p className="text-xs text-slate-300 mt-1.5">
          Select one permanent blessing to carry forward across Frostwood.
        </p>

        <div className="mt-4 flex flex-col gap-2.5">
          {talents.map((talent) => (
            <button
              key={talent.id}
              type="button"
              onClick={() => onSelectTalent(talent.id)}
              data-testid={`talent-option-${talent.id}`}
              className="w-full min-h-[64px] p-3.5 rounded-xl border text-left transition-transform hover:scale-[1.01] active:scale-[0.98]"
              style={{
                backgroundColor: '#172544',
                borderColor: pack.palette.hudBorder,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-50">
                  {talent.name}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-sky-400/15 text-sky-300 border border-sky-400/30 shrink-0">
                  {talent.badge}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1 leading-snug">
                {talent.summary}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
