import { Crown, RotateCcw, ShieldAlert } from 'lucide-react';
import { DIFFICULTIES } from '../engine/difficulty';
import type { GameState } from '../engine/gameState';
import type { WorldPack } from '../worlds/types';

export interface MatchEndModalProps {
  gameState: GameState;
  pack: WorldPack;
  onPlayAgain: () => void;
  onWorldSelect: () => void;
}

export function MatchEndModal({
  gameState,
  pack,
  onPlayAgain,
  onWorldSelect,
}: MatchEndModalProps) {
  const isVictory = gameState.matchOutcome === 'victory';
  const diffConfig = DIFFICULTIES[gameState.difficulty];
  const luma = gameState.units.find(
    (u) => u.owner === 'player' && u.typeId === pack.heroUnitId
  );
  const lumaLevel = luma?.level ?? gameState.fallenLumaBackup?.level ?? 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#070C1A]/85"
      role="dialog"
      aria-modal="true"
      aria-label={isVictory ? 'Victory' : 'Defeat'}
    >
      <div
        data-testid="match-end-modal"
        className="w-full max-w-sm rounded-2xl border p-6 shadow-2xl"
        style={{
          backgroundColor: '#101B36',
          borderColor: isVictory ? '#FFB830' : '#FB7185',
        }}
      >
        <div className="flex flex-col items-center text-center">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-3 ${
              isVictory
                ? 'bg-amber-400/18 text-[#FFB830] border border-amber-400/40'
                : 'bg-rose-400/18 text-[#FB7185] border border-rose-400/40'
            }`}
          >
            {isVictory ? (
              <Crown className="w-6 h-6" />
            ) : (
              <ShieldAlert className="w-6 h-6" />
            )}
          </div>

          <h2 className="font-display text-2xl font-bold text-slate-50">
            {isVictory ? 'Frostwood Secured!' : 'Sanctuaries Lost'}
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            {isVictory
              ? 'Every Sun-Fruit Sanctuary shines under your banner.'
              : 'The rival frost claimed your groves and extinguished the hearth.'}
          </p>

          <span className="mt-2.5 inline-flex items-center px-2.5 py-0.5 rounded-md bg-sky-400/15 border border-sky-300/30 text-[11px] font-semibold text-sky-200">
            {pack.name} · {diffConfig.name}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 my-5">
          <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-2.5 text-center">
            <div className="text-[11px] text-slate-400">Turns Played</div>
            <div className="font-mono-num text-lg font-bold text-slate-50">
              {gameState.matchStats.turnsPlayed}
            </div>
          </div>
          <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-2.5 text-center">
            <div className="text-[11px] text-slate-400">Groves Claimed</div>
            <div className="font-mono-num text-lg font-bold text-[#FFB830]">
              {gameState.matchStats.sanctuariesClaimed}
            </div>
          </div>
          <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-2.5 text-center">
            <div className="text-[11px] text-slate-400">Bonks Landed</div>
            <div className="font-mono-num text-lg font-bold text-sky-300">
              {gameState.matchStats.bonksLanded}
            </div>
          </div>
          <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-2.5 text-center">
            <div className="text-[11px] text-slate-400">
              Luma Lv.{lumaLevel} · Defeated
            </div>
            <div className="font-mono-num text-lg font-bold text-rose-300">
              {gameState.matchStats.unitsDefeated}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-testid="play-again-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onPlayAgain();
            }}
            className="w-full min-h-[44px] rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-sm hover:bg-[#FFC759] active:scale-[0.98] transition-transform inline-flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            Play Again
          </button>

          <button
            type="button"
            data-testid="world-select-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onWorldSelect();
            }}
            className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-slate-800/80 text-slate-100 font-semibold text-sm hover:border-slate-500 active:scale-[0.98] transition-transform"
          >
            World Select
          </button>
        </div>
      </div>
    </div>
  );
}
