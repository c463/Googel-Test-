import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFlightRunScore,
  deleteLocalFlightLog,
  getLocalBestScore,
  loadLocalFlightLogs,
  loadLocalHighscores,
  mergeLeaderboardEntries,
  recordLocalFlightEntry,
} from './highscore';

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
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('computeFlightRunScore awards points for landings, missions, and long flights', () => {
  const perfect = computeFlightRunScore({
    landingScore: 1000,
    distanceM: 5000,
    maxAltitudeM: 400,
    durationSec: 120,
    crashed: false,
  });
  assert.ok(perfect > 1300);

  const crashInstant = computeFlightRunScore({
    landingScore: 0,
    distanceM: 20,
    maxAltitudeM: 5,
    durationSec: 1,
    crashed: true,
  });
  assert.equal(crashInstant, 0);

  const crashAfterFlight = computeFlightRunScore({
    landingScore: 0,
    distanceM: 4200,
    maxAltitudeM: 350,
    durationSec: 95,
    crashed: true,
  });
  assert.ok(crashAfterFlight > 100 && crashAfterFlight <= 650);
});

test('local highscore records, sorts descending, caps at Top 25, and merges without duplicates', () => {
  const storage = createMemoryStorage();
  for (let i = 1; i <= 30; i++) {
    recordLocalFlightEntry(
      {
        callsign: `PILOT-${i}`,
        aircraft: i % 2 === 0 ? 'helicopter' : 'cessna172',
        origin: 'LOWI',
        durationSec: 60 + i,
        maxAltitudeM: 300,
        maxSpeedKt: 90,
        landingGrade: 'Perfekt',
        score: i * 100,
      },
      storage
    );
  }

  const board = loadLocalHighscores(storage);
  assert.equal(board.length, 25);
  assert.equal(board[0].score, 3000);
  assert.equal(board[24].score, 600);
  assert.equal(getLocalBestScore(storage), 3000);

  const logs = loadLocalFlightLogs(storage);
  assert.equal(logs.length, 30);
  const firstId = logs[0].id;
  const remaining = deleteLocalFlightLog(firstId, storage);
  assert.equal(remaining.length, 29);

  const merged = mergeLeaderboardEntries(
    [
      {
        id: 'cloud-1',
        ownerId: 'uid-1',
        callsign: 'PILOT-30',
        aircraft: 'helicopter',
        landingGrade: 'Perfekt',
        score: 3000,
      },
      {
        id: 'cloud-2',
        ownerId: 'uid-2',
        callsign: 'ACE-99',
        aircraft: 'alpenjet',
        landingGrade: 'Perfekt',
        score: 4200,
      },
    ],
    board
  );
  assert.equal(merged[0].callsign, 'ACE-99');
  assert.equal(merged.filter((r) => r.callsign === 'PILOT-30' && r.score === 3000).length, 1);
});
