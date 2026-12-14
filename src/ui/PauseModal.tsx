import type { GameState } from '../engine/gameState';
import type { WorldPack } from '../worlds/types';

export interface PauseModalProps {
  gameState: GameState;
  pack: WorldPack;
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
}

export function PauseModal({
  gameState,
  pack,
  onResume,
  onRestart,
  onReturnTitle,
}: PauseModalProps) {
  const controlledSanctuaries = gameState.orderedKeys.filter(
    (k) =>
      gameState.tiles[k].terrainId === 'sunfruit_sanctuary' &&
      gameState.tiles[k].owner === 'player'
  ).length;

  const visibleCount = gameState.orderedKeys.filter(
    (k) => gameState.fog[k] !== 'unexplored'
  ).length;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#070C1A]/75"
      role="dialog"
      aria-modal="true"
      aria-label="Expedition Paused"
    >
      <div
        className="w-full max-w-sm rounded-2xl border p-6 shadow-2xl"
        style={{
          backgroundColor: '#101B36',
          borderColor: pack.palette.hudBorder,
        }}
      >
        <h2 className="font-display text-2xl font-bold text-slate-50 text-center">
          Expedition Paused
        </h2>
        <p className="text-sm text-slate-300 text-center mt-1.5">
          {pack.name} · Turn {gameState.turn}
        </p>

        <div className="grid grid-cols-3 gap-2 my-5">
          <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-2.5 text-center">
            <div className="text-[11px] text-slate-400">Turn</div>
            <div className="font-mono-num text-lg font-bold text-slate-50">
              {gameState.turn}
            </div>
          </div>
          <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-2.5 text-center">
            <div className="text-[11px] text-slate-400">Sanctuaries</div>
            <div className="font-mono-num text-lg font-bold text-[#FFB830]">
              {controlledSanctuaries}
            </div>
          </div>
          <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-2.5 text-center">
            <div className="text-[11px] text-slate-400">Explored</div>
            <div className="font-mono-num text-lg font-bold text-sky-300">
              {visibleCount}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onResume();
            }}
            className="w-full min-h-[44px] rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-sm hover:bg-[#FFC759] active:scale-[0.98] transition-transform"
          >
            Resume
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-slate-800/80 text-slate-100 font-semibold text-sm hover:border-slate-500 active:scale-[0.98] transition-transform"
          >
            Restart Map
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onReturnTitle();
            }}
            className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-transparent text-slate-300 font-medium text-sm hover:text-white hover:border-slate-600 active:scale-[0.98] transition-transform"
          >
            Exit to Title
          </button>
        </div>
      </div>
    </div>
  );
}
