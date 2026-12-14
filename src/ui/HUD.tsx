import { useState } from 'react';
import { Crosshair, Flame, Pause, Volume2, VolumeX } from 'lucide-react';
import type { CinemaMode } from '../engine/combat';
import type { FogState, GameState, UnitInstance } from '../engine/gameState';
import { xpThresholdForNextLevel } from '../engine/gameState';
import type { HexTile } from '../engine/hexMath';
import type { TerrainDefinition, WorldPack } from '../worlds/types';
import { ActionPill } from './ActionPill';
import { GlimmerIcon, SunFruitIcon, useResolvedAssetUrl } from './GameIcons';
import { SanctuaryDrawer } from './SanctuaryDrawer';
import { SpellBar } from './SpellBar';

export interface HUDProps {
  gameState: GameState;
  pack: WorldPack;
  selectedTile: HexTile | null;
  selectedTerrain: TerrainDefinition | null;
  selectedFog: FogState;
  selectedIsWarm: boolean;
  selectedUnit: UnitInstance | null;
  canClaimGrove: boolean;
  readyCount: number;
  isAnimating: boolean;
  isMuted: boolean;
  aiSpeed: 1 | 2;
  cinemaMode: CinemaMode;
  onToggleMute: () => void;
  onToggleAiSpeed: () => void;
  onToggleCinemaMode: () => void;
  onCenterMap: () => void;
  onPause: () => void;
  onConfirmMove: () => void;
  onCancelMove: () => void;
  onConfirmCombat: () => void;
  onCancelCombat: () => void;
  onClaimGrove: () => void;
  onStartSpellTargeting: (spellId: string) => void;
  onCancelSpellTargeting: () => void;
  onOpenSanctuary: (sanctuaryKey: string) => void;
  onCloseSanctuary: () => void;
  onUpgradeSanctuary: () => void;
  onRecruitUnit: (unitTypeId: string) => void;
  onSmartEndTurn: () => void;
  onForceEndTurn: () => void;
}

