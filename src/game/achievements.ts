import type { FlightLogEntry } from './types';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  rewardEur: number;
  condition: (stats: PilotCareerStats) => boolean;
}

export interface PilotCareerStats {
  totalLandings: number;
  perfectLandings: number;
  rescueCount: number;
  maxAltitudeM: number; // MSL meters
  maxSpeedKt: number;
  totalFlightSeconds: number;
  bestScore: number;
  heliUnlocked: boolean;
}

export interface AchievementProgress {
  current: number;
  target: number;
  ratio: number; // 0..1
  label: string;
}

export const EMPTY_CAREER_STATS: PilotCareerStats = {
  totalLandings: 0,
  perfectLandings: 0,
  rescueCount: 0,
  maxAltitudeM: 0,
  maxSpeedKt: 0,
  totalFlightSeconds: 0,
  bestScore: 0,
  heliUnlocked: true,
};

export const ACHIEVEMENTS_CATALOG: Achievement[] = [
  {
    id: 'first_touchdown',
    title: 'Erste Landung',
    description: 'Bringe ein Luftfahrzeug sicher auf einer Piste oder dem Wasser zu Boden.',
    icon: '🛬',
    rewardEur: 1500,
    condition: (s) => s.totalLandings >= 1,
  },
  {
    id: 'butter_landing',
    title: 'Butterweicher Profi',
    description: 'Schaffe eine Landung mit der Bewertung „Perfekt“.',
    icon: '🧈',
    rewardEur: 3500,
    condition: (s) => s.perfectLandings >= 1,
  },
  {
    id: 'rescue_hero',
    title: 'Bergretter',
    description: 'Schließe eine Rettungs- oder Löschmission (oder einen Auftrag im H145) ab.',
    icon: '🚁',
    rewardEur: 5000,
    condition: (s) => s.rescueCount >= 1,
  },
  {
    id: 'high_flyer',
    title: 'Alpenkönig',
    description: 'Erreiche eine Flughöhe von mindestens 3.500 Metern MSL.',
    icon: '⛰️',
    rewardEur: 4000,
    condition: (s) => s.maxAltitudeM >= 3500,
  },
  {
    id: 'speed_demon',
    title: 'Schallmauer',
    description: 'Erreiche eine Geschwindigkeit von mindestens 350 Knoten IAS.',
    icon: '⚡',
    rewardEur: 6000,
    condition: (s) => s.maxSpeedKt >= 350,
  },
  {
    id: 'veteran_pilot',
    title: 'Erfahrener Flugkapitän',
    description: 'Sammle insgesamt 30 Minuten reine Flugzeit im Simulator.',
    icon: '🎖️',
    rewardEur: 10000,
    condition: (s) => s.totalFlightSeconds >= 1800,
  },
];

export const UNLOCKED_ACHIEVEMENTS_KEY = 'alpenflug_unlocked_achievements_v1';
export const CAREER_STATS_KEY = 'alpenflug_career_stats_v1';
export const BASE_MSL_OFFSET_M = 581;

function getSafeStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
}

