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
  maxAltitudeM: number;
  maxSpeedKt: number;
  totalFlightSeconds: number;
  bestScore: number;
  heliUnlocked: boolean;
}

export const ACHIEVEMENTS_CATALOG: Achievement[] = [
  {
    id: 'first_touchdown',
    title: 'Erste Landung',
    description: 'Bringe ein Flugzeug sicher auf einer alpenländischen Piste zu Boden.',
    icon: '🛬',
    rewardEur: 1500,
    condition: (s) => s.totalLandings >= 1,
  },
  {
    id: 'butter_landing',
    title: 'Butterweicher Profi',
    description: 'Landeleistung mit der Bewertung "Perfekt" (Sinken < 100 fpm).',
    icon: '🧈',
    rewardEur: 3500,
    condition: (s) => s.perfectLandings >= 1,
  },
  {
    id: 'rescue_hero',
    title: 'Bergretter',
    description: 'Führe eine erfolgreiche Hubschrauber-Rettungsmission im Hochgebirge aus.',
    icon: '🚁',
    rewardEur: 5000,
    condition: (s) => s.rescueCount >= 1,
  },
  {
    id: 'high_flyer',
    title: 'Alpenkönig',
    description: 'Erreiche eine Flughöhe von über 3.500 Metern MSL.',
    icon: '⛰️',
    rewardEur: 4000,
    condition: (s) => s.maxAltitudeM >= 3500,
  },
  {
    id: 'speed_demon',
    title: 'Schallmauer',
    description: 'Erreiche mit dem Alpenjet eine Geschwindigkeit von über 350 Knoten.',
    icon: '⚡',
    rewardEur: 6000,
    condition: (s) => s.maxSpeedKt >= 350,
  },
  {
    id: 'veteran_pilot',
    title: 'Erfahrener Flugkapitän',
    description: 'Sammle insgesamt über 30 Minuten reine Flugzeit im Simulator.',
    icon: '🎖️',
    rewardEur: 10000,
    condition: (s) => s.totalFlightSeconds >= 1800,
  },
];

export const UNLOCKED_ACHIEVEMENTS_KEY = 'alpenflug_unlocked_achievements_v1';

export function getUnlockedAchievements(storage?: Storage | null): string[] {
  const st = storage || (typeof window !== 'undefined' ? window.localStorage : null);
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
  const st = storage || (typeof window !== 'undefined' ? window.localStorage : null);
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
