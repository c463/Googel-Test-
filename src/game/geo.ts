/**
 * World-to-Geo coordinate projection anchored at Innsbruck Airport (LOWI).
 * Three.js world convention: +X = East, +Y = Up, -Z = North.
 */

export const ORIGIN_LAT = 47.2602;
export const ORIGIN_LNG = 11.344;
export const ORIGIN_ELEVATION_M = 581; // Innsbruck LOWI elevation MSL (m)

const EARTH_RADIUS_M = 6_378_137;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const COS_ORIGIN_LAT = Math.cos(ORIGIN_LAT * DEG_TO_RAD);

export interface LatLng {
  lat: number;
  lng: number;
}

export function worldToLatLng(x: number, z: number): LatLng {
  const lat = ORIGIN_LAT + (-z / EARTH_RADIUS_M) * RAD_TO_DEG;
  const lng = ORIGIN_LNG + (x / (EARTH_RADIUS_M * COS_ORIGIN_LAT)) * RAD_TO_DEG;
  return { lat, lng };
}

export function latLngToWorld(lat: number, lng: number): { x: number; z: number } {
  const x = (lng - ORIGIN_LNG) * DEG_TO_RAD * EARTH_RADIUS_M * COS_ORIGIN_LAT;
  const z = -((lat - ORIGIN_LAT) * DEG_TO_RAD * EARTH_RADIUS_M);
  return { x, z };
}

export function haversineDistanceKm(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * (EARTH_RADIUS_M / 1000) * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatCoord(value: number, pos: string, neg: string): string {
  const dir = value >= 0 ? pos : neg;
  return `${Math.abs(value).toFixed(4)}° ${dir}`;
}