export function HUD({
  gameState,
  pack,
  selectedTile,
  selectedTerrain,
  selectedFog,
  selectedIsWarm,
  selectedUnit,
  canClaimGrove,
  readyCount,
  isAnimating,
  isMuted,
  aiSpeed,
  cinemaMode,
  onToggleMute,
  onToggleAiSpeed,
  onToggleCinemaMode,
  onCenterMap,
  onPause,
  onConfirmMove,
  onCancelMove,
  onConfirmCombat,
  onCancelCombat,
  onClaimGrove,
  onStartSpellTargeting,
  onCancelSpellTargeting,
  onOpenSanctuary,
  onCloseSanctuary,
  onUpgradeSanctuary,
  onRecruitUnit,
  onSmartEndTurn,
  onForceEndTurn,
}: HUDProps) {
  const [spellMenuOpen, setSpellMenuOpen] = useState(false);
  const lumaPortraitUrl = useResolvedAssetUrl('ui/luma_portrait.webp', pack.id);
  const isEnemyTurn = gameState.mode === 'enemy_turn';

  const cinemaLabel =
    cinemaMode === 'hero_ko'
      ? '⭐ Hero & KO'
      : cinemaMode === 'all'
      ? '🎬 All'
      : '⚡ Off';

  const selectedUnitDef = selectedUnit
    ? pack.unitDefinitions[selectedUnit.typeId]
    : null;

  const isVisibleUnit =
    Boolean(selectedUnit) &&
    (selectedUnit!.owner === 'player' || selectedFog === 'visible');

  const unitIsWarm = selectedUnit
    ? Boolean(gameState.warmthMap[`${selectedUnit.q},${selectedUnit.r}`]) ||
      (selectedUnit.warmedUntilTurn ?? 0) > gameState.turn
    : false;

  const unitImmuneToChill =
    selectedUnitDef?.tags.includes('scout') ?? false;

  const moveCostLabel = selectedTerrain
    ? selectedTerrain.impassable
      ? selectedTerrain.allowedTags?.includes('scout')
        ? 'Scout Only'
        : 'Blocked'
      : String(selectedTerrain.moveCost)
    : '-';

  const defenseLabel = selectedTerrain
    ? selectedTerrain.defenseBonus === 0
      ? '0%'
      : `${selectedTerrain.defenseBonus > 0 ? '+' : ''}${Math.round(
          selectedTerrain.defenseBonus * 100
        )}%`
    : '0%';

  const standingOnOwnedSanctuaryKey =
    selectedTile &&
    selectedTile.terrainId === 'sunfruit_sanctuary' &&
    selectedTile.owner === 'player'
      ? selectedTile.key
      : null;

  const isSpellTargeting = gameState.mode === 'spell_targeting';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4 safe-area-hud">
      {/* Top Area */}
      <div className="flex flex-col gap-2">
        {isEnemyTurn ? (
          <div className="flex items-center justify-between gap-2">
            <div
              data-testid="rival-turn-banner"
              className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-2 rounded-2xl border border-rose-400/50 bg-[#101B36] shadow-lg"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[#FB7185] animate-pulse shrink-0" />
              <span className="font-semibold text-sm text-rose-100 whitespace-nowrap">
                Rival Turn
              </span>
              <span aria-hidden="true" className="text-slate-600">
                •
              </span>
              <button
                type="button"
                data-testid="ai-speed-toggle"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleAiSpeed();
                }}
                aria-label={`Toggle Rival speed, currently ${aiSpeed}x`}
                className="min-h-[32px] px-2.5 rounded-lg border border-rose-300/40 bg-rose-400/15 text-rose-100 font-mono-num text-xs font-bold hover:bg-rose-400/25 active:scale-95 transition-transform"
              >
                {aiSpeed}×
              </button>
            </div>

            <button
              type="button"
              data-testid="mute-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              title={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border text-slate-200 hover:text-white active:scale-95 transition-transform"
              style={{
                backgroundColor: pack.palette.hudSurface,
                borderColor: pack.palette.hudBorder,
              }}
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-rose-300" />
              ) : (
                <Volume2 className="w-4 h-4 sm:w-5 sm:h-5 text-sky-300" />
              )}
            </button>
          </div>
        ) : isSpellTargeting ? (
          <SpellBar
            pack={pack}
            glimmer={gameState.resources.glimmer}
            isOpen={false}
            isTargeting={true}
            activeSpellId={gameState.activeSpellId}
            isAnimating={isAnimating}
            onToggleOpen={() => {}}
            onSelectSpell={() => {}}
            onCancelTargeting={() => {
              setSpellMenuOpen(false);
              onCancelSpellTargeting();
            }}
          />
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-start justify-between gap-1.5 sm:gap-2">
              {/* Resources Pill */}
              <div
                className="pointer-events-auto flex items-center gap-2 sm:gap-5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-2xl border shadow-lg min-w-0"
                style={{
                  backgroundColor: pack.palette.hudSurface,
                  borderColor: pack.palette.hudBorder,
                }}
              >
                <div
                  className="flex items-center gap-1 sm:gap-2 shrink-0"
                  aria-label={pack.resourceNames.primary}
                >
                  <SunFruitIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  <div className="leading-tight">
                    <div className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400 whitespace-nowrap">
                      {pack.resourceNames.primary}
                    </div>
                    <div
                      data-testid="resource-sunfruit"
                      className="font-mono-num text-sm sm:text-lg font-bold text-[#FFB830]"
                    >
                      {Math.round(gameState.resources.sunFruit)}
                    </div>
                  </div>
                </div>

                <div className="h-5 sm:h-6 w-px bg-slate-700/80 shrink-0" aria-hidden="true" />

                <div
                  className="flex items-center gap-1 sm:gap-2 shrink-0"
                  aria-label={pack.resourceNames.secondary}
                >
                  <GlimmerIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  <div className="leading-tight">
                    <div className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400 whitespace-nowrap">
                      {pack.resourceNames.secondary}
                    </div>
                    <div
                      data-testid="resource-glimmer"
                      className="font-mono-num text-sm sm:text-lg font-bold text-[#7DD3FC]"
                    >
                      {Math.round(gameState.resources.glimmer)}
                    </div>
                  </div>
                </div>

                <div className="h-5 sm:h-6 w-px bg-slate-700/80 shrink-0" aria-hidden="true" />

                <div className="leading-tight shrink-0" aria-label="Turn number">
                  <div className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400 whitespace-nowrap">
                    Turn
                  </div>
                  <div
                    data-testid="turn-counter"
                    className="font-mono-num text-sm sm:text-lg font-bold text-slate-50"
                  >
                    {gameState.turn}
                  </div>
                </div>
              </div>

              {/* Utility Buttons */}
              <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="mute-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onToggleMute();
                  }}
                  aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                  title={isMuted ? 'Unmute audio' : 'Mute audio'}
                  className="min-h-[44px] min-w-[40px] sm:min-w-[44px] flex items-center justify-center rounded-xl border text-slate-200 hover:text-white active:scale-95 transition-transform"
                  style={{
                    backgroundColor: pack.palette.hudSurface,
                    borderColor: pack.palette.hudBorder,
                  }}
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-rose-300" />
                  ) : (
                    <Volume2 className="w-4 h-4 sm:w-5 sm:h-5 text-sky-300" />
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onCenterMap();
                  }}
                  aria-label="Center map"
                  title="Center map"
                  className="min-h-[44px] min-w-[40px] sm:min-w-[44px] flex items-center justify-center rounded-xl border text-slate-200 hover:text-white active:scale-95 transition-transform"
                  style={{
                    backgroundColor: pack.palette.hudSurface,
                    borderColor: pack.palette.hudBorder,
                  }}
                >
                  <Crosshair className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onPause();
                  }}
                  aria-label="Menu"
                  title="Menu [P]"
                  className="min-h-[44px] min-w-[40px] sm:min-w-[44px] flex items-center justify-center rounded-xl border text-slate-200 hover:text-white active:scale-95 transition-transform"
                  style={{
                    backgroundColor: pack.palette.hudSurface,
                    borderColor: pack.palette.hudBorder,
                  }}
                >
                  <Pause className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </div>
            </div>

            {/* Sub-row: Cinema Mode Toggle Pill + Spells */}
            <div className="flex items-start justify-end gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                data-testid="cinema-mode-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleCinemaMode();
                }}
                aria-label={`Combat cutscene mode: ${cinemaLabel}`}
                title="Toggle 2.5D Battle Cutscenes"
                className={`pointer-events-auto min-h-[44px] px-2.5 sm:px-3 rounded-xl border text-[11px] sm:text-xs font-semibold whitespace-nowrap active:scale-95 transition-transform ${
                  cinemaMode === 'hero_ko'
                    ? 'text-amber-200'
                    : cinemaMode === 'all'
                    ? 'text-sky-200'
                    : 'text-slate-400'
                }`}
                style={{
                  backgroundColor: pack.palette.hudSurface,
                  borderColor: pack.palette.hudBorder,
                }}
              >
                {cinemaLabel}
              </button>

              <SpellBar
                pack={pack}
                glimmer={gameState.resources.glimmer}
                isOpen={spellMenuOpen}
                isTargeting={false}
                activeSpellId={gameState.activeSpellId}
                isAnimating={isAnimating}
                onToggleOpen={() => setSpellMenuOpen((v) => !v)}
                onSelectSpell={(spellId) => {
                  setSpellMenuOpen(false);
                  onStartSpellTargeting(spellId);
                }}
                onCancelTargeting={onCancelSpellTargeting}
              />
            </div>

            {gameState.lumaRespawnTurns > 0 && (
              <div
                data-testid="luma-resting-badge"
                className="self-start pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border border-amber-400/45 bg-[#101B36] text-xs font-semibold text-amber-200 shadow"
              >
                Luma resting: {gameState.lumaRespawnTurns}{' '}
                {gameState.lumaRespawnTurns === 1 ? 'turn' : 'turns'}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Dock */}
      {!isEnemyTurn && (
        <div className="flex flex-col gap-2 max-w-2xl w-full mx-auto">
          {gameState.mode === 'sanctuary_drawer' && gameState.activeSanctuaryKey ? (
            <SanctuaryDrawer
              gameState={gameState}
              sanctuaryKey={gameState.activeSanctuaryKey}
              pack={pack}
              isAnimating={isAnimating}
              onUpgrade={onUpgradeSanctuary}
              onRecruit={onRecruitUnit}
              onClose={onCloseSanctuary}
            />
          ) : (
          <ActionPill
            previewMove={gameState.previewMove}
            previewCombat={gameState.previewCombat}
            canClaimGrove={canClaimGrove}
            claimUnitIsHero={selectedUnit?.typeId === pack.heroUnitId}
            pack={pack}
            isAnimating={isAnimating}
            onConfirmMove={onConfirmMove}
            onCancelMove={onCancelMove}
            onConfirmCombat={onConfirmCombat}
            onCancelCombat={onCancelCombat}
            onClaimGrove={onClaimGrove}
          />
        )}

        {/* Compact Status Strip & Smart End Turn */}
        <div
          className="pointer-events-auto flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-3.5 py-2.5 rounded-2xl border shadow-lg"
          style={{
            backgroundColor: pack.palette.hudSurface,
            borderColor: pack.palette.hudBorder,
          }}
        >
          <div className="min-w-0 flex-1" data-testid="terrain-stats">
            {isVisibleUnit && selectedUnit && selectedUnitDef ? (
              <div className="flex items-center gap-2 min-w-0">
                {selectedUnit.typeId === pack.heroUnitId && lumaPortraitUrl && (
                  <img
                    src={lumaPortraitUrl}
                    alt=""
                    aria-hidden="true"
                    className="w-9 h-9 rounded-xl object-contain border border-amber-400/40 bg-[#0B1326] shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      data-testid="selected-unit-name"
                      className={`font-semibold text-sm sm:text-base truncate ${
                        selectedUnit.owner === 'player'
                          ? 'text-sky-300'
                          : 'text-rose-400'
                      }`}
                    >
                      {selectedUnitDef.name}
                    </span>
                  {selectedUnit.typeId === pack.heroUnitId && (
                    <span
                      data-testid="luma-level-badge"
                      className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-amber-400/15 text-[#FFB830] shrink-0"
                    >
                      Lv.{selectedUnit.level} ({selectedUnit.xp}/
                      {xpThresholdForNextLevel(selectedUnit.level)})
                    </span>
                  )}
                  {selectedUnit.isDazed && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 shrink-0">
                      Dazed
                    </span>
                  )}
                  <span className="text-xs text-slate-300 whitespace-nowrap hidden sm:inline">
                    ·{' '}
                    {selectedUnit.owner === 'player'
                      ? unitIsWarm || unitImmuneToChill
                        ? unitImmuneToChill && !unitIsWarm
                          ? 'Chill-Immune'
                          : 'Warm'
                        : 'Chilled ❄'
                      : 'Enemy'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-300 mt-0.5">
                  <span className="font-mono-num" data-testid="selected-unit-hp">
                    HP{' '}
                    <strong className="text-slate-100">
                      {selectedUnit.hp}/{selectedUnit.maxHp}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-mono-num" data-testid="selected-unit-mp">
                    MP{' '}
                    <strong className="text-[#FFB830]">
                      {selectedUnit.mp}/{selectedUnit.maxMp}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-mono-num">
                    ATK <strong className="text-rose-300">{selectedUnit.atk}</strong>
                  </span>
                  {standingOnOwnedSanctuaryKey &&
                    gameState.mode !== 'sanctuary_drawer' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onOpenSanctuary(standingOnOwnedSanctuaryKey);
                        }}
                        data-testid="open-grove-btn"
                        className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-400/40 text-[#FFB830] font-semibold text-[11px] hover:bg-amber-400/30"
                      >
                        <Flame className="w-3 h-3" />
                        Grove
                      </button>
                    )}
                </div>
                </div>
              </div>
            ) : selectedTile && selectedTerrain && selectedFog !== 'unexplored' ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="font-semibold text-sm sm:text-base text-slate-50 truncate"
                    data-testid="terrain-name"
                  >
                    {selectedTerrain.name}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-xs text-slate-400 whitespace-nowrap">
                    {selectedIsWarm ? 'Warm' : 'Chilled ❄'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-300 mt-0.5">
                  <span data-testid="terrain-defense">
                    Def{' '}
                    <strong className="font-mono-num text-sky-300">
                      {defenseLabel}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span data-testid="terrain-movecost">
                    Move{' '}
                    <strong className="font-mono-num text-amber-300">
                      {moveCostLabel}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-mono-num text-slate-400">
                    ({selectedTile.coord.q}, {selectedTile.coord.r})
                  </span>
                </div>
              </>
            ) : (
              <div className="text-xs sm:text-sm text-slate-400" data-testid="terrain-name">
                Unexplored Mist · Tap a revealed hex to inspect
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {readyCount > 0 ? (
              <>
                <button
                  type="button"
                  disabled={isAnimating}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onForceEndTurn();
                  }}
                  data-testid="secondary-end-btn"
                  aria-label="End turn now"
                  className="min-h-[44px] px-2.5 rounded-xl border border-slate-700 bg-slate-800/80 text-slate-300 font-semibold text-xs hover:text-white active:scale-95 transition-transform whitespace-nowrap disabled:opacity-50"
                >
                  End
                </button>
                <button
                  type="button"
                  disabled={isAnimating}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSmartEndTurn();
                  }}
                  data-testid="smart-end-turn-btn"
                  className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-sky-400 text-[#0B1326] font-bold text-sm whitespace-nowrap hover:bg-sky-300 active:scale-95 transition-transform disabled:opacity-50"
                >
                  {readyCount} Ready
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isAnimating}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSmartEndTurn();
                }}
                data-testid="smart-end-turn-btn"
                className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-sm whitespace-nowrap hover:bg-[#FFC759] active:scale-95 transition-transform shadow-[0_0_20px_rgba(255,184,48,0.4)] disabled:opacity-50"
              >
                End Turn
              </button>
            )}
          </div>
        </div>
        </div>
      )}
    </div>
  );
}
