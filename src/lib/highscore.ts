import type { AircraftId, FlightLogEntry, LeaderboardEntry } from '../game/types';

export const HIGHSCORE_STORAGE_KEY = 'alpenflug_highscore_v1';
export const FLIGHTLOGS_STORAGE_KEY = 'alpenflug_flightlogs_v1';

export interface ScoreComputationInput {
  landingScore: number;
  distanceM: number;
  maxAltitudeM: number;
  durationSec: number;
  crashed: boolean;
  missionRewardEur?: number;
}

/**
 * Compute deterministic 0..100000 run score for landings, rescue missions,
 * water landings, and extended flights.
 */
export function computeFlightRunScore(input: ScoreComputationInput): number {
  const distPts = Math.round(Math.max(0, input.distanceM) * 0.045);
  const altPts = Math.round(Math.max(0, input.maxAltitudeM) * 0.35);
  const timePts = Math.round(Math.max(0, input.durationSec) * 1.5);
  const missionPts = Math.round(Math.max(0, input.missionRewardEur ?? 0) * 0.25);

  if (input.crashed) {
    if (input.durationSec < 3 && input.distanceM < 80) return 0;
    const rawCrash = Math.min(650, Math.round(distPts * 0.6 + altPts * 0.6 + timePts * 0.6));
    return Math.max(10, Math.min(100000, rawCrash));
  }

  const baseLanding = Math.max(0, Math.round(input.landingScore));
  const raw = baseLanding + distPts + altPts + Math.min(600, timePts) + missionPts;
  if (raw <= 0 && (input.durationSec >= 3 || input.distanceM >= 80)) {
    return Math.max(25, Math.min(100000, distPts + altPts + timePts));
  }
  return Math.max(0, Math.min(100000, raw));
}

function getSafeStorage(storage?: Storage | null): Storage | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function loadLocalHighscores(storage?: Storage | null): LeaderboardEntry[] {
  const st = getSafeStorage(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(HIGHSCORE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r.score === 'number' && Number.isFinite(r.score) && r.score >= 0)
      .map((r) => ({
        id: String(r.id || `loc-${Date.now()}`),
        ownerId: String(r.ownerId || 'local'),
        callsign: String(r.callsign || 'PILOT').slice(0, 18),
        aircraft: (r.aircraft || 'cessna172') as AircraftId,
        landingGrade: String(r.landingGrade || 'Sanft'),
        score: Math.max(0, Math.min(100000, Math.round(r.score))),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 25);
  } catch {
    return [];
  }
}

export function loadLocalFlightLogs(storage?: Storage | null): FlightLogEntry[] {
  const st = getSafeStorage(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(FLIGHTLOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 30);
  } catch {
    return [];
  }
}

export function recordLocalFlightEntry(
  params: {
    id?: string;
    ownerId?: string;
    callsign: string;
    aircraft: AircraftId;
    origin: string;
    durationSec: number;
    maxAltitudeM: number;
    maxSpeedKt: number;
    landingGrade: string;
    score: number;
  },
  storage?: Storage | null
): { log: FlightLogEntry; board: LeaderboardEntry[] } {
  const st = getSafeStorage(storage);
  const nowIso = new Date().toISOString();
  const safeScore = Math.max(0, Math.min(100000, Math.round(params.score)));
  const entryId =
    params.id || `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const cleanCallsign = params.callsign.trim().slice(0, 18) || 'PILOT';

  const log: FlightLogEntry = {
    id: entryId,
    ownerId: params.ownerId || 'local',
    aircraft: params.aircraft,
    origin: (params.origin || 'LOWI').trim().toUpperCase().slice(0, 16) || 'LOWI',
    durationSec: Math.max(0, Number(params.durationSec.toFixed(1))),
    maxAltitudeM: Math.max(0, Number(params.maxAltitudeM.toFixed(1))),
    maxSpeedKt: Math.max(0, Number(params.maxSpeedKt.toFixed(1))),
    landingGrade: params.landingGrade || 'Sanft',
    score: safeScore,
    createdAtIso: nowIso,
  };

  const prevLogs = loadLocalFlightLogs(st).filter((l) => l.id !== log.id);
  const nextLogs = [log, ...prevLogs].slice(0, 30);

  const prevBoard = loadLocalHighscores(st);
  let nextBoard = prevBoard;
  if (safeScore > 0) {
    const lbEntry: LeaderboardEntry = {
      id: `lb-${entryId}`,
      ownerId: log.ownerId,
      callsign: cleanCallsign,
      aircraft: log.aircraft,
      landingGrade: log.landingGrade,
      score: safeScore,
    };
    nextBoard = [...prevBoard.filter((b) => b.id !== lbEntry.id), lbEntry]
      .sort((a, b) => b.score - a.score)
      .slice(0, 25);
  }

  if (st) {
    try {
      st.setItem(FLIGHTLOGS_STORAGE_KEY, JSON.stringify(nextLogs));
      st.setItem(HIGHSCORE_STORAGE_KEY, JSON.stringify(nextBoard));
    } catch {
      // ignore storage quota errors
    }
  }

  return { log, board: nextBoard };
}

export function deleteLocalFlightLog(id: string, storage?: Storage | null): FlightLogEntry[] {
  const st = getSafeStorage(storage);
  const nextLogs = loadLocalFlightLogs(st).filter((l) => l.id !== id);
  if (st) {
    try {
      st.setItem(FLIGHTLOGS_STORAGE_KEY, JSON.stringify(nextLogs));
    } catch {
      // ignore storage quota errors
    }
  }
  return nextLogs;
}

/** Merge cloud Firestore leaderboard entries with local highscores without duplicates. */
export function mergeLeaderboardEntries(
  remote: LeaderboardEntry[],
  local: LeaderboardEntry[]
): LeaderboardEntry[] {
  const seenSig = new Set<string>();
  const combined: LeaderboardEntry[] = [];

  for (const row of [...remote, ...local]) {
    const sig = `${row.callsign.toUpperCase()}|${row.aircraft}|${row.landingGrade}|${row.score}`;
    if (seenSig.has(sig)) continue;
    seenSig.add(sig);
    combined.push(row);
  }

  return combined.sort((a, b) => b.score - a.score).slice(0, 25);
}

export function getLocalBestScore(storage?: Storage | null): number {
  const board = loadLocalHighscores(storage);
  return board.length > 0 ? board[0].score : 0;
}
