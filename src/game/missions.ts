import type { AirportId, FlightMission, WildfireSite } from './types';
import { AIRPORTS } from './airports';
import { WATER_LEVEL_Y } from './terrain';

export const DEFAULT_WILDFIRE_SITE: WildfireSite = {
  name: 'Waldbrand Nordkette',
  x: 1650,
  z: -1350,
  radiusM: 195,
};

/**
 * Generates contextual passenger, cargo, medical, express and wildfire rescue missions
 * departing from the given Alpine airport.
 */
export function generateMissionsForAirport(fromAirport: AirportId): FlightMission[] {
  const routes: Record<AirportId, Array<{ to: AirportId; type: FlightMission['type']; title: string; reward: number; bonusSec: number; desc: string }>> = {
    LOWI: [
      {
        to: 'LOIK',
        type: 'passenger',
        title: 'Inntal-Pendelflug → Kufstein',
        reward: 2600,
        bonusSec: 220,
        desc: 'Bringe Alpen-Passagiere sicher nach Kufstein-Langkampfen (LOIK).',
      },
      {
        to: 'LOIJ',
        type: 'medical',
        title: 'Bergrettung Express → St. Johann',
        reward: 3800,
        bonusSec: 200,
        desc: 'Schnelltransport medizinischer Ausrüstung aufs Hochplateau LOIJ.',
      },
      {
        to: 'LOIR',
        type: 'cargo',
        title: 'Versorgungskiste → Reutte Außerfern',
        reward: 3300,
        bonusSec: 250,
        desc: 'Lande auf der kurzen Bergpiste Reutte-Höfen (LOIR) mit voller Kontrolle.',
      },
    ],
    LOIK: [
      {
        to: 'LOWI',
        type: 'passenger',
        title: 'City-Shuttle → Innsbruck',
        reward: 2500,
        bonusSec: 210,
        desc: 'Fliege das Inntal westwärts nach Innsbruck Kranebitten (LOWI).',
      },
      {
        to: 'LOIJ',
        type: 'express',
        title: 'Eilkurier → St. Johann',
        reward: 2900,
        bonusSec: 170,
        desc: 'Direktflug durch die Kitzbüheler Alpen zur Piste 13/31.',
      },
      {
        to: 'LOIR',
        type: 'cargo',
        title: 'Alpen-Fracht → Reutte',
        reward: 4200,
        bonusSec: 320,
        desc: 'Langstrecke quer über das Tiroler Inntal nach LOIR.',
      },
    ],
    LOIJ: [
      {
        to: 'LOWI',
        type: 'medical',
        title: 'Klinik-Transfer → Innsbruck',
        reward: 3700,
        bonusSec: 220,
        desc: 'Zügiger Anflug auf LOWI Piste 08/26 ohne harte Landung.',
      },
      {
        to: 'LOIK',
        type: 'passenger',
        title: 'Kaiser-Rundflug → Kufstein',
        reward: 2400,
        bonusSec: 180,
        desc: 'Passagier-Hopser talwärts nach Kufstein (LOIK).',
      },
      {
        to: 'LOIR',
        type: 'express',
        title: 'Trans-Tirol Express → Reutte',
        reward: 4500,
        bonusSec: 340,
        desc: 'Anspruchsvoller Alpen-Cross-Country Flug nach LOIR.',
      },
    ],
    LOIR: [
      {
        to: 'LOWI',
        type: 'passenger',
        title: 'Passagierflug → Innsbruck',
        reward: 3200,
        bonusSec: 240,
        desc: 'Aus dem Außerfern über den Pass hinab ins Inntal nach LOWI.',
      },
      {
        to: 'LOIK',
        type: 'cargo',
        title: 'Ersatzteile → Kufstein',
        reward: 4100,
        bonusSec: 310,
        desc: 'Lieferung für die Flugzeugwerft in Kufstein-Langkampfen.',
      },
      {
        to: 'LOIJ',
        type: 'medical',
        title: 'Notfall-Flug → St. Johann',
        reward: 4400,
        bonusSec: 300,
        desc: 'Präzisionslandung auf dem Hochplateau LOIJ.',
      },
    ],
  };

  const list: FlightMission[] = (routes[fromAirport] ?? routes.LOWI).map((r, idx) => ({
    id: `m-${fromAirport.toLowerCase()}-${r.to.toLowerCase()}-${idx}`,
    type: r.type,
    title: r.title,
    description: r.desc,
    fromAirport,
    toAirport: r.to,
    rewardEur: r.reward,
    bonusTimeSec: r.bonusSec,
  }));

  list.push({
    id: `m-fire-${fromAirport.toLowerCase()}`,
    type: 'firefighting',
    title: 'Löschflug: Waldbrand Nordkette',
    description:
      'Wasser am Inn-See (tief < 18 m AGL über Wasser) aufnehmen und direkt über dem Waldbrand abwerfen [O/Button].',
    fromAirport,
    toAirport: fromAirport,
    rewardEur: 4800,
    bonusTimeSec: 300,
    wildfire: { ...DEFAULT_WILDFIRE_SITE },
  });

  return list;
}

/** True when flying low and controlled directly above a lake so the scoop fills the water tank. */
export function isInWaterScoopEnvelope(
  groundY: number,
  aglM: number,
  speedKt: number
): boolean {
  return groundY <= WATER_LEVEL_Y + 0.5 && aglM <= 18 && speedKt >= 18 && speedKt <= 115;
}

/** True when aircraft is within horizontal drop radius & altitude envelope over an active wildfire. */
export function isOverWildfireZone(
  x: number,
  z: number,
  aglM: number,
  wildfire: WildfireSite
): boolean {
  return Math.hypot(x - wildfire.x, z - wildfire.z) <= wildfire.radiusM && aglM <= 160;
}

/** Compute mission completion payout (base + speed bonus + clean landing bonus). */
export function computeMissionReward(
  mission: FlightMission,
  elapsedSec: number,
  landingGrade: 'Perfekt' | 'Sanft' | 'Hart' | 'Bruchlandung' | null
): { base: number; speedBonus: number; gradeBonus: number; total: number } {
  const base = mission.rewardEur;
  const speedBonus = elapsedSec <= mission.bonusTimeSec ? Math.round(mission.rewardEur * 0.25) : 0;
  const gradeBonus =
    landingGrade === 'Perfekt' ? 600 : landingGrade === 'Sanft' ? 300 : 0;
  return {
    base,
    speedBonus,
    gradeBonus,
    total: base + speedBonus + gradeBonus,
  };
}

export function getMissionTargetAirportLabel(mission: FlightMission): string {
  if (mission.type === 'firefighting' && mission.wildfire) {
    return mission.wildfire.name;
  }
  const ap = AIRPORTS[mission.toAirport];
  return `${ap.id} · ${ap.city}`;
}
