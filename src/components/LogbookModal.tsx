import React, { useEffect, useState } from 'react';
import { X, BookOpen, Trophy, LogIn, LogOut, Trash2, Award } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { FlightLogEntry, LeaderboardEntry } from '../game/types';
import { AIRCRAFT_SPECS } from '../game/aircraft';
import {
  deleteMyFlightLog,
  loadLeaderboard,
  loadMyFlightLogs,
  type PilotProfileData,
} from '../lib/firebase';
import {
  deleteLocalFlightLog,
  getLocalBestScore,
  loadLocalFlightLogs,
  loadLocalHighscores,
  mergeLeaderboardEntries,
} from '../lib/highscore';

interface LogbookModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  profile: PilotProfileData | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  authError: string | null;
  initialTab?: 'logs' | 'leaderboard';
  localCallsign?: string;
  refreshKey?: number;
}

export const LogbookModal: React.FC<LogbookModalProps> = ({
  open,
  onClose,
  user,
  profile,
  onSignIn,
  onSignOut,
  authError,
  initialTab = 'leaderboard',
  localCallsign,
  refreshKey = 0,
}) => {
  const [tab, setTab] = useState<'logs' | 'leaderboard'>(initialTab);
  const [logs, setLogs] = useState<FlightLogEntry[]>([]);
  const [board, setBoard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const localBoard = loadLocalHighscores();
    const localLogs = loadLocalFlightLogs();
    setBoard(localBoard);
    setLogs(localLogs);
    setError(null);

    if (tab === 'leaderboard') {
      if (!user) {
        setLoading(false);
        return;
      }
      setLoading(true);
      loadLeaderboard()
        .then((remote) => {
          if (!active) return;
          setBoard(mergeLeaderboardEntries(remote, localBoard));
        })
        .catch(() => {
          if (!active) return;
          // Show local highscores seamlessly even if cloud sync is offline
          setBoard(localBoard);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setLogs(localLogs);
      if (!user) {
        setLoading(false);
        return;
      }
      setLoading(true);
      loadMyFlightLogs(user.uid)
        .then((remote) => {
          if (!active) return;
          const seen = new Set<string>();
          const merged: FlightLogEntry[] = [];
          for (const item of [...remote, ...localLogs]) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
            merged.push(item);
          }
          merged.sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
          setLogs(merged.slice(0, 30));
        })
        .catch(() => {
          if (!active) return;
          setLogs(localLogs);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [open, user, tab, refreshKey]);

  if (!open) return null;

  const bestScore = Math.max(profile?.bestScore || 0, getLocalBestScore());

  const handleDelete = async (logId: string) => {
    try {
      if (logId.startsWith('local-') || !user) {
        setLogs(deleteLocalFlightLog(logId));
      } else {
        await deleteMyFlightLog(logId);
        setLogs((prev) => prev.filter((l) => l.id !== logId));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Bestenliste und Flugbuch"
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75"
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-lg border border-slate-700 bg-slate-950 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-900">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-4 h-4 text-amber-400" />
            <h2 className="text-base font-semibold text-slate-100">Bestenliste & Piloten-Flugbuch</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Bestenliste schließen"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Auth & Personal Highscore Bar */}
        <div className="px-5 py-3 border-b border-slate-800 bg-slate-900/50 flex flex-wrap items-center justify-between gap-3">
          {user ? (
            <>
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-100 hud-num">
                  {profile?.callsign || user.displayName || localCallsign || 'Pilot'}
                </div>
                <div className="text-[11px] text-slate-400 hud-num">
                  Flugzeit {Math.round((profile?.totalFlightSeconds || 0) / 60)} min · Landungen{' '}
                  {profile?.totalLandings || 0} · Bestwert{' '}
                  <span className="text-amber-300 font-semibold">{bestScore} Pkt</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Abmelden</span>
              </button>
            </>
          ) : (
            <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-100 hud-num">
                  Lokal-Pilot: {localCallsign || 'PILOT'} · Bestwert{' '}
                  <span className="text-amber-300 font-semibold">{bestScore} Pkt</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Flüge werden lokal im Hiscore gespeichert. Mit Google anmelden für Cloud-Sync.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="flex items-center justify-center gap-2 px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Google-Sync</span>
              </button>
            </div>
          )}
        </div>

        {(authError || error) && (
          <div className="mx-5 mt-3 px-3 py-2 rounded bg-red-950/70 border border-red-700/60 text-red-200 text-xs">
            {authError || error}
          </div>
        )}

        {/* Always-available Tabs (Works offline/local & cloud) */}
        <div className="flex items-center gap-1 px-5 pt-3 border-b border-slate-800">
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === 'leaderboard'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Bestenliste ({board.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('logs')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === 'logs'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Mein Flugbuch ({logs.length})</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 flight-scroll">
          {loading ? (
            <p className="text-xs text-slate-400 text-center py-8">Lade Einträge…</p>
          ) : tab === 'logs' ? (
            logs.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">
                Noch keine gespeicherten Flüge. Nach einer Landung, Notwasserung oder einem Flug erscheint dein Eintrag hier automatisch.
              </p>
            ) : (
              <div className="divide-y divide-slate-800">
                {logs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100">
                        {AIRCRAFT_SPECS[log.aircraft]?.shortName || log.aircraft} · {log.origin} ·{' '}
                        <span className={log.landingGrade === 'Bruchlandung' ? 'text-rose-400' : 'text-amber-300'}>
                          {log.landingGrade}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 hud-num">
                        {Math.round(log.durationSec)} s · Max {Math.round(log.maxAltitudeM)} m · Max{' '}
                        {Math.round(log.maxSpeedKt)} kt
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="hud-num font-semibold text-sky-300">{log.score} Pkt</span>
                      <button
                        type="button"
                        onClick={() => void handleDelete(log.id)}
                        aria-label={`Eintrag ${log.id} löschen`}
                        className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-slate-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : board.length === 0 ? (
            <div className="text-center py-10 space-y-2">
              <Award className="w-8 h-8 text-amber-400/60 mx-auto" />
              <p className="text-xs text-slate-300">
                Noch keine Einträge in der Bestenliste.
              </p>
              <p className="text-[11px] text-slate-500">
                Lande sicher auf einer Piste, schließe einen Auftrag ab oder lösche ein Feuer am See für deinen ersten Hiscore.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {board.map((row, idx) => (
                <div key={row.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 text-right hud-num font-bold ${
                        idx === 0
                          ? 'text-amber-300'
                          : idx === 1
                            ? 'text-slate-200'
                            : idx === 2
                              ? 'text-orange-300'
                              : 'text-slate-400'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 hud-num truncate">{row.callsign}</div>
                      <div className="text-[11px] text-slate-400">
                        {AIRCRAFT_SPECS[row.aircraft]?.shortName || row.aircraft} · {row.landingGrade}
                      </div>
                    </div>
                  </div>
                  <span className="hud-num font-semibold text-amber-300 shrink-0">{row.score} Pkt</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
