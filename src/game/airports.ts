import type { AirportDef, AirportId } from './types';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export const AIRPORTS: Record<AirportId, AirportDef> = {
  LOWI: {
    id: 'LOWI',
    icao: 'LOWI',
    name: 'Innsbruck Kranebitten',
    city: 'Innsbruck',
    shortDesc: 'Internationaler Tal-Flughafen · 2.000 m Piste',
    x: 0,
    z: 0,
    elevationY: 0,
    elevationMsl: 581,
    headingDeg: 90,
    runwayPrimary: '08',
    runwaySecondary: '26',
    runwayLabel: '08/26',
    lengthM: 2000,
    widthM: 46,
    towerFreq: '120.100 MHz',
    accentColor: '#f59e0b',
  },
  LOIK: {
    id: 'LOIK',
    icao: 'LOIK',
    name: 'Kufstein-Langkampfen',
    city: 'Kufstein',
    shortDesc: 'Inntal-Regionalplatz Ost · 1.450 m Piste',
    x: 6800,
    z: -2600,
    elevationY: 0,
    elevationMsl: 581,
    headingDeg: 60,
    runwayPrimary: '06',
    runwaySecondary: '24',
    runwayLabel: '06/24',
    lengthM: 1450,
    widthM: 36,
    towerFreq: '122.400 MHz',
    accentColor: '#38bdf8',
  },
  LOIJ: {
    id: 'LOIJ',
    icao: 'LOIJ',
    name: 'St. Johann Hochplateau',
    city: 'St. Johann',
    shortDesc: 'Alpen-Hochplateau (646 m) · 1.350 m Piste',
    x: 5600,
    z: 4800,
    elevationY: 65,
    elevationMsl: 646,
    headingDeg: 130,
    runwayPrimary: '13',
    runwaySecondary: '31',
    runwayLabel: '13/31',
    lengthM: 1350,
    widthM: 34,
    towerFreq: '123.050 MHz',
    accentColor: '#34d399',
  },
  LOIR: {
    id: 'LOIR',
    icao: 'LOIR',
    name: 'Reutte-Höfen',
    city: 'Reutte',
    shortDesc: 'Gebirgsflugplatz West (626 m) · 1.250 m Piste',
    x: -6400,
    z: -3200,
    elevationY: 45,
    elevationMsl: 626,
    headingDeg: 110,
    runwayPrimary: '11',
    runwaySecondary: '29',
    runwayLabel: '11/29',
    lengthM: 1250,
    widthM: 32,
    towerFreq: '122.850 MHz',
    accentColor: '#fb7185',
  },
};

export const AIRPORT_LIST: AirportDef[] = [
  AIRPORTS.LOWI,
  AIRPORTS.LOIK,
  AIRPORTS.LOIJ,
  AIRPORTS.LOIR,
];

/** Project world (x, z) into an airport's local runway frame (+along = primary heading, +cross = right side). */
export function worldToRunwayLocal(
  x: number,
  z: number,
  airport: AirportDef
): { along: number; cross: number } {
  const rad = airport.headingDeg * DEG_TO_RAD;
  const fwdX = Math.sin(rad);
  const fwdZ = -Math.cos(rad);
  const rightX = Math.cos(rad);
  const rightZ = Math.sin(rad);
  const dx = x - airport.x;
  const dz = z - airport.z;
  return {
    along: dx * fwdX + dz * fwdZ,
    cross: dx * rightX + dz * rightZ,
  };
}

/** Convert airport local runway coordinates (along, cross) back to world (x, z). */
export function runwayLocalToWorld(
  along: number,
  cross: number,
  airport: AirportDef
): { x: number; z: number } {
  const rad = airport.headingDeg * DEG_TO_RAD;
  const fwdX = Math.sin(rad);
  const fwdZ = -Math.cos(rad);
  const rightX = Math.cos(rad);
  const rightZ = Math.sin(rad);
  return {
    x: airport.x + along * fwdX + cross * rightX,
    z: airport.z + along * fwdZ + cross * rightZ,
  };
}

/** Check whether world (x, z) lies inside a specific airport's paved runway rectangle. */
export function isPointOnAirportRunway(
  x: number,
  z: number,
  airport: AirportDef
): boolean {
  const { along, cross } = worldToRunwayLocal(x, z, airport);
  return Math.abs(along) <= airport.lengthM / 2 && Math.abs(cross) <= airport.widthM / 2;
}

/** Return the airport whose runway encloses (x, z), or null if off-runway. */
export function findAirportUnderPoint(x: number, z: number): AirportDef | null {
  for (const ap of AIRPORT_LIST) {
    if (isPointOnAirportRunway(x, z, ap)) {
      return ap;
    }
  }
  return null;
}

/** Find the closest airport to world (x, z) with distance in meters and bearing in degrees. */
export function findNearestAirport(
  x: number,
  z: number
): { airport: AirportDef; distanceM: number; bearingDeg: number } {
  let best = AIRPORT_LIST[0];
  let bestDist = Infinity;
  for (const ap of AIRPORT_LIST) {
    const d = Math.hypot(ap.x - x, ap.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = ap;
    }
  }
  let bearingDeg = (Math.atan2(best.x - x, -(best.z - z)) * RAD_TO_DEG);
  if (bearingDeg < 0) bearingDeg += 360;
  return { airport: best, distanceM: bestDist, bearingDeg };
}

/** Bearing (degrees) and horizontal distance (meters) from (x, z) to a given airport center. */
export function bearingDistanceToAirport(
  x: number,
  z: number,
  airport: AirportDef
): { distanceM: number; bearingDeg: number } {
  const dx = airport.x - x;
  const dz = airport.z - z;
  const distanceM = Math.hypot(dx, dz);
  let bearingDeg = Math.atan2(dx, -dz) * RAD_TO_DEG;
  if (bearingDeg < 0) bearingDeg += 360;
  return { distanceM, bearingDeg };
}
