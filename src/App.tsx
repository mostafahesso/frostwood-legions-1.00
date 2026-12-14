import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getWorldPackById } from './worlds/registry';
import type { DifficultyId } from './worlds/types';
import { type AxialCoord, hexKey } from './engine/hexMath';
import {
  type GameState,
  applyLumaTalent,
  createInitialGameState,
  enterMode,
  getAvailableLumaTalents,
  getUnitAtCoord,
} from './engine/gameState';
import {
  type ReachableHexInfo,
  executeMoveStepByStep,
  getReachableHexes,
} from './engine/movement';
import {
  type CinemaMode,
  type CombatAnimationData,
  type CombatCutsceneScript,
  executeCombat,
  getAttackableTargetKeys,
  previewCombat,
  shouldPlayCombatCutscene,
} from './engine/combat';
import { castSpell, getValidSpellTargets } from './engine/spells';
import {
  canClaimSanctuary,
  claimSanctuary,
  recruitUnitAtSanctuary,
  upgradeSanctuary,
} from './engine/economy';
import {
  type AIActionStep,
  finalizeEnemyTurn,
  planEnemyTurn,
} from './engine/aiController';
import {
  type SavedMatchPayload,
  clearSavedMatch,
  getCinemaModePreference,
  loadMatch,
  saveMatch,
  setCinemaModePreference,
} from './engine/storage';
import {
  initAudioOnGesture,
  isAudioMuted,
  playAttack,
  playBonk,
  playChime,
  playDefeat,
  playLevelUp,
  playMove,
  playSpell,
  playTap,
  playVictory,
  toggleAudioMuted,
} from './engine/audio';
import {
  type ActiveTween,
  type CameraPanRequest,
  CanvasBoard,
  type SpellEffectAnim,
} from './renderer/CanvasBoard';
import {
  preloadWorldAssets,
  probeIntroVideoAvailable,
} from './renderer/spriteLoader';
import { CombatCutscene } from './ui/CombatCutscene';
import { HUD } from './ui/HUD';
import { IntroModal } from './ui/IntroModal';
import { LevelUpModal } from './ui/LevelUpModal';
import { MatchEndModal } from './ui/MatchEndModal';
import { PauseModal } from './ui/PauseModal';
import { TitleScreen } from './ui/TitleScreen';

const INTRO_SEEN_KEY = 'frostwood_intro_seen';

type ShellScreen = 'TITLE_MENU' | 'PLAYING' | 'PAUSED';

