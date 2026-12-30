import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENTS_CATALOG,
  BASE_MSL_OFFSET_M,
  EMPTY_CAREER_STATS,
  checkAndUnlockAchievements,
  getAchievementProgress,
  getUnlockedAchievements,
  loadCareerStats,
  mergeProfileIntoStats,
  mergeStatsFromLogs,
  saveCareerStats,
} from './achievements.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

test('loadCareerStats defaults to zeroed stats without fake values and round-trips storage', () => {
  const st = createMemoryStorage();
  const initial = loadCareerStats(st);
  assert.equal(initial.totalLandings, 0);
  assert.equal(initial.perfectLandings, 0);
  assert.equal(initial.rescueCount, 0);
  assert.equal(initial.maxAltitudeM, 0);
  assert.equal(initial.maxSpeedKt, 0);
  assert.equal(initial.totalFlightSeconds, 0);

  const updated = {
    ...initial,
    totalLandings: 3,
    perfectLandings: 1,
    rescueCount: 2,
    maxAltitudeM: 3650,
    maxSpeedKt: 380,
    totalFlightSeconds: 1825.4,
    bestScore: 2400,
  };
  saveCareerStats(updated, st);
  const reloaded = loadCareerStats(st);
  assert.deepEqual(reloaded, updated);
});

test('mergeStatsFromLogs backfills real landings, perfect landings, MSL altitude, speed, and flight time', () => {
  const merged = mergeStatsFromLogs(EMPTY_CAREER_STATS, [
    {
      id: 'l1',
      ownerId: 'local',
      aircraft: 'cessna172',
      origin: 'LOWI',
      durationSec: 120,
      maxAltitudeM: 1000,
      maxSpeedKt: 130,
      landingGrade: 'Perfekt',
      score: 950,
    },
    {
      id: 'l2',
      ownerId: 'local',
      aircraft: 'alpenjet',
      origin: 'LOIK',
      durationSec: 90,
      maxAltitudeM: 3100,
      maxSpeedKt: 360,
      landingGrade: 'Bruchlandung',
      score: 300,
    },
  ]);

  assert.equal(merged.totalLandings, 1);
  assert.equal(merged.perfectLandings, 1);
  assert.equal(merged.maxAltitudeM, 3100 + BASE_MSL_OFFSET_M);
  assert.equal(merged.maxSpeedKt, 360);
  assert.equal(merged.totalFlightSeconds, 210);
  assert.equal(merged.bestScore, 950);
});

test('checkAndUnlockAchievements unlocks all 6 achievements once and never duplicates', () => {
  const st = createMemoryStorage();
  assert.equal(checkAndUnlockAchievements(EMPTY_CAREER_STATS, st).length, 0);

  const first = checkAndUnlockAchievements({ ...EMPTY_CAREER_STATS, totalLandings: 1 }, st);
  assert.deepEqual(first.map((a) => a.id), ['first_touchdown']);
  assert.equal(checkAndUnlockAchievements({ ...EMPTY_CAREER_STATS, totalLandings: 1 }, st).length, 0);

  const rest = checkAndUnlockAchievements(
    {
      ...EMPTY_CAREER_STATS,
      totalLandings: 2,
      perfectLandings: 1,
      rescueCount: 1,
      maxAltitudeM: 3500,
      maxSpeedKt: 350,
      totalFlightSeconds: 1800,
      bestScore: 5000,
    },
    st
  );
  assert.deepEqual(
    rest.map((a) => a.id).sort(),
    ['butter_landing', 'high_flyer', 'rescue_hero', 'speed_demon', 'veteran_pilot']
  );
  assert.equal(getUnlockedAchievements(st).length, ACHIEVEMENTS_CATALOG.length);
  assert.equal(
    checkAndUnlockAchievements(
      {
        ...EMPTY_CAREER_STATS,
        totalLandings: 10,
        perfectLandings: 5,
        rescueCount: 3,
        maxAltitudeM: 5000,
        maxSpeedKt: 420,
        totalFlightSeconds: 3600,
        bestScore: 9999,
      },
      st
    ).length,
    0
  );
});

test('getAchievementProgress computes accurate ratios and German labels', () => {
  const stats = {
    ...EMPTY_CAREER_STATS,
    maxAltitudeM: 1750,
    maxSpeedKt: 175,
    totalFlightSeconds: 900,
  };

  const altAch = ACHIEVEMENTS_CATALOG.find((a) => a.id === 'high_flyer')!;
  const spdAch = ACHIEVEMENTS_CATALOG.find((a) => a.id === 'speed_demon')!;
  const vetAch = ACHIEVEMENTS_CATALOG.find((a) => a.id === 'veteran_pilot')!;

  assert.equal(getAchievementProgress(altAch, stats).ratio, 0.5);
  assert.equal(getAchievementProgress(spdAch, stats).ratio, 0.5);
  assert.equal(getAchievementProgress(vetAch, stats).ratio, 0.5);
  assert.match(getAchievementProgress(vetAch, stats).label, /15:00 \/ 30:00 min/);
});

test('mergeProfileIntoStats preserves higher local stats', () => {
  const merged = mergeProfileIntoStats(
    { ...EMPTY_CAREER_STATS, totalLandings: 5, totalFlightSeconds: 1000, bestScore: 2000 },
    { totalLandings: 3, totalFlightSeconds: 1500, bestScore: 1800 }
  );
  assert.equal(merged.totalLandings, 5);
  assert.equal(merged.totalFlightSeconds, 1500);
  assert.equal(merged.bestScore, 2000);
});
