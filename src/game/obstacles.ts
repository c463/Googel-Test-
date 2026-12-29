import { AIRPORT_LIST, runwayLocalToWorld, worldToRunwayLocal } from './airports';
import { groundHeightAt } from './terrain';
import type { AirportId } from './types';

export interface AirportBuildingBox {
  airportId: AirportId;
  kind: 'terminal' | 'hangar' | 'billboard';
  label: string;
  /** Local coordinates in airport runway frame */
  localX: number;
  localZ: number;
  halfW: number;
  halfD: number;
  minY: number;
  maxY: number;
}

export interface AirportTowerCylinder {
  airportId: AirportId;
  label: string;
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
}

export interface ForestTreeInstance {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  colorR1: number;
  colorG1: number;
  colorB1: number;
  colorR2: number;
  colorG2: number;
  colorB2: number;
  radius: number;
  topY: number;
}

export interface ObstacleHit {
  kind: 'terminal' | 'hangar' | 'tower' | 'billboard' | 'tree';
  label: string;
  reason: string;
  x: number;
  y: number;
  z: number;
}

const AIRPORT_BOXES: AirportBuildingBox[] = [];
const AIRPORT_TOWERS: AirportTowerCylinder[] = [];

for (const ap of AIRPORT_LIST) {
  const len = ap.lengthM;
  const wid = ap.widthM;
  const halfWid = wid / 2;
  const taxiZ = -(halfWid + 68);
  const apronD = ap.id === 'LOWI' ? 126 : 98;
  const apronX = ap.id === 'LOWI' ? -220 : -len * 0.11;
  const apronZ = taxiZ - apronD * 0.52;
  const termW = ap.id === 'LOWI' ? 116 : 74;
  const termZ = apronZ - apronD * 0.5 - 22;

  // Terminal building
  AIRPORT_BOXES.push({
    airportId: ap.id,
    kind: 'terminal',
    label: `Terminal ${ap.id}`,
    localX: apronX,
    localZ: termZ,
    halfW: (termW + 10) * 0.5,
    halfD: 19,
    minY: ap.elevationY,
    maxY: ap.elevationY + 12.9,
  });

  // Hangars
  const hangarPositions = ap.id === 'LOWI' ? [-370, -70, 35] : [apronX - 95, apronX + 95];
  for (let i = 0; i < hangarPositions.length; i++) {
    AIRPORT_BOXES.push({
      airportId: ap.id,
      kind: 'hangar',
      label: `Hangar ${ap.id}`,
      localX: hangarPositions[i],
      localZ: termZ - 4,
      halfW: 30.5,
      halfD: 21.5,
      minY: ap.elevationY,
      maxY: ap.elevationY + 17.2,
    });
  }

  // Control tower cylinder
  const towerH = ap.id === 'LOWI' ? 34 : 26;
  const towerX = ap.id === 'LOWI' ? -225 : apronX + 42;
  const towerZ = apronZ - 36;
  const worldTower = runwayLocalToWorld(towerX, towerZ, ap);
  AIRPORT_TOWERS.push({
    airportId: ap.id,
    label: `Tower ${ap.id}`,
    x: worldTower.x,
    z: worldTower.z,
    radius: 9.2,
    minY: ap.elevationY,
    maxY: ap.elevationY + towerH + 12.5,
  });

  // LOWI ad billboards
  if (ap.id === 'LOWI') {
    for (const bx of [-305, -125]) {
      AIRPORT_BOXES.push({
        airportId: 'LOWI',
        kind: 'billboard',
        label: 'Werbetafel LOWI',
        localX: bx,
        localZ: -148,
        halfW: 18,
        halfD: 2.2,
        minY: ap.elevationY,
        maxY: ap.elevationY + 20.0,
      });
    }
  }
}

export function getAirportBuildings(): readonly AirportBuildingBox[] {
  return AIRPORT_BOXES;
}

export function getAirportTowers(): readonly AirportTowerCylinder[] {
  return AIRPORT_TOWERS;
}

let cachedTrees: ForestTreeInstance[] | null = null;
const TREE_CELL_SIZE = 120;
const treeGrid = new Map<string, ForestTreeInstance[]>();

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/** Deterministic Alpine forest tree layout shared between renderer and collision engine. */
export function getForestTrees(): readonly ForestTreeInstance[] {
  if (cachedTrees) return cachedTrees;
  const trees: ForestTreeInstance[] = [];
  const treeCount = 1650;
  let placed = 0;
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let attempt = 0; attempt < 7200 && placed < treeCount; attempt++) {
    const x = (rand() - 0.5) * 17500;
    const z = (rand() - 0.5) * 14500;
    let nearAirport = false;
    for (const ap of AIRPORT_LIST) {
      const loc = worldToRunwayLocal(x, z, ap);
      const halfL = ap.lengthM / 2;
      if (
        (Math.abs(loc.along) < halfL + 650 && Math.abs(loc.cross) < 320) ||
        (Math.abs(loc.along) < halfL + 1800 && Math.abs(loc.cross) < 140)
      ) {
        nearAirport = true;
        break;
      }
    }
    if (nearAirport) continue;
    const y = groundHeightAt(x, z);
    if (y < 2 || y > 245) continue;

    const s = 0.78 + rand() * 0.95;
    const sy = s * (0.9 + rand() * 0.35);
    const g = 0.22 + rand() * 0.13;
    const c1r = 0.09 + rand() * 0.05;
    const c1b = 0.10 + rand() * 0.04;
    const c2r = 0.11 + rand() * 0.05;
    const c2b = 0.12 + rand() * 0.04;

    const tree: ForestTreeInstance = {
      x,
      y,
      z,
      scaleXZ: s,
      scaleY: sy,
      colorR1: c1r,
      colorG1: g,
      colorB1: c1b,
      colorR2: c2r,
      colorG2: g + 0.04,
      colorB2: c2b,
      radius: 4.8 * s,
      topY: y - 0.6 + 27.5 * sy,
    };
    trees.push(tree);
    const key = cellKey(Math.floor(x / TREE_CELL_SIZE), Math.floor(z / TREE_CELL_SIZE));
    let bucket = treeGrid.get(key);
    if (!bucket) {
      bucket = [];
      treeGrid.set(key, bucket);
    }
    bucket.push(tree);
    placed++;
  }

  cachedTrees = trees;
  return cachedTrees;
}