export default function App() {
  const [selectedWorldId, setSelectedWorldId] = useState<string>('frostwood');
  const [selectedDifficulty, setSelectedDifficulty] =
    useState<DifficultyId>('normal');
  const [savedMatch, setSavedMatch] = useState<SavedMatchPayload | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(() => isAudioMuted());
  const [aiSpeed, setAiSpeed] = useState<1 | 2>(1);
  const [cinemaMode, setCinemaMode] = useState<CinemaMode>(() =>
    getCinemaModePreference()
  );

  const [gameState, setGameState] = useState<GameState>(() =>
    createInitialGameState(getWorldPackById('frostwood'), 2026, 'normal')
  );

  const [screen, setScreen] = useState<ShellScreen>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        return 'PLAYING';
      }
    }
    return 'TITLE_MENU';
  });

  const [activeTween, setActiveTween] = useState<ActiveTween | null>(null);
  const [activeCombatAnim, setActiveCombatAnim] =
    useState<CombatAnimationData | null>(null);
  const [activeCutscene, setActiveCutscene] = useState<{
    script: CombatCutsceneScript;
    isFast: boolean;
  } | null>(null);
  const [activeSpellEffect, setActiveSpellEffect] =
    useState<SpellEffectAnim | null>(null);
  const [introModalState, setIntroModalState] = useState<{
    open: boolean;
    hasVideo: boolean;
  }>({ open: false, hasVideo: false });
  const [confirmExitToTitle, setConfirmExitToTitle] = useState<boolean>(false);
  const [cameraPanRequest, setCameraPanRequest] =
    useState<CameraPanRequest | null>(null);

  const pendingStateRef = useRef<GameState | null>(null);
  const aiQueueRef = useRef<AIActionStep[]>([]);
  const aiActiveRef = useRef<boolean>(false);
  const aiTimerRef = useRef<number | null>(null);
  const aiRunIdRef = useRef<number>(0);
  const aiSpeedRef = useRef<1 | 2>(aiSpeed);
  aiSpeedRef.current = aiSpeed;
  const cinemaModeRef = useRef<CinemaMode>(cinemaMode);
  cinemaModeRef.current = cinemaMode;
  const historyGuardPushedRef = useRef<boolean>(false);

  const pack = useMemo(
    () => getWorldPackById(gameState.worldId),
    [gameState.worldId]
  );

  const isAnimating =
    activeTween !== null ||
    activeCombatAnim !== null ||
    activeCutscene !== null ||
    activeSpellEffect !== null;

  // Lazy Web Audio unlock on first gesture
  useEffect(() => {
    const unlock = () => initAudioOnGesture();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Non-blocking asset manifest preload
  useEffect(() => {
    void preloadWorldAssets(pack);
  }, [pack]);

  // Load saved expedition & check first-launch intro video on mount (respect ?autostart=1)
  useEffect(() => {
    let active = true;
    const params =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : null;
    const isAutostart = params?.get('autostart') === '1';

    void loadMatch().then((loaded) => {
      if (!active) return;
      setSavedMatch(loaded);
      if (isAutostart && loaded) {
        setGameState(loaded.state);
        setSelectedWorldId(loaded.state.worldId);
        setSelectedDifficulty(loaded.state.difficulty);
      }
    });

    if (!isAutostart && typeof window !== 'undefined') {
      let alreadySeen = false;
      try {
        alreadySeen = window.localStorage.getItem(INTRO_SEEN_KEY) === '1';
      } catch {
        alreadySeen = true;
      }
      if (!alreadySeen) {
        const defaultPack = getWorldPackById('frostwood');
        void probeIntroVideoAvailable(defaultPack.introVideoUrl).then(
          (available) => {
            if (!active) return;
            try {
              window.localStorage.setItem(INTRO_SEEN_KEY, '1');
            } catch {
              // Ignore
            }
            if (available) {
              setIntroModalState({ open: true, hasVideo: true });
            }
          }
        );
      }
    }

    return () => {
      active = false;
    };
  }, []);

  // Clear AI playback timer on unmount
  useEffect(() => {
    return () => {
      if (aiTimerRef.current !== null) {
        window.clearTimeout(aiTimerRef.current);
      }
    };
  }, []);

  // Expose top-level state attribute for accessibility / verification
  useEffect(() => {
    document.body.dataset.state =
      screen === 'TITLE_MENU'
        ? 'title'
        : screen === 'PAUSED'
        ? 'paused'
        : gameState.mode === 'match_end'
        ? 'gameover'
        : gameState.mode === 'enemy_turn'
        ? 'enemy_turn'
        : 'playing';
  }, [gameState.mode, screen]);

  const cancelAiPlayback = useCallback(() => {
    aiRunIdRef.current += 1;
    aiActiveRef.current = false;
    aiQueueRef.current = [];
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
  }, []);

  const persistSettledState = useCallback((next: GameState) => {
    if (next.matchOutcome !== 'ongoing') {
      void clearSavedMatch();
      setSavedMatch(null);
      return;
    }
    if (next.mode !== 'enemy_turn' && next.mode !== 'title') {
      void saveMatch(next).then(() => {
        setSavedMatch({
          schemaVersion: 1,
          savedAt: Date.now(),
          state: next,
        });
      });
    }
  }, []);

  const commitSettledState = useCallback(
    (rawNext: GameState) => {
      let next = rawNext;
      if (next.matchOutcome !== 'ongoing') {
        cancelAiPlayback();
        next = enterMode(next, 'match_end');
        if (next.matchOutcome === 'victory') playVictory();
        else playDefeat();
        setGameState(next);
        persistSettledState(next);
        return;
      }

      if (
        next.pendingLevelUps > 0 &&
        next.mode !== 'level_up_modal' &&
        next.mode !== 'enemy_turn'
      ) {
        playLevelUp();
        next = enterMode(next, 'level_up_modal');
      }

      setGameState(next);
      persistSettledState(next);
    },
    [cancelAiPlayback, persistSettledState]
  );

  const advanceAiPlayback = useCallback(
    (currentBoardState: GameState, runId: number) => {
      if (runId !== aiRunIdRef.current) return;

      let workingState = currentBoardState;

      // Collapse any consecutive non-visible steps in 0ms with zero camera pan
      while (aiQueueRef.current.length > 0) {
        const nextStep = aiQueueRef.current[0];
        if (nextStep.wasVisibleToPlayer) {
          break;
        }
        aiQueueRef.current.shift();
        workingState = nextStep.postState;
      }

      if (aiQueueRef.current.length === 0) {
        aiActiveRef.current = false;
        const finished = finalizeEnemyTurn(workingState, pack);
        commitSettledState(finished);
        return;
      }

      const step = aiQueueRef.current.shift()!;
      setGameState(workingState);

      if (step.focusCoord) {
        setCameraPanRequest({
          id: Date.now() + step.id,
          coord: step.focusCoord,
        });
      }

      if (step.kind === 'move' && step.unitId && step.path && step.path.length >= 2) {
        playMove();
        pendingStateRef.current = step.postState;
        setActiveTween({
          id: step.id,
          unitId: step.unitId,
          path: step.path,
        });
        return;
      }

      if (step.kind === 'attack' && step.combatAnim) {
        pendingStateRef.current = step.postState;
        if (
          step.cutsceneScript &&
          shouldPlayCombatCutscene(
            step.cutsceneScript,
            cinemaModeRef.current,
            step.wasVisibleToPlayer
          )
        ) {
          setActiveCutscene({
            script: step.cutsceneScript,
            isFast: aiSpeedRef.current === 2,
          });
          return;
        }
        if (step.combatAnim.knockbackSlide) playBonk();
        else playAttack();
        setActiveCombatAnim(step.combatAnim);
        return;
      }

      // Visible spell / claim / upgrade / recruit
      if (step.kind === 'spell') playSpell();
      else playChime();

      setGameState(step.postState);
      const delayMs = aiSpeedRef.current === 2 ? 150 : 320;
      aiTimerRef.current = window.setTimeout(() => {
        aiTimerRef.current = null;
        advanceAiPlayback(step.postState, runId);
      }, delayMs);
    },
    [commitSettledState, pack]
  );

  const startEnemyTurn = useCallback(
    (baseState: GameState) => {
      cancelAiPlayback();
      const runId = aiRunIdRef.current;
      const entered = enterMode(baseState, 'enemy_turn');
      setGameState(entered);

      const steps = planEnemyTurn(entered, pack);
      aiQueueRef.current = steps;
      aiActiveRef.current = true;
      advanceAiPlayback(entered, runId);
    },
    [advanceAiPlayback, cancelAiPlayback, pack]
  );

  const handleStartNewMatch = useCallback(() => {
    cancelAiPlayback();
    void clearSavedMatch();
    setSavedMatch(null);
    pendingStateRef.current = null;
    setActiveTween(null);
    setActiveCombatAnim(null);
    setActiveCutscene(null);
    setActiveSpellEffect(null);
    setConfirmExitToTitle(false);

    const chosenPack = getWorldPackById(selectedWorldId);
    const fresh = createInitialGameState(chosenPack, 2026, selectedDifficulty);
    commitSettledState(fresh);

    const luma = fresh.units.find((u) => u.owner === 'player');
    if (luma) {
      setCameraPanRequest({ id: Date.now(), coord: { q: luma.q, r: luma.r } });
    }
    setScreen('PLAYING');
  }, [cancelAiPlayback, commitSettledState, selectedDifficulty, selectedWorldId]);

  const handleResumeMatch = useCallback(() => {
    if (!savedMatch) return;
    cancelAiPlayback();
    pendingStateRef.current = null;
    setActiveTween(null);
    setActiveCombatAnim(null);
    setActiveCutscene(null);
    setActiveSpellEffect(null);
    setConfirmExitToTitle(false);
    setSelectedWorldId(savedMatch.state.worldId);
    setSelectedDifficulty(savedMatch.state.difficulty);
    setGameState(savedMatch.state);
    const focus =
      savedMatch.state.units.find((u) => u.owner === 'player') ?? null;
    if (focus) {
      setCameraPanRequest({ id: Date.now(), coord: { q: focus.q, r: focus.r } });
    }
    setScreen('PLAYING');
  }, [cancelAiPlayback, savedMatch]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = toggleAudioMuted();
    setIsMuted(nextMuted);
    if (!nextMuted) playTap();
  }, []);

  const handleToggleAiSpeed = useCallback(() => {
    playTap();
    setAiSpeed((prev) => (prev === 1 ? 2 : 1));
  }, []);

  const handleToggleCinemaMode = useCallback(() => {
    playTap();
    setCinemaMode((prev) => {
      const next: CinemaMode =
        prev === 'hero_ko' ? 'all' : prev === 'all' ? 'off' : 'hero_ko';
      setCinemaModePreference(next);
      return next;
    });
  }, []);

  const handleOpenStory = useCallback(() => {
    playTap();
    const chosenPack = getWorldPackById(selectedWorldId);
    void probeIntroVideoAvailable(chosenPack.introVideoUrl).then((available) => {
      setIntroModalState({ open: true, hasVideo: available });
    });
  }, [selectedWorldId]);

  const selectedUnit = useMemo(() => {
    if (!gameState.selectedUnitId) return null;
    return gameState.units.find((u) => u.id === gameState.selectedUnitId) ?? null;
  }, [gameState.selectedUnitId, gameState.units]);

  const reachableMap = useMemo<Record<string, ReachableHexInfo>>(() => {
    if (
      gameState.mode !== 'unit_selected' ||
      !selectedUnit ||
      selectedUnit.owner !== 'player' ||
      isAnimating
    ) {
      return {};
    }
    return getReachableHexes(gameState, selectedUnit, pack);
  }, [gameState, isAnimating, pack, selectedUnit]);

  const attackableKeys = useMemo<string[]>(() => {
    if (
      gameState.mode !== 'unit_selected' ||
      !selectedUnit ||
      selectedUnit.owner !== 'player' ||
      isAnimating
    ) {
      return [];
    }
    return getAttackableTargetKeys(gameState, selectedUnit);
  }, [gameState, isAnimating, selectedUnit]);

  const spellTargetKeys = useMemo<string[]>(() => {
    if (
      gameState.mode !== 'spell_targeting' ||
      !gameState.activeSpellId ||
      isAnimating
    ) {
      return [];
    }
    return getValidSpellTargets(gameState, gameState.activeSpellId, pack);
  }, [gameState, isAnimating, pack]);

  const canClaimGrove = useMemo(() => {
    if (
      gameState.mode !== 'unit_selected' ||
      !selectedUnit ||
      selectedUnit.owner !== 'player' ||
      isAnimating
    ) {
      return false;
    }
    return canClaimSanctuary(gameState, selectedUnit);
  }, [gameState, isAnimating, selectedUnit]);

  const readyUnits = useMemo(
    () =>
      gameState.units.filter(
        (u) =>
          u.owner === 'player' &&
          (u.mp > 0 ||
            (!u.hasActed &&
              (getAttackableTargetKeys(gameState, u).length > 0 ||
                canClaimSanctuary(gameState, u))))
      ),
    [gameState]
  );

  const executeConfirmedMove = useCallback(
    (unitId: string, path: AxialCoord[]) => {
      if (isAnimating || path.length === 0) return;
      const result = executeMoveStepByStep(gameState, unitId, path, pack);
      if (result.traversedPath.length >= 2) {
        playMove();
        pendingStateRef.current = result.state;
        setGameState((prev) => ({
          ...prev,
          previewMove: null,
          previewCombat: null,
        }));
        setActiveTween({
          id: Date.now(),
          unitId,
          path: result.traversedPath,
        });
      } else {
        commitSettledState(result.state);
      }
    },
    [commitSettledState, gameState, isAnimating, pack]
  );

  const handleTweenComplete = useCallback(
    (tweenId: number) => {
      setActiveTween((curr) => (curr && curr.id === tweenId ? null : curr));
      const next = pendingStateRef.current;
      pendingStateRef.current = null;
      if (!next) return;

      if (aiActiveRef.current) {
        if (next.matchOutcome !== 'ongoing') {
          commitSettledState(next);
          return;
        }
        advanceAiPlayback(next, aiRunIdRef.current);
      } else {
        commitSettledState(next);
      }
    },
    [advanceAiPlayback, commitSettledState]
  );

  const executeConfirmedCombat = useCallback(
    (attackerId: string, defenderId: string) => {
      if (isAnimating) return;
      const result = executeCombat(gameState, attackerId, defenderId, pack);
      pendingStateRef.current = result.state;
      setGameState((prev) => ({
        ...prev,
        previewMove: null,
        previewCombat: null,
      }));
      if (
        shouldPlayCombatCutscene(
          result.cutsceneScript,
          cinemaModeRef.current,
          true
        )
      ) {
        setActiveCutscene({
          script: result.cutsceneScript,
          isFast: false,
        });
        return;
      }
      if (result.animation.knockbackSlide) playBonk();
      else playAttack();
      setActiveCombatAnim(result.animation);
    },
    [gameState, isAnimating, pack]
  );

  const settlePostCombatState = useCallback(
    (next: GameState | null) => {
      if (!next) return;
      if (aiActiveRef.current) {
        if (next.matchOutcome !== 'ongoing') {
          commitSettledState(next);
          return;
        }
        advanceAiPlayback(next, aiRunIdRef.current);
      } else {
        commitSettledState(next);
      }
    },
    [advanceAiPlayback, commitSettledState]
  );

  const handleCombatAnimComplete = useCallback(
    (animId: number) => {
      setActiveCombatAnim((curr) => (curr && curr.id === animId ? null : curr));
      const next = pendingStateRef.current;
      pendingStateRef.current = null;
      settlePostCombatState(next);
    },
    [settlePostCombatState]
  );

  const handleCutsceneComplete = useCallback(() => {
    setActiveCutscene(null);
    const next = pendingStateRef.current;
    pendingStateRef.current = null;
    settlePostCombatState(next);
  }, [settlePostCombatState]);

  const handleConfirmMove = useCallback(() => {
    if (!gameState.previewMove) return;
    executeConfirmedMove(
      gameState.previewMove.unitId,
      gameState.previewMove.path
    );
  }, [executeConfirmedMove, gameState.previewMove]);

  const handleCancelMove = useCallback(() => {
    playTap();
    setGameState((prev) => ({ ...prev, previewMove: null }));
  }, []);

  const handleConfirmCombat = useCallback(() => {
    if (!gameState.previewCombat) return;
    executeConfirmedCombat(
      gameState.previewCombat.attackerId,
      gameState.previewCombat.defenderId
    );
  }, [executeConfirmedCombat, gameState.previewCombat]);

  const handleCancelCombat = useCallback(() => {
    playTap();
    setGameState((prev) => ({ ...prev, previewCombat: null }));
  }, []);

  const handleClaimGrove = useCallback(() => {
    if (!selectedUnit || isAnimating) return;
    const res = claimSanctuary(gameState, selectedUnit.id, pack);
    if (res.ok) {
      playChime();
      commitSettledState(res.state);
    }
  }, [commitSettledState, gameState, isAnimating, pack, selectedUnit]);

  const handleStartSpellTargeting = useCallback((spellId: string) => {
    playTap();
    setGameState((prev) =>
      enterMode(prev, 'spell_targeting', { activeSpellId: spellId })
    );
  }, []);

  const handleCancelSpellTargeting = useCallback(() => {
    playTap();
    setGameState((prev) => enterMode(prev, 'idle'));
  }, []);

  const handleOpenSanctuary = useCallback((sanctuaryKey: string) => {
    playTap();
    setGameState((prev) =>
      enterMode(prev, 'sanctuary_drawer', {
        selectedHexKey: sanctuaryKey,
        activeSanctuaryKey: sanctuaryKey,
      })
    );
  }, []);

  const handleCloseSanctuary = useCallback(() => {
    playTap();
    setGameState((prev) => enterMode(prev, 'idle'));
  }, []);

  const handleUpgradeSanctuary = useCallback(() => {
    if (!gameState.activeSanctuaryKey || isAnimating) return;
    const res = upgradeSanctuary(gameState, gameState.activeSanctuaryKey, pack);
    if (res.ok) {
      playChime();
      commitSettledState(res.state);
    }
  }, [commitSettledState, gameState, isAnimating, pack]);

  const handleRecruitUnit = useCallback(
    (unitTypeId: string) => {
      if (!gameState.activeSanctuaryKey || isAnimating) return;
      const res = recruitUnitAtSanctuary(
        gameState,
        gameState.activeSanctuaryKey,
        unitTypeId,
        pack
      );
      if (res.ok) {
        playChime();
        commitSettledState(res.state);
      }
    },
    [commitSettledState, gameState, isAnimating, pack]
  );

  const handleSelectTalent = useCallback(
    (talentId: string) => {
      playChime();
      const next = applyLumaTalent(gameState, talentId, pack);
      commitSettledState(next);
    },
    [commitSettledState, gameState, pack]
  );

  const handleSelectHex = useCallback(
    (coord: AxialCoord) => {
      if (screen !== 'PLAYING' || isAnimating) return;
      if (
        gameState.mode === 'level_up_modal' ||
        gameState.mode === 'enemy_turn' ||
        gameState.mode === 'match_end'
      ) {
        return;
      }

      const key = hexKey(coord);
      const tile = gameState.tiles[key];
      if (!tile) return;

      // Mode: spell_targeting
      if (gameState.mode === 'spell_targeting' && gameState.activeSpellId) {
        if (!spellTargetKeys.includes(key)) {
          return;
        }
        const spellId = gameState.activeSpellId;
        const castRes = castSpell(gameState, spellId, coord, pack);
        if (castRes.ok) {
          playSpell();
          commitSettledState(castRes.state);
          if (spellId === 'golden_fruit_bonk') {
            setActiveSpellEffect({
              id: Date.now(),
              kind: 'golden_fruit_bonk',
              targetCoord: coord,
            });
          }
        }
        return;
      }

      const occupant = getUnitAtCoord(gameState.units, coord.q, coord.r);

      // Tap 2 on the same combat preview target -> execute combat
      if (
        gameState.previewCombat &&
        gameState.previewCombat.targetKey === key
      ) {
        executeConfirmedCombat(
          gameState.previewCombat.attackerId,
          gameState.previewCombat.defenderId
        );
        return;
      }

      // Tap 1 on an attackable visible enemy -> preview combat
      if (
        gameState.mode === 'unit_selected' &&
        selectedUnit &&
        selectedUnit.owner === 'player' &&
        !selectedUnit.hasActed &&
        occupant &&
        occupant.owner !== 'player' &&
        attackableKeys.includes(key)
      ) {
        const preview = previewCombat(gameState, selectedUnit.id, occupant.id, pack);
        if (preview) {
          playTap();
          setGameState((prev) => ({
            ...prev,
            selectedHexKey: key,
            previewMove: null,
            previewCombat: preview,
          }));
          return;
        }
      }

      // Tap 2 on the same move preview hex -> confirm animated move
      if (
        gameState.previewMove &&
        gameState.previewMove.targetKey === key
      ) {
        executeConfirmedMove(
          gameState.previewMove.unitId,
          gameState.previewMove.path
        );
        return;
      }

      // Tap on a reachable hex while friendly unit with MP > 0 is selected -> preview move
      if (
        gameState.mode === 'unit_selected' &&
        selectedUnit &&
        selectedUnit.owner === 'player' &&
        selectedUnit.mp > 0 &&
        reachableMap[key]
      ) {
        playTap();
        const info = reachableMap[key];
        setGameState((prev) => ({
          ...prev,
          selectedHexKey: key,
          previewCombat: null,
          previewMove: {
            unitId: selectedUnit.id,
            targetKey: key,
            path: info.path,
            totalCost: info.cost,
            chillPenaltySteps: info.chillPenaltySteps,
            remainingMp: info.stoppedByZoC
              ? 0
              : Math.max(0, selectedUnit.mp - info.cost),
          },
        }));
        return;
      }

      // Tap on a friendly unit -> enter unit_selected mode cleanly
      if (occupant && occupant.owner === 'player') {
        playTap();
        setGameState((prev) =>
          enterMode(prev, 'unit_selected', {
            selectedHexKey: key,
            selectedUnitId: occupant.id,
          })
        );
        return;
      }

      // Tap on an unoccupied player-owned Sanctuary -> open SanctuaryDrawer
      if (
        !occupant &&
        tile.terrainId === 'sunfruit_sanctuary' &&
        tile.owner === 'player'
      ) {
        playTap();
        setGameState((prev) =>
          enterMode(prev, 'sanctuary_drawer', {
            selectedHexKey: key,
            activeSanctuaryKey: key,
          })
        );
        return;
      }

      // Smart Deselect / Inspect
      playTap();
      const isVisibleOccupant =
        Boolean(occupant) && gameState.fog[key] === 'visible';
      setGameState((prev) =>
        enterMode(prev, isVisibleOccupant ? 'unit_selected' : 'idle', {
          selectedHexKey: key,
          selectedUnitId: isVisibleOccupant ? occupant!.id : null,
        })
      );
    },
    [
      attackableKeys,
      commitSettledState,
      executeConfirmedCombat,
      executeConfirmedMove,
      gameState,
      isAnimating,
      pack,
      reachableMap,
      screen,
      selectedUnit,
      spellTargetKeys,
    ]
  );

  const handleForceEndTurn = useCallback(() => {
    if (
      screen !== 'PLAYING' ||
      isAnimating ||
      gameState.mode === 'enemy_turn' ||
      gameState.mode === 'match_end'
    ) {
      return;
    }
    playTap();
    startEnemyTurn(gameState);
  }, [gameState, isAnimating, screen, startEnemyTurn]);

  const handleSmartEndTurn = useCallback(() => {
    if (
      screen !== 'PLAYING' ||
      isAnimating ||
      gameState.mode === 'enemy_turn' ||
      gameState.mode === 'match_end'
    ) {
      return;
    }
    playTap();
    if (readyUnits.length === 0) {
      startEnemyTurn(gameState);
      return;
    }

    const currentIdx = readyUnits.findIndex(
      (u) => u.id === gameState.selectedUnitId
    );
    const nextUnit = readyUnits[(currentIdx + 1) % readyUnits.length];
    const nextKey = hexKey({ q: nextUnit.q, r: nextUnit.r });

    setGameState((prev) =>
      enterMode(prev, 'unit_selected', {
        selectedUnitId: nextUnit.id,
        selectedHexKey: nextKey,
      })
    );
    setCameraPanRequest({
      id: Date.now(),
      coord: { q: nextUnit.q, r: nextUnit.r },
    });
  }, [gameState, isAnimating, readyUnits, screen, startEnemyTurn]);

  const handleCenterMap = useCallback(() => {
    playTap();
    const focus =
      selectedUnit ??
      gameState.units.find((u) => u.owner === 'player') ??
      null;
    if (focus) {
      setCameraPanRequest({
        id: Date.now(),
        coord: { q: focus.q, r: focus.r },
      });
    }
  }, [gameState.units, selectedUnit]);

  const handleExitToTitle = useCallback(() => {
    cancelAiPlayback();
    pendingStateRef.current = null;
    setActiveTween(null);
    setActiveCombatAnim(null);
    setActiveCutscene(null);
    setActiveSpellEffect(null);
    setConfirmExitToTitle(false);
    setScreen('TITLE_MENU');
    void loadMatch().then((loaded) => setSavedMatch(loaded));
  }, [cancelAiPlayback]);

  const handleHardwareBack = useCallback(() => {
    if (introModalState.open) {
      setIntroModalState({ open: false, hasVideo: false });
      return;
    }
    if (activeCutscene) {
      handleCutsceneComplete();
      return;
    }
    if (confirmExitToTitle) {
      setConfirmExitToTitle(false);
      return;
    }
    if (screen === 'PAUSED') {
      playTap();
      setScreen('PLAYING');
      return;
    }
    if (screen === 'PLAYING') {
      if (gameState.mode === 'enemy_turn' || gameState.mode === 'match_end') {
        return;
      }
      if (
        gameState.mode === 'sanctuary_drawer' ||
        gameState.mode === 'spell_targeting' ||
        gameState.mode === 'unit_selected'
      ) {
        playTap();
        setGameState((prev) => enterMode(prev, 'idle'));
        return;
      }
      if (gameState.mode === 'idle') {
        playTap();
        setConfirmExitToTitle(true);
      }
    }
  }, [
    activeCutscene,
    confirmExitToTitle,
    gameState.mode,
    handleCutsceneComplete,
    introModalState.open,
    screen,
  ]);

  // Android Capacitor hardware Back button + browser popstate guard
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (screen === 'PLAYING' && !historyGuardPushedRef.current) {
      try {
        window.history.pushState({ frostwoodGuard: true }, '');
        historyGuardPushedRef.current = true;
      } catch {
        // Ignore history restrictions
      }
    } else if (screen === 'TITLE_MENU') {
      historyGuardPushedRef.current = false;
    }

    const onPopState = () => {
      if (screen === 'PLAYING' || screen === 'PAUSED') {
        try {
          window.history.pushState({ frostwoodGuard: true }, '');
        } catch {
          // Ignore
        }
        handleHardwareBack();
      }
    };
    window.addEventListener('popstate', onPopState);

    type CapWindow = Window & {
      Capacitor?: {
        Plugins?: {
          App?: {
            addListener?: (
              event: string,
              cb: () => void
            ) => Promise<{ remove: () => void }> | { remove: () => void };
          };
        };
      };
    };
    const capApp = (window as CapWindow).Capacitor?.Plugins?.App;
    let capHandle: { remove: () => void } | null = null;
    if (capApp?.addListener) {
      const maybePromise = capApp.addListener('backButton', handleHardwareBack);
      if (maybePromise && typeof (maybePromise as Promise<{ remove: () => void }>).then === 'function') {
        void (maybePromise as Promise<{ remove: () => void }>).then((h) => {
          capHandle = h;
        });
      } else {
        capHandle = maybePromise as { remove: () => void };
      }
    }

    return () => {
      window.removeEventListener('popstate', onPopState);
      if (capHandle) {
        capHandle.remove();
      }
    };
  }, [handleHardwareBack, screen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        if (screen === 'TITLE_MENU' && !introModalState.open) {
          const activeTag = document.activeElement?.tagName;
          if (activeTag === 'BUTTON') return;
          e.preventDefault();
          if (savedMatch) handleResumeMatch();
          else handleStartNewMatch();
          return;
        }
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        handleHardwareBack();
        return;
      }

      if (e.key === 'p' || e.key === 'P') {
        if (gameState.mode === 'enemy_turn' || gameState.mode === 'match_end') {
          return;
        }
        if (screen === 'PLAYING') {
          e.preventDefault();
          setScreen('PAUSED');
        } else if (screen === 'PAUSED') {
          e.preventDefault();
          setScreen('PLAYING');
        }
        return;
      }

      if (
        (e.key === 'e' || e.key === 'E') &&
        screen === 'PLAYING' &&
        gameState.mode !== 'enemy_turn' &&
        gameState.mode !== 'match_end' &&
        !isAnimating
      ) {
        e.preventDefault();
        handleSmartEndTurn();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    gameState.mode,
    handleHardwareBack,
    handleResumeMatch,
    handleSmartEndTurn,
    handleStartNewMatch,
    introModalState.open,
    isAnimating,
    savedMatch,
    screen,
  ]);

  const selectedTile = gameState.selectedHexKey
    ? gameState.tiles[gameState.selectedHexKey] ?? null
    : null;
  const selectedTerrain = selectedTile
    ? pack.terrains[selectedTile.terrainId] ?? null
    : null;
  const selectedFog = gameState.selectedHexKey
    ? gameState.fog[gameState.selectedHexKey] ?? 'unexplored'
    : 'unexplored';
  const selectedIsWarm = gameState.selectedHexKey
    ? Boolean(gameState.warmthMap[gameState.selectedHexKey])
    : false;

  const lumaUnit = gameState.units.find(
    (u) => u.owner === 'player' && u.typeId === pack.heroUnitId
  );
  const availableTalents =
    gameState.mode === 'level_up_modal'
      ? getAvailableLumaTalents(gameState, pack)
      : [];

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0B1326]">
      <CanvasBoard
        gameState={gameState}
        pack={pack}
        reachableMap={reachableMap}
        attackableKeys={attackableKeys}
        spellTargetKeys={spellTargetKeys}
        activeTween={activeTween}
        activeCombatAnim={activeCombatAnim}
        activeSpellEffect={activeSpellEffect}
        cameraPanRequest={cameraPanRequest}
        isTitleBackdrop={screen === 'TITLE_MENU'}
        tweenSpeedMultiplier={gameState.mode === 'enemy_turn' ? aiSpeed : 1}
        onSelectHex={handleSelectHex}
        onTweenComplete={handleTweenComplete}
        onCombatAnimComplete={handleCombatAnimComplete}
        onSpellEffectComplete={(animId) =>
          setActiveSpellEffect((curr) => (curr && curr.id === animId ? null : curr))
        }
      />

      {screen === 'TITLE_MENU' && (
        <TitleScreen
          savedMatch={savedMatch}
          selectedWorldId={selectedWorldId}
          selectedDifficulty={selectedDifficulty}
          onSelectWorld={(id) => {
            playTap();
            setSelectedWorldId(id);
          }}
          onSelectDifficulty={(diff) => {
            playTap();
            setSelectedDifficulty(diff);
          }}
          onResumeMatch={handleResumeMatch}
          onStartNewMatch={handleStartNewMatch}
          onOpenStory={handleOpenStory}
        />
      )}

      {screen === 'PLAYING' && gameState.mode !== 'match_end' && (
        <HUD
          gameState={gameState}
          pack={pack}
          selectedTile={selectedTile}
          selectedTerrain={selectedTerrain}
          selectedFog={selectedFog}
          selectedIsWarm={selectedIsWarm}
          selectedUnit={selectedUnit}
          canClaimGrove={canClaimGrove}
          readyCount={readyUnits.length}
          isAnimating={isAnimating}
          isMuted={isMuted}
          aiSpeed={aiSpeed}
          cinemaMode={cinemaMode}
          onToggleMute={handleToggleMute}
          onToggleAiSpeed={handleToggleAiSpeed}
          onToggleCinemaMode={handleToggleCinemaMode}
          onCenterMap={handleCenterMap}
          onPause={() => {
            playTap();
            setScreen('PAUSED');
          }}
          onConfirmMove={handleConfirmMove}
          onCancelMove={handleCancelMove}
          onConfirmCombat={handleConfirmCombat}
          onCancelCombat={handleCancelCombat}
          onClaimGrove={handleClaimGrove}
          onStartSpellTargeting={handleStartSpellTargeting}
          onCancelSpellTargeting={handleCancelSpellTargeting}
          onOpenSanctuary={handleOpenSanctuary}
          onCloseSanctuary={handleCloseSanctuary}
          onUpgradeSanctuary={handleUpgradeSanctuary}
          onRecruitUnit={handleRecruitUnit}
          onSmartEndTurn={handleSmartEndTurn}
          onForceEndTurn={handleForceEndTurn}
        />
      )}

      {activeCutscene && (
        <CombatCutscene
          script={activeCutscene.script}
          pack={pack}
          isFast={activeCutscene.isFast}
          onComplete={handleCutsceneComplete}
        />
      )}

      {screen === 'PLAYING' &&
        !activeCutscene &&
        gameState.mode === 'level_up_modal' &&
        lumaUnit &&
        availableTalents.length > 0 && (
          <LevelUpModal
            lumaLevel={lumaUnit.level}
            talents={availableTalents}
            pack={pack}
            onSelectTalent={handleSelectTalent}
          />
        )}

      {screen === 'PLAYING' &&
        !activeCutscene &&
        gameState.mode === 'match_end' && (
          <MatchEndModal
            gameState={gameState}
            pack={pack}
            onPlayAgain={handleStartNewMatch}
            onWorldSelect={() => {
              void clearSavedMatch();
              setSavedMatch(null);
              handleExitToTitle();
            }}
          />
        )}

      {screen === 'PAUSED' && (
        <PauseModal
          gameState={gameState}
          pack={pack}
          onResume={() => {
            playTap();
            setScreen('PLAYING');
          }}
          onRestart={handleStartNewMatch}
          onReturnTitle={handleExitToTitle}
        />
      )}

      {confirmExitToTitle && screen === 'PLAYING' && (
        <div
          data-testid="confirm-exit-title-dialog"
          role="dialog"
          aria-modal="true"
          aria-label="Return to Title Screen"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#070C1A]/80 safe-area-hud"
        >
          <div className="w-full max-w-xs rounded-2xl border border-sky-300/35 bg-[#101B36] p-5 shadow-2xl">
            <h2 className="font-display text-lg font-bold text-slate-50 text-center">
              Return to Title Screen?
            </h2>
            <p className="text-xs text-slate-300 text-center mt-2 leading-relaxed">
              Your Turn {gameState.turn} expedition is saved automatically.
            </p>
            <div className="flex gap-2 mt-4">
              <button
                type="button"
                data-testid="exit-title-cancel-btn"
                onClick={() => {
                  playTap();
                  setConfirmExitToTitle(false);
                }}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 font-semibold text-sm hover:border-slate-500"
              >
                Stay
              </button>
              <button
                type="button"
                data-testid="exit-title-confirm-btn"
                onClick={() => {
                  playTap();
                  handleExitToTitle();
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-sm hover:bg-[#FFC759]"
              >
                Title Screen
              </button>
            </div>
          </div>
        </div>
      )}

      {introModalState.open && (
        <IntroModal
          videoUrl={getWorldPackById(selectedWorldId).introVideoUrl}
          hasVideo={introModalState.hasVideo}
          onFinish={() => setIntroModalState({ open: false, hasVideo: false })}
        />
      )}
    </main>
  );
}
