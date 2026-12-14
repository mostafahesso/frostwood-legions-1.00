import { useRef, useState } from 'react';
import { FastForward, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { FrostwoodTitleEmblem } from './GameIcons';

export interface IntroModalProps {
  videoUrl?: string;
  hasVideo: boolean;
  onFinish: () => void;
}

export function IntroModal({ videoUrl, hasVideo, onFinish }: IntroModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [videoFailed, setVideoFailed] = useState(!hasVideo || !videoUrl);

  const handleToggleSound = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      if (!nextMuted && videoRef.current.paused) {
        void videoRef.current.play().catch(() => {});
      }
    }
  };

  return (
    <div
      data-testid="intro-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Frostwood Prologue"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-3 sm:p-5 bg-[#060B18]/96 safe-area-hud"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-sky-300/30 bg-[#0F182E] overflow-hidden shadow-2xl">
        <div className="relative aspect-video bg-[#080F20]">
          {!videoFailed && videoUrl ? (
            <>
              <video
                ref={videoRef}
                src={videoUrl}
                autoPlay
                muted={muted}
                playsInline
                onEnded={onFinish}
                onError={() => setVideoFailed(true)}
                data-testid="intro-video-player"
                className="w-full h-full object-contain"
              />
              <button
                type="button"
                data-testid="intro-sound-btn"
                onClick={handleToggleSound}
                className="absolute bottom-3 left-3 min-h-[40px] px-3 rounded-full border border-sky-300/40 bg-[#0B1326]/90 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 hover:border-sky-300/80 active:scale-95 transition-transform"
              >
                {muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-amber-300" />
                    <span>Tap for Sound</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-sky-300" />
                    <span>Sound On</span>
                  </>
                )}
              </button>
            </>
          ) : (
            <div
              data-testid="intro-story-card"
              className="w-full h-full flex flex-col items-center justify-center p-5 sm:p-8 text-center bg-gradient-to-b from-[#132142] via-[#101C36] to-[#0B1326]"
            >
              <div className="max-w-[260px] mb-2">
                <FrostwoodTitleEmblem />
              </div>
              <p className="text-xs sm:text-sm text-slate-200 max-w-md leading-relaxed">
                Beyond the frozen lakes, the ancient Sun-Fruit Sanctuaries are fading into frost. Guide <strong className="text-amber-300">Luma</strong> and the woodland scouts to rekindle the hearths and drive back the Rival Legions.
              </p>
              <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                <Sparkles className="w-3.5 h-3.5 text-[#FFB830]" />
                <span>Kindle the Sanctuaries · Master Knockbacks · Hold the Frontier</span>
              </div>
            </div>
          )}

          <button
            type="button"
            data-testid="skip-intro-btn"
            onClick={onFinish}
            className="absolute top-3 right-3 min-h-[44px] px-4 rounded-xl bg-[#FFB830] text-[#0B1326] font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 hover:bg-[#FFC759] active:scale-95 transition-transform shadow-lg"
          >
            <span>Skip ▸</span>
            <FastForward className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-[#101C38] border-t border-slate-800">
          <span className="text-xs sm:text-sm text-slate-300 font-medium">
            World 1 · Frostwood Prologue
          </span>
          <button
            type="button"
            onClick={onFinish}
            className="text-xs font-semibold text-amber-300 hover:text-amber-200"
          >
            Continue to Frontier
          </button>
        </div>
      </div>
    </div>
  );
}
