import React from 'react';
import { ACHIEVEMENTS_CATALOG, getUnlockedAchievements, type PilotCareerStats } from '../game/achievements';
import { Trophy, X, Award, CheckCircle, Lock } from 'lucide-react';

interface AchievementsModalProps {
  stats: PilotCareerStats;
  isOpen: boolean;
  onClose: () => void;
}

export const AchievementsModal: React.FC<AchievementsModalProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  const unlockedIds = new Set(getUnlockedAchievements());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-800/80 border-b border-slate-700">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-amber-500/20 text-amber-400 rounded-xl">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white tracking-wide">Piloten-Auszeichnungen</h2>
              <p className="text-xs text-slate-400">Sammle Trophäen und verdiene Prämien für deine Flugkarriere</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-700/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ACHIEVEMENTS_CATALOG.map((ach) => {
              const unlocked = unlockedIds.has(ach.id);
              return (
                <div
                  key={ach.id}
                  className={`p-4 rounded-xl border flex items-start space-x-4 transition-all ${
                    unlocked
                      ? 'bg-slate-800/90 border-amber-500/40 shadow-lg shadow-amber-500/5'
                      : 'bg-slate-800/40 border-slate-700 opacity-75'
                  }`}
                >
                  <div className="text-3xl p-2 bg-slate-900/60 rounded-xl border border-slate-700 flex items-center justify-center">
                    {ach.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <h3 className="font-semibold text-white text-sm truncate">{ach.title}</h3>
                      {unlocked ? (
                        <span className="flex items-center text-xs text-emerald-400 font-medium">
                          <CheckCircle className="w-3.5 h-3.5 mr-1" /> Freigeschaltet
                        </span>
                      ) : (
                        <span className="flex items-center text-xs text-slate-400">
                          <Lock className="w-3.5 h-3.5 mr-1" /> Gesperrt
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 mb-2 leading-relaxed">{ach.description}</p>
                    <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-700/50">
                      <span className="text-amber-400 font-semibold flex items-center">
                        <Award className="w-3.5 h-3.5 mr-1" /> € {ach.rewardEur.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-800/60 border-t border-slate-700 flex items-center justify-between">
          <div className="text-xs text-slate-400">
            Freigeschaltet: <span className="font-bold text-white">{unlockedIds.size}</span> von {ACHIEVEMENTS_CATALOG.length}
          </div>
          <button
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
