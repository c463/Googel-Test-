import React, { useEffect } from 'react';
import {
  ACHIEVEMENTS_CATALOG,
  getAchievementProgress,
  type PilotCareerStats,
} from '../game/achievements';
import { Trophy, X, Award, CheckCircle, Lock } from 'lucide-react';

interface AchievementsModalProps {
  stats: PilotCareerStats;
  unlockedIds: string[];
  isOpen: boolean;
  onClose: () => void;
}

export const AchievementsModal: React.FC<AchievementsModalProps> = ({
  stats,
  unlockedIds,
  isOpen,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const unlockedSet = new Set(unlockedIds);
  const totalRewardEarned = ACHIEVEMENTS_CATALOG.reduce(
    (sum, ach) => (unlockedSet.has(ach.id) ? sum + ach.rewardEur : sum),
    0
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Piloten-Auszeichnungen"
    >
      <div className="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 bg-slate-800/80 border-b border-slate-700">
          <div className="flex items-center space-x-3">
            <div className="p-1.5 bg-amber-500/20 text-amber-400 rounded-xl">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-wide">Piloten-Auszeichnungen</h2>
              <p className="text-xs text-slate-400">
                Automatisch freigeschaltet – inklusive Direkt-Prämie auf deine Kasse
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Auszeichnungen schließen"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-700/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Career summary strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-5 py-2.5 bg-slate-950/60 border-b border-slate-800 text-xs">
          <div>
            <div className="text-slate-400 text-[11px]">Landungen</div>
            <div className="font-semibold text-white hud-num">
              {stats.totalLandings} ({stats.perfectLandings} Perfekt)
            </div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">Max. Höhe</div>
            <div className="font-semibold text-white hud-num">
              {Math.round(stats.maxAltitudeM).toLocaleString('de-DE')} m MSL
            </div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">Max. Tempo</div>
            <div className="font-semibold text-white hud-num">{Math.round(stats.maxSpeedKt)} kt</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">Flugzeit</div>
            <div className="font-semibold text-white hud-num">
              {Math.floor(stats.totalFlightSeconds / 60)}:{String(Math.floor(stats.totalFlightSeconds % 60)).padStart(2, '0')} min
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="p-4 overflow-y-auto flex-1 flight-scroll">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ACHIEVEMENTS_CATALOG.map((ach) => {
              const unlocked = unlockedSet.has(ach.id);
              const progress = getAchievementProgress(ach, stats);
              const pct = Math.round(progress.ratio * 100);
              return (
                <div
                  key={ach.id}
                  className={`p-3 rounded-xl border flex items-start space-x-3 transition-all ${
                    unlocked
                      ? 'bg-slate-800/90 border-amber-500/50 shadow-lg shadow-amber-500/10'
                      : 'bg-slate-800/40 border-slate-700'
                  }`}
                >
                  <div
                    className={`text-xl p-1.5 rounded-lg border flex items-center justify-center shrink-0 ${
                      unlocked
                        ? 'bg-amber-500/15 border-amber-500/40'
                        : 'bg-slate-900/60 border-slate-700 opacity-75'
                    }`}
                  >
                    {ach.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <h3 className="font-semibold text-white text-sm truncate">{ach.title}</h3>
                      {unlocked ? (
                        <span className="flex items-center text-[11px] text-emerald-400 font-medium shrink-0">
                          <CheckCircle className="w-3.5 h-3.5 mr-1" /> Erreicht
                        </span>
                      ) : (
                        <span className="flex items-center text-[11px] text-slate-400 shrink-0">
                          <Lock className="w-3 h-3 mr-1" /> {pct}%
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300 mb-2 leading-snug">{ach.description}</p>

                    {/* Live progress bar */}
                    <div className="mb-1.5">
                      <div className="h-1.5 w-full rounded-full bg-slate-950 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            unlocked ? 'bg-emerald-400' : 'bg-amber-400/80'
                          }`}
                          style={{ width: `${unlocked ? 100 : pct}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[10px] text-slate-400 hud-num">{progress.label}</div>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-700/50">
                      <span className="text-amber-400 font-semibold flex items-center hud-num">
                        <Award className="w-3.5 h-3.5 mr-1" /> € {ach.rewardEur.toLocaleString('de-DE')}
                      </span>
                      {unlocked && (
                        <span className="text-[10px] font-medium text-emerald-300">Ausgezahlt</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-800/60 border-t border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-300 hud-num">
            Freigeschaltet: <span className="font-bold text-white">{unlockedSet.size}</span> /{' '}
            {ACHIEVEMENTS_CATALOG.length} · Prämien:{' '}
            <span className="font-bold text-amber-300">€ {totalRewardEarned.toLocaleString('de-DE')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-sky-600 hover:bg-sky-500 text-white font-medium text-sm rounded-xl transition-colors shadow-lg shadow-sky-600/20"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};
