import { ArrowUpCircle, Lock, ShieldAlert, Users, X } from 'lucide-react';
import type { GameState } from '../engine/gameState';
import {
  findRecruitSpawnCoord,
  getUnlockedUnitIdsForTier,
} from '../engine/economy';
import type { WorldPack } from '../worlds/types';
import { GlimmerIcon, SunFruitIcon } from './GameIcons';

export interface SanctuaryDrawerProps {
  gameState: GameState;
  sanctuaryKey: string;
  pack: WorldPack;
  isAnimating: boolean;
  onUpgrade: () => void;
  onRecruit: (unitTypeId: string) => void;
  onClose: () => void;
}

export function SanctuaryDrawer({
  gameState,
  sanctuaryKey,
  pack,
  isAnimating,
  onUpgrade,
  onRecruit,
  onClose,
}: SanctuaryDrawerProps) {
  const tier = gameState.sanctuaryTiers[sanctuaryKey] ?? 1;
  const tierCfg = pack.sanctuaryTiers[tier];
  const nextTierCfg = tier < 3 ? pack.sanctuaryTiers[(tier + 1) as 2 | 3] : null;
  const unlockedIds = getUnlockedUnitIdsForTier(tier, pack);

  const canAffordUpgrade = nextTierCfg
    ? gameState.resources.sunFruit >= nextTierCfg.upgradeCostPrimary &&
      gameState.resources.glimmer >= nextTierCfg.upgradeCostSecondary
    : false;

  const anySpawnOpen =
    findRecruitSpawnCoord(gameState, sanctuaryKey, 'puff_scout', pack) !== null;

  return (
    <div
      data-testid="sanctuary-drawer"
      className="pointer-events-auto w-full max-w-2xl mx-auto rounded-2xl border p-3.5 shadow-2xl"
      style={{
        backgroundColor: 'rgba(15, 24, 46, 0.96)',
        borderColor: 'rgba(255, 184, 48, 0.45)',
      }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-400/15 text-[#FFB830] border border-amber-400/35">
              Tier {tier} · {tierCfg.name}
            </span>
            <span className="text-xs text-slate-300 font-mono-num">
              +{tierCfg.primaryPerTurn} 🍊
              {tierCfg.secondaryPerTurn > 0 ? ` · +${tierCfg.secondaryPerTurn} ✦` : ''}
            </span>
          </div>
          <p className="text-[11px] text-slate-300 mt-1 leading-snug">
            {tierCfg.description}
          </p>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onClose();
          }}
          data-testid="close-sanctuary-btn"
          aria-label="Close Sanctuary drawer"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-700 bg-slate-800/90 text-slate-300 hover:text-white active:scale-95 transition-transform shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Upgrade Banner */}
      {nextTierCfg && (
        <div className="mb-3 p-2.5 rounded-xl border border-amber-400/25 bg-[#162240] flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-amber-200">
              Upgrade to Tier {nextTierCfg.tier}: {nextTierCfg.name}
            </div>
            <div className="text-[11px] text-slate-300 mt-0.5 truncate">
              {nextTierCfg.description}
            </div>
          </div>

          <button
            type="button"
            disabled={!canAffordUpgrade || isAnimating}
            onClick={(e) => {
              e.currentTarget.blur();
              onUpgrade();
            }}
            data-testid="upgrade-sanctuary-btn"
            className="min-h-[44px] px-3 rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-xs flex items-center gap-1.5 hover:bg-[#FFC759] active:scale-95 transition-transform disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            <ArrowUpCircle className="w-4 h-4" />
            <span className="font-mono-num">
              {nextTierCfg.upgradeCostPrimary}🍊 {nextTierCfg.upgradeCostSecondary}✦
            </span>
          </button>
        </div>
      )}

      {/* Recruitment Section */}
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Users className="w-3.5 h-3.5 text-sky-300" />
          <span>Recruit Squad</span>
        </div>
        {!anySpawnOpen && (
          <span
            data-testid="clear-space-msg"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Clear a space nearby
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {pack.recruitableUnitIds.map((unitId) => {
          const def = pack.unitDefinitions[unitId];
          if (!def) return null;
          const isUnlocked = unlockedIds.includes(unitId);
          const spawnCoord = findRecruitSpawnCoord(
            gameState,
            sanctuaryKey,
            unitId,
            pack
          );
          const canAfford =
            gameState.resources.sunFruit >= def.cost.primary &&
            gameState.resources.glimmer >= def.cost.secondary;
          const disabled =
            !isUnlocked || !spawnCoord || !canAfford || isAnimating;

          return (
            <button
              key={unitId}
              type="button"
              disabled={disabled}
              onClick={(e) => {
                e.currentTarget.blur();
                onRecruit(unitId);
              }}
              data-testid={`recruit-${unitId}-btn`}
              className="min-h-[54px] p-2 rounded-xl border text-left transition-transform active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex flex-col justify-between"
              style={{
                backgroundColor: isUnlocked
                  ? 'rgba(26, 39, 68, 0.92)'
                  : 'rgba(15, 23, 42, 0.75)',
                borderColor:
                  !disabled
                    ? 'rgba(125, 211, 252, 0.36)'
                    : 'rgba(71, 85, 105, 0.35)',
              }}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="text-xs font-bold text-slate-100 truncate">
                  {def.name}
                </span>
                {!isUnlocked ? (
                  <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-300 shrink-0">
                    <Lock className="w-3 h-3" />
                    T2
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-mono-num font-bold text-[#FFB830] shrink-0">
                    {def.cost.primary}
                    <SunFruitIcon className="w-3.5 h-3.5" />
                    {def.cost.secondary > 0 && (
                      <>
                        {def.cost.secondary}
                        <GlimmerIcon className="w-3.5 h-3.5" />
                      </>
                    )}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-400 truncate mt-0.5">
                {!spawnCoord && isUnlocked
                  ? 'Clear a space nearby'
                  : `ATK ${def.attack} · HP ${def.maxHp} · MP ${def.move}`}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
