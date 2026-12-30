export interface Waypoint {
  id: string;
  name: string;
  x: number; // meters from LOWI origin
  z: number; // meters from LOWI origin
  altitudeFt: number;
}

export const DEFAULT_WAYPOINTS: Waypoint[] = [
  { id: 'wp-lowi', name: 'LOWI Innsbruck (Start)', x: 0, z: 0, altitudeFt: 2000 },
  { id: 'wp-loij', name: 'LOIJ St. Johann (Tal)', x: 6200, z: -1400, altitudeFt: 2200 },
  { id: 'wp-lowz', name: 'LOWZ Zell am See (See)', x: 14500, z: -4800, altitudeFt: 3000 },
  { id: 'wp-loik', name: 'LOIK Kitzbühel (Alpen)', x: 9200, z: -6800, altitudeFt: 4500 },
];

export const FLIGHT_PLAN_STORAGE_KEY = 'alpenflug_flight_plan_v1';

export function loadFlightPlan(storage?: Storage | null): Waypoint[] {
  const st = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!st) return [...DEFAULT_WAYPOINTS];
  try {
    const raw = st.getItem(FLIGHT_PLAN_STORAGE_KEY);
    if (!raw) return [...DEFAULT_WAYPOINTS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [...DEFAULT_WAYPOINTS];
    return parsed.map((w, idx) => ({
      id: String(w.id || `wp-${idx}`),
      name: String(w.name || `Wegpunkt ${idx + 1}`),
      x: Number(w.x || 0),
      z: Number(w.z || 0),
      altitudeFt: Number(w.altitudeFt || 2500),
    }));
  } catch {
    return [...DEFAULT_WAYPOINTS];
  }
}

export function saveFlightPlan(waypoints: Waypoint[], storage?: Storage | null): void {
  const st = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!st) return;
  try {
    st.setItem(FLIGHT_PLAN_STORAGE_KEY, JSON.stringify(waypoints));
  } catch {
    // ignore
  }
}

export function computeBearingAndDistance(
  currX: number,
  currZ: number,
  targetX: number,
  targetZ: number
): { distanceNm: number; bearingDeg: number } {
  const dx = targetX - currX;
  const dz = targetZ - currZ;
  const distM = Math.sqrt(dx * dx + dz * dz);
  const distanceNm = distM / 1852;
  const rad = Math.atan2(dx, -dz);
  let bearingDeg = (rad * 180) / Math.PI;
  if (bearingDeg < 0) bearingDeg += 360;
  return { distanceNm, bearingDeg };
}
