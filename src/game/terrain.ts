/**
 * Deterministic Alpine valley terrain height function (pure math, shared by
 * physics engine, 3D mesh generator, and unit tests).
 *
 * Runway 08/26 runs along the X-axis at z = 0, centered at x = 0:
 *   length = 2000m (x in [-1000, +1000]), width = 46m (z in [-23, +23]).
 * Players spawn at (-820, ground+gear, 0) facing East (+X, heading 090°).
 */

import { AIRPORT_LIST, findAirportUnderPoint, worldToRunwayLocal } from './airports';

export const RUNWAY_LENGTH = 2000;
export const RUNWAY_HALF_LEN = RUNWAY_LENGTH / 2;
export const RUNWAY_WIDTH = 46;
export const RUNWAY_HALF_WIDTH = RUNWAY_WIDTH / 2;
export const RUNWAY_08_THRESHOLD_X = -RUNWAY_HALF_LEN + 22;
export const RUNWAY_26_THRESHOLD_X = RUNWAY_HALF_LEN - 22;
export const RUNWAY_08_AIM_X = -RUNWAY_HALF_LEN + 220;
export const RUNWAY_26_AIM_X = RUNWAY_HALF_LEN - 220;
export const WATER_LEVEL_Y = -6;
export const WORLD_RADIUS = 14000;

function hash2(ix: number, iz: number): number {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

/**
 * Returns terrain ground elevation (meters, where LOWI runway deck = 0).
 * Flattens all 4 Alpine airport corridors cleanly to their respective elevations.
 * Water surfaces lie at WATER_LEVEL_Y (-6 m).
 */
export function groundHeightAt(x: number, z: number): number {
  // Subtle meandering valley centerline along X (runs East-West like Inn valley)
  const valleyCenterZ = Math.sin(x * 0.00038) * 320;
  const distFromValley = Math.abs(z - valleyCenterZ);

  // Valley floor gently lifts into dramatic Alpine ridges north (Nordkette) & south (Patscherkofel)
  const valleyWall = smoothstep(420, 2600, distFromValley);
  const ridgeFar = smoothstep(1800, 6200, distFromValley);

  const nLow = fbm(x * 0.00032 + 12.4, z * 0.00032 - 7.1, 4);
  const nRidge = Math.abs(fbm(x * 0.00068 - 3.2, z * 0.00068 + 19.8, 4) * 2 - 1);
  const sharpPeak = 1 - nRidge;

  // Northern wall slightly steeper & higher (iconic Nordkette silhouette)
  const northBoost = z < 0 ? 1.24 : 1.0;

  let h =
    valleyWall * (380 * nLow + 620 * sharpPeak * sharpPeak) * northBoost +
    ridgeFar * (580 * nLow + 760 * sharpPeak) * northBoost;

  // Add rolling foothills along the east and west flanks beyond LOWI runway approach
  const endDist = Math.max(0, Math.abs(x) - 2100);
  const endFoothills = smoothstep(0, 3200, endDist) * smoothstep(220, 1400, Math.abs(z - valleyCenterZ));
  h += endFoothills * (90 + 180 * nLow);

  // Alpine lake basin east-southeast of LOWI
  const lakeDx = (x - 2650) / 1450;
  const lakeDz = (z - 520) / 680;
  const lakeR = Math.hypot(lakeDx, lakeDz);
  if (lakeR < 1.35) {
    const lakeFactor = 1 - smoothstep(0.65, 1.25, lakeR);
    h -= lakeFactor * 24;
  }

  // Secondary western mountain lake (north of RWY 08 approach corridor)
  const lake2Dx = (x + 3100) / 920;
  const lake2Dz = (z + 1280) / 480;
  const lake2R = Math.hypot(lake2Dx, lake2Dz);
  if (lake2R < 1.3) {
    const lake2Factor = 1 - smoothstep(0.6, 1.22, lake2R);
    h -= lake2Factor * 20;
  }

  // Flatten apron/runway decks and carve clear approach/departure valleys for all 4 Alpine airports
  for (const ap of AIRPORT_LIST) {
    const { along, cross } = worldToRunwayLocal(x, z, ap);
    const halfLen = ap.lengthM / 2;
    const halfW = ap.widthM / 2;
    if (Math.abs(along) <= halfLen + 95 && Math.abs(cross) <= halfW + 65) {
      return ap.elevationY;
    }

    // Immediate airport plateau / apron shoulder
    const apronDx = Math.max(0, Math.abs(along) - (halfLen + 260));
    const apronDz = Math.max(0, Math.abs(cross) - 220);
    const apronDist = Math.hypot(apronDx, apronDz);
    const apronMask = smoothstep(0, 600, apronDist);

    // Extended approach/departure valley corridor along runway heading
    const funnelHalfW = 200 + Math.max(0, Math.abs(along) - halfLen) * 0.16;
    const corrDx = Math.max(0, Math.abs(along) - (halfLen + 2100));
    const corrDz = Math.max(0, Math.abs(cross) - funnelHalfW);
    const corrDist = Math.hypot(corrDx, corrDz);
    const corrMask = smoothstep(0, 1500, corrDist);

    if (h > ap.elevationY) {
      // Carve obstructing peaks along the runway corridor smoothly down toward airport elevation
      h = ap.elevationY + (h - ap.elevationY) * corrMask;
    } else if (ap.elevationY > 0) {
      // Support elevated plateaus (LOIJ / LOIR) cleanly under apron & shoulders without filling lowlands/lakes
      h = ap.elevationY + (h - ap.elevationY) * apronMask;
    }
  }

  return h;
}

export function isOnRunway(x: number, z: number): boolean {
  return findAirportUnderPoint(x, z) !== null;
}

/** Returns true when world (x, z) is on any airport runway, parallel taxiway, or paved apron. */
export function isOnAirportApron(x: number, z: number): boolean {
  for (const ap of AIRPORT_LIST) {
    const { along, cross } = worldToRunwayLocal(x, z, ap);
    if (Math.abs(along) <= ap.lengthM / 2 + 120 && Math.abs(cross) <= 235) {
      return true;
    }
  }
  return false;
}

/** Approximate terrain slope gradient magnitude (rise / run) at world (x, z). */
export function terrainSlopeAt(x: number, z: number): number {
  const eps = 6;
  const gx = (groundHeightAt(x + eps, z) - groundHeightAt(x - eps, z)) / (2 * eps);
  const gz = (groundHeightAt(x, z + eps) - groundHeightAt(x, z - eps)) / (2 * eps);
  return Math.hypot(gx, gz);
}

export interface WaterTargetInfo {
  name: string;
  x: number;
  z: number;
  distanceM: number;
  bearingDeg: number;
}

/** Nearest Alpine water ditching basin from current aircraft position. */
export function nearestWaterLocation(x: number, z: number): WaterTargetInfo {
  const lakes = [
    { name: 'Inn-See Ost', x: 2650, z: 520 },
    { name: 'Baggersee West', x: -3100, z: -1280 },
  ];
  let best = lakes[0];
  let bestDist = Infinity;
  for (const lake of lakes) {
    const d = Math.hypot(lake.x - x, lake.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = lake;
    }
  }
  let bearingDeg = (Math.atan2(best.x - x, -(best.z - z)) * 180) / Math.PI;
  if (bearingDeg < 0) bearingDeg += 360;
  return {
    name: best.name,
    x: best.x,
    z: best.z,
    distanceM: bestDist,
    bearingDeg,
  };
}