/** 3D slab test of segment [ax,ay,az]->[bx,by,bz] against an axis-aligned box. */
function segmentIntersectsBox(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  minX: number, maxX: number,
  minY: number, maxY: number,
  minZ: number, maxZ: number
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-8) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (
    clip(-dx, ax - minX) &&
    clip(dx, maxX - ax) &&
    clip(-dy, ay - minY) &&
    clip(dy, maxY - ay) &&
    clip(-dz, az - minZ) &&
    clip(dz, maxZ - az)
  ) {
    return t0 <= t1;
  }
  return false;
}

/** 2D distance squared from point (px, pz) to segment (ax, az)->(bx, bz). */
function distSq2DPointSegment(
  ax: number, az: number,
  bx: number, bz: number,
  px: number, pz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-8) {
    const dx = px - bx;
    const dz = pz - bz;
    return dx * dx + dz * dz;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  const cx = ax + vx * t;
  const cz = az + vz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

/**
 * Checks whether the aircraft path segment [prevPos -> curPos] collides with any
 * airport terminal, hangar, control tower, billboard, or Alpine forest tree.
 */
export function findObstacleCollision(
  prevPos: { x: number; y: number; z: number },
  curPos: { x: number; y: number; z: number },
  aircraftRadiusXZ = 3.2,
  aircraftHalfHeight = 1.4
): ObstacleHit | null {
  const trees = getForestTrees();
  void trees;

  const minSegY = Math.min(prevPos.y, curPos.y) - aircraftHalfHeight;
  const maxSegY = Math.max(prevPos.y, curPos.y) + aircraftHalfHeight;

  // 1. Check airport towers (world-space vertical cylinders)
  for (const tower of AIRPORT_TOWERS) {
    if (maxSegY < tower.minY || minSegY > tower.maxY) continue;
    const rad = tower.radius + aircraftRadiusXZ;
    if (distSq2DPointSegment(prevPos.x, prevPos.z, curPos.x, curPos.z, tower.x, tower.z) <= rad * rad) {
      return {
        kind: 'tower',
        label: tower.label,
        reason: `Kollision mit ${tower.label}`,
        x: curPos.x,
        y: curPos.y,
        z: curPos.z,
      };
    }
  }

  // 2. Check airport buildings (terminals, hangars, billboards) in local rotated airport frames
  for (const ap of AIRPORT_LIST) {
    // Quick bounding radius check per airport (~1600m)
    if (Math.hypot(curPos.x - ap.x, curPos.z - ap.z) > 1700) continue;
    const locA = worldToRunwayLocal(prevPos.x, prevPos.z, ap);
    const locB = worldToRunwayLocal(curPos.x, curPos.z, ap);
    for (const box of AIRPORT_BOXES) {
      if (box.airportId !== ap.id) continue;
      if (maxSegY < box.minY || minSegY > box.maxY) continue;
      const hit = segmentIntersectsBox(
        locA.along, prevPos.y, locA.cross,
        locB.along, curPos.y, locB.cross,
        box.localX - box.halfW - aircraftRadiusXZ,
        box.localX + box.halfW + aircraftRadiusXZ,
        box.minY - aircraftHalfHeight,
        box.maxY + aircraftHalfHeight,
        box.localZ - box.halfD - aircraftRadiusXZ,
        box.localZ + box.halfD + aircraftRadiusXZ
      );
      if (hit) {
        return {
          kind: box.kind,
          label: box.label,
          reason: `Kollision mit ${box.label}`,
          x: curPos.x,
          y: curPos.y,
          z: curPos.z,
        };
      }
    }
  }

  // 3. Check Alpine forest pine trees via spatial hash grid
  if (minSegY <= 520) {
    const cxA = Math.floor(Math.min(prevPos.x, curPos.x) / TREE_CELL_SIZE) - 1;
    const cxB = Math.floor(Math.max(prevPos.x, curPos.x) / TREE_CELL_SIZE) + 1;
    const czA = Math.floor(Math.min(prevPos.z, curPos.z) / TREE_CELL_SIZE) - 1;
    const czB = Math.floor(Math.max(prevPos.z, curPos.z) / TREE_CELL_SIZE) + 1;

    for (let cx = cxA; cx <= cxB; cx++) {
      for (let cz = czA; cz <= czB; cz++) {
        const bucket = treeGrid.get(cellKey(cx, cz));
        if (!bucket) continue;
        for (const tree of bucket) {
          if (minSegY > tree.topY || maxSegY < tree.y) continue;
          const rad = tree.radius + Math.min(4.2, aircraftRadiusXZ);
          if (distSq2DPointSegment(prevPos.x, prevPos.z, curPos.x, curPos.z, tree.x, tree.z) <= rad * rad) {
            return {
              kind: 'tree',
              label: 'Bergwald',
              reason: 'Kollision mit Waldbaum',
              x: curPos.x,
              y: curPos.y,
              z: curPos.z,
            };
          }
        }
      }
    }
  }

  return null;
}