function clampNonNeg(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function loadCareerStats(
  storage?: Storage | null,
  seedLogs?: FlightLogEntry[]
): PilotCareerStats {
  const st = getSafeStorage(storage);
  let stats: PilotCareerStats = { ...EMPTY_CAREER_STATS };

  if (st) {
    try {
      const raw = st.getItem(CAREER_STATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PilotCareerStats>;
        if (parsed && typeof parsed === 'object') {
          stats = {
            totalLandings: Math.floor(clampNonNeg(parsed.totalLandings)),
            perfectLandings: Math.floor(clampNonNeg(parsed.perfectLandings)),
            rescueCount: Math.floor(clampNonNeg(parsed.rescueCount)),
            maxAltitudeM: Math.round(clampNonNeg(parsed.maxAltitudeM)),
            maxSpeedKt: Math.round(clampNonNeg(parsed.maxSpeedKt)),
            totalFlightSeconds: Number(clampNonNeg(parsed.totalFlightSeconds).toFixed(1)),
            bestScore: Math.round(clampNonNeg(parsed.bestScore)),
            heliUnlocked: parsed.heliUnlocked !== false,
          };
        }
      }
    } catch {
      // ignore corrupted storage
    }
  }

  if (seedLogs && seedLogs.length > 0) {
    stats = mergeStatsFromLogs(stats, seedLogs);
  }

  return stats;
}

/** Backfill career stats conservatively from existing flight logs without double-counting. */
export function mergeStatsFromLogs(
  current: PilotCareerStats,
  logs: FlightLogEntry[]
): PilotCareerStats {
  if (logs.length === 0) return current;
  let logLandings = 0;
  let logPerfect = 0;
  let logFlightSec = 0;
  let logMaxAltMsl = 0;
  let logMaxSpeedKt = 0;
  let logBestScore = 0;

  for (const log of logs) {
    if (log.landingGrade !== 'Bruchlandung') {
      logLandings += 1;
      if (log.landingGrade === 'Perfekt') {
        logPerfect += 1;
      }
    }
    logFlightSec += clampNonNeg(log.durationSec);
    // Flight logs store altitude relative to LOWI (581 m MSL)
    const msl = clampNonNeg(log.maxAltitudeM) > 0 ? clampNonNeg(log.maxAltitudeM) + BASE_MSL_OFFSET_M : 0;
    if (msl > logMaxAltMsl) logMaxAltMsl = msl;
    if (clampNonNeg(log.maxSpeedKt) > logMaxSpeedKt) logMaxSpeedKt = clampNonNeg(log.maxSpeedKt);
    if (clampNonNeg(log.score) > logBestScore) logBestScore = clampNonNeg(log.score);
  }

  return {
    totalLandings: Math.max(current.totalLandings, logLandings),
    perfectLandings: Math.max(current.perfectLandings, logPerfect),
    rescueCount: current.rescueCount,
    maxAltitudeM: Math.max(current.maxAltitudeM, Math.round(logMaxAltMsl)),
    maxSpeedKt: Math.max(current.maxSpeedKt, Math.round(logMaxSpeedKt)),
    totalFlightSeconds: Math.max(current.totalFlightSeconds, Number(logFlightSec.toFixed(1))),
    bestScore: Math.max(current.bestScore, Math.round(logBestScore)),
    heliUnlocked: true,
  };
}

export function saveCareerStats(stats: PilotCareerStats, storage?: Storage | null): void {
  const st = getSafeStorage(storage);
  if (!st) return;
  try {
    st.setItem(CAREER_STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeProfileIntoStats(
  current: PilotCareerStats,
  profile: { totalLandings: number; totalFlightSeconds: number; bestScore: number } | null | undefined
): PilotCareerStats {
  if (!profile) return current;
  return {
    ...current,
    totalLandings: Math.max(current.totalLandings, Math.floor(clampNonNeg(profile.totalLandings))),
    totalFlightSeconds: Math.max(current.totalFlightSeconds, Number(clampNonNeg(profile.totalFlightSeconds).toFixed(1))),
    bestScore: Math.max(current.bestScore, Math.round(clampNonNeg(profile.bestScore))),
  };
}

export function getAchievementProgress(
  ach: Achievement,
  stats: PilotCareerStats
): AchievementProgress {
  switch (ach.id) {
    case 'first_touchdown': {
      const current = Math.min(1, Math.floor(stats.totalLandings));
      return { current, target: 1, ratio: current / 1, label: `${current} / 1 Landung` };
    }
    case 'butter_landing': {
      const current = Math.min(1, Math.floor(stats.perfectLandings));
      return { current, target: 1, ratio: current / 1, label: `${current} / 1 Perfekt` };
    }
    case 'rescue_hero': {
      const current = Math.min(1, Math.floor(stats.rescueCount));
      return { current, target: 1, ratio: current / 1, label: `${current} / 1 Mission` };
    }
    case 'high_flyer': {
      const current = Math.round(Math.max(0, stats.maxAltitudeM));
      return {
        current,
        target: 3500,
        ratio: Math.min(1, current / 3500),
        label: `${current.toLocaleString('de-DE')} / 3.500 m`,
      };
    }
    case 'speed_demon': {
      const current = Math.round(Math.max(0, stats.maxSpeedKt));
      return {
        current,
        target: 350,
        ratio: Math.min(1, current / 350),
        label: `${current} / 350 kt`,
      };
    }
    case 'veteran_pilot': {
      const currentSec = Math.max(0, stats.totalFlightSeconds);
      const mins = Math.floor(currentSec / 60);
      const secs = Math.floor(currentSec % 60);
      return {
        current: Math.round(currentSec),
        target: 1800,
        ratio: Math.min(1, currentSec / 1800),
        label: `${mins}:${String(secs).padStart(2, '0')} / 30:00 min`,
      };
    }
    default: {
      const ok = ach.condition(stats) ? 1 : 0;
      return { current: ok, target: 1, ratio: ok, label: `${ok} / 1` };
    }
  }
}

export function getUnlockedAchievements(storage?: Storage | null): string[] {
  const st = getSafeStorage(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(UNLOCKED_ACHIEVEMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function checkAndUnlockAchievements(
  stats: PilotCareerStats,
  storage?: Storage | null
): Achievement[] {
  const st = getSafeStorage(storage);
  const unlocked = getUnlockedAchievements(st);
  const newlyUnlocked: Achievement[] = [];
  const nextUnlocked = new Set(unlocked);

  for (const ach of ACHIEVEMENTS_CATALOG) {
    if (!nextUnlocked.has(ach.id) && ach.condition(stats)) {
      nextUnlocked.add(ach.id);
      newlyUnlocked.push(ach);
    }
  }

  if (newlyUnlocked.length > 0 && st) {
    try {
      st.setItem(UNLOCKED_ACHIEVEMENTS_KEY, JSON.stringify(Array.from(nextUnlocked)));
    } catch {
      // ignore
    }
  }

  return newlyUnlocked;
}
