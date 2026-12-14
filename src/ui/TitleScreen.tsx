import { useState } from 'react';
import { Lock, Play, RotateCcw, Sparkles } from 'lucide-react';
import { DIFFICULTIES, DIFFICULTY_ORDER } from '../engine/difficulty';
import type { SavedMatchPayload } from '../engine/storage';
import { WORLD_REGISTRY } from '../worlds/registry';
import type { DifficultyId } from '../worlds/types';
import { FrostwoodTitleEmblem } from './GameIcons';

export interface TitleScreenProps {
  savedMatch: SavedMatchPayload | null;
  selectedWorldId: string;
  selectedDifficulty: DifficultyId;
  onSelectWorld: (worldId: string) => void;
  onSelectDifficulty: (difficulty: DifficultyId) => void;
  onResumeMatch: () => void;
  onStartNewMatch: () => void;
  onOpenStory: () => void;
}

export function TitleScreen({
  savedMatch,
  selectedWorldId,
  selectedDifficulty,
  onSelectWorld,
  onSelectDifficulty,
  onResumeMatch,
  onStartNewMatch,
  onOpenStory,
}: TitleScreenProps) {
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  const activeDiff = DIFFICULTIES[selectedDifficulty];
  const savedWorldName =
    WORLD_REGISTRY.find((w) => w.id === savedMatch?.state.worldId)?.name ??
    'Frostwood';
  const savedDiffName = savedMatch
    ? DIFFICULTIES[savedMatch.state.difficulty]?.name ?? 'Frostwood Duel'
    : '';

  const handleRequestStartNew = () => {
    if (savedMatch) {
      setConfirmOverwrite(true);
    } else {
      onStartNewMatch();
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex flex-col items-center justify-between px-4 py-4 sm:py-6 overflow-y-auto safe-area-hud bg-gradient-to-b from-[#0B1326]/92 via-[#0B1326]/55 to-[#0B1326]/95">
      <div className="w-full max-w-md pt-1 sm:pt-3 text-center shrink-0 relative">
        <div className="flex justify-end mb-1">
          <button
            type="button"
            data-testid="story-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenStory();
            }}
            className="min-h-[38px] px-3 rounded-full border border-sky-300/30 bg-[#101B36]/90 text-xs font-semibold text-sky-200 hover:border-amber-300/60 hover:text-amber-200 active:scale-95 transition-transform inline-flex items-center gap-1.5"
          >
            <Play className="w-3 h-3 fill-current text-[#FFB830]" />
            <span>Story</span>
          </button>
        </div>
        <FrostwoodTitleEmblem />
      </div>

      <div className="w-full max-w-md flex flex-col gap-3 my-auto py-2">
        {/* Resume Match Card if valid saved match exists */}
        {savedMatch && (
          <div
            data-testid="resume-match-card"
            className="rounded-2xl border border-amber-400/45 bg-[#101B36] p-3.5 shadow-xl flex items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider font-semibold text-amber-300">
                Active Expedition
              </div>
              <div className="text-sm sm:text-base font-bold text-slate-50 truncate">
                {savedWorldName} · Turn {savedMatch.state.turn}
              </div>
              <div className="text-xs text-slate-300 truncate">
                Difficulty: <span className="text-sky-300 font-semibold">{savedDiffName}</span>
              </div>
            </div>
            <button
              type="button"
              data-testid="resume-match-btn"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onResumeMatch();
              }}
              className="shrink-0 min-h-[44px] px-4 rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-sm hover:bg-[#FFC759] active:scale-[0.98] transition-transform inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" />
              Resume
            </button>
          </div>
        )}

        {/* World Selector */}
        <section
          aria-label="World selection"
          className="rounded-2xl border border-sky-300/20 bg-[#101B36] p-3.5 shadow-xl"
        >
          <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400 mb-2">
            Select World
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {WORLD_REGISTRY.map((entry) => {
              const isSelected = entry.id === selectedWorldId && entry.unlocked;
              if (!entry.unlocked) {
                return (
                  <div
                    key={entry.id}
                    aria-disabled="true"
                    data-testid={`world-card-${entry.id}`}
                    className="rounded-xl border border-slate-800 bg-[#0B1326]/70 px-3 py-2.5 text-left opacity-70 cursor-not-allowed"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-300">
                        {entry.name}
                      </span>
                      <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                      {entry.comingSoonText ?? entry.subtitle}
                    </p>
                  </div>
                );
              }
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-testid={`world-card-${entry.id}`}
                  onClick={() => onSelectWorld(entry.id)}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'border-[#FFB830] bg-amber-400/12'
                      : 'border-slate-700 bg-slate-900/60 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-slate-50">
                      {entry.name}
                    </span>
                    <Sparkles className="w-3.5 h-3.5 text-[#FFB830] shrink-0" />
                  </div>
                  <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                    {entry.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Difficulty Picker */}
        <section
          aria-label="Difficulty selection"
          className="rounded-2xl border border-sky-300/20 bg-[#101B36] p-3.5 shadow-xl"
        >
          <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400 mb-2">
            Rival Difficulty
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {DIFFICULTY_ORDER.map((diffId) => {
              const cfg = DIFFICULTIES[diffId];
              const active = selectedDifficulty === diffId;
              return (
                <button
                  key={diffId}
                  type="button"
                  data-testid={`difficulty-btn-${diffId}`}
                  aria-pressed={active}
                  onClick={() => onSelectDifficulty(diffId)}
                  className={`min-h-[44px] px-2 py-2 rounded-xl border text-center transition-colors ${
                    active
                      ? 'border-[#38BDF8] bg-sky-400/18 text-slate-50'
                      : 'border-slate-700/80 bg-slate-900/60 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span className="block text-[11px] sm:text-xs font-bold leading-tight">
                    {cfg.name}
                  </span>
                </button>
              );
            })}
          </div>
          <p
            data-testid="difficulty-tagline"
            className="text-xs text-sky-200/90 text-center mt-2.5 leading-snug"
          >
            {activeDiff.tagline}
          </p>
        </section>

        {/* Start New Match CTA */}
        <button
          type="button"
          data-testid="start-new-match-btn"
          data-start={!savedMatch ? 'true' : undefined}
          onClick={(e) => {
            e.currentTarget.blur();
            handleRequestStartNew();
          }}
          className={`w-full min-h-[48px] px-6 rounded-xl font-bold text-base tracking-wide active:scale-[0.98] transition-transform inline-flex items-center justify-center gap-2 whitespace-nowrap ${
            savedMatch
              ? 'border border-sky-300/35 bg-[#152447] text-slate-50 hover:border-sky-300/65'
              : 'bg-[#FFB830] text-[#0B1326] hover:bg-[#FFC759] shadow-[0_8px_24px_rgba(255,184,48,0.28)]'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
          Start New Match
        </button>
      </div>

      <p className="text-[11px] sm:text-xs text-slate-300/90 text-center tracking-wide pb-1 shrink-0">
        Drag to Pan · Pinch or Scroll to Zoom · Tap Hex to Command
      </p>

      {/* Overwrite Confirmation Modal */}
      {confirmOverwrite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#070C1A]/80"
          role="dialog"
          aria-modal="true"
          aria-label="Overwrite saved match"
        >
          <div className="w-full max-w-xs rounded-2xl border border-amber-400/40 bg-[#101B36] p-5 shadow-2xl">
            <h2 className="font-display text-lg font-bold text-slate-50 text-center">
              Overwrite saved match?
            </h2>
            <p className="text-xs text-slate-300 text-center mt-2 leading-relaxed">
              Starting a new expedition on {DIFFICULTIES[selectedDifficulty].name} will replace your Turn {savedMatch?.state.turn} save.
            </p>
            <div className="flex gap-2 mt-4">
              <button
                type="button"
                data-testid="overwrite-cancel-btn"
                onClick={() => setConfirmOverwrite(false)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 font-semibold text-sm hover:border-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="overwrite-confirm-btn"
                onClick={() => {
                  setConfirmOverwrite(false);
                  onStartNewMatch();
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-sm hover:bg-[#FFC759]"
              >
                Start Fresh
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
