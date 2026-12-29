export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type AirportId = 'LOWI' | 'LOIK' | 'LOIJ' | 'LOIR';

export interface AirportDef {
  id: AirportId;
  icao: AirportId;
  name: string;
  city: string;
  shortDesc: string;
  x: number;
  z: number;
  elevationY: number;
  elevationMsl: number;
  headingDeg: number;
  runwayPrimary: string;
  runwaySecondary: string;
  runwayLabel: string;
  lengthM: number;
  widthM: number;
  towerFreq: string;
  accentColor: string;
}

export type AircraftId = 'cessna172' | 'extra330' | 'alpenjet' | 'beaver' | 'airliner' | 'helicopter';

export type CameraMode = 'chase' | 'cockpit' | 'orbit' | 'tower';

export type PlayerRole = 'pilot' | 'manager' | 'both';

export const ROLE_LABELS: Record<PlayerRole, string> = {
  pilot: 'Pilot',
  manager: 'Verwalter',
  both: 'Beides',
};

export type WeatherPreset = 'clear' | 'alpine_breeze' | 'crosswind' | 'storm_rain' | 'snow_fog' | 'live';

export interface AircraftSpec {
  id: AircraftId;
  name: string;
  shortName: string;
  category: string;
  massKg: number;
  wingAreaM2: number;
  wingSpanM: number;
  aspectRatio: number;
  oswaldEfficiency: number;
  maxThrustN: number;
  propellerDriven: boolean;
  /** Reference cruise speed for propeller thrust drop-off (m/s) */
  refSpeedMs: number;
  cd0: number;
  cl0: number;
  clAlpha: number; // per rad
  clMax: number;
  stallAngleRad: number;
  flapClBonus: number;
  flapCdBonus: number;
  gearCdBonus: number;
  brakeDecelMs2: number;
  gearHeightM: number;
  /** Control authority (scaled by dynamic pressure) */
  pitchAuthority: number;
  rollAuthority: number;
  yawAuthority: number;
  /** Angular damping coefficients */
  pitchDamp: number;
  rollDamp: number;
  yawDamp: number;
  /** Moments of inertia (kg*m^2) */
  ixx: number;
  iyy: number;
  izz: number;
  liveryPrimary: string;
  liveryAccent: string;
  maxSafeVsMs: number;
  crashVsMs: number;
  /** Optional amphibious floatplane capability (safe regular water landings & takeoffs) */
  amphibious?: boolean;
  /** Optional twin wing-mounted engines */
  twinEngine?: boolean;
  /** Optional VTOL helicopter rotor flight dynamics */
  isHelicopter?: boolean;
  /** Fuel tank capacity (L) and full-throttle consumption rate (L/min) */
  fuelCapacityL: number;
  fuelBurnLPerMin: number;
  /** Description in German */
  description: string;
}

export interface FlightControls {
  pitch: number;    // -1 (nose down) .. +1 (nose up)
  roll: number;     // -1 (bank left) .. +1 (bank right)
  yaw: number;      // -1 (left) .. +1 (right)
  throttle: number; // 0 .. 1
  flaps: number;    // 0 .. 1 (0, 0.5, 1)
  gearDown: boolean;
  brakes: boolean;
  trimPitch?: number;      // -1 (nose down) .. +1 (nose up) elevator trim tab
  spoilers?: boolean;      // airbrakes / lift-dump spoilers deployed
  reverseThrust?: boolean; // thrust reverser active on ground / low speed
  parkingBrake?: boolean;  // parking brake wheel lock
  engineMaster?: boolean;  // engine ignition/fuel master switch (default true)
  pitotHeat?: boolean;     // pitot probe anti-ice heating
  faults?: Partial<Record<TechnicalFaultId, boolean>>; // active technical malfunctions
}

export type TechnicalFaultId =
  | 'engine_failure'
  | 'hydraulics'
  | 'pitot_icing'
  | 'electrical'
  | 'rudder_jam'
  | 'gear_jam'
  | 'brake_damage';

export interface TechnicalFaultMeta {
  id: TechnicalFaultId;
  label: string;
  shortLabel: string;
  description: string;
}

export const TECHNICAL_FAULTS_CATALOG: Record<TechnicalFaultId, TechnicalFaultMeta> = {
  engine_failure: {
    id: 'engine_failure',
    label: 'Triebwerksausfall',
    shortLabel: 'Triebwerk',
    description: 'Kein Schub, Drehzahl fällt auf Null – Gleitflug oder Notlandung.',
  },
  hydraulics: {
    id: 'hydraulics',
    label: 'Hydraulik-Leck',
    shortLabel: 'Hydraulik',
    description: 'Ruder reagieren stark gedämpft, Klappen & Fahrwerk blockiert.',
  },
  pitot_icing: {
    id: 'pitot_icing',
    label: 'Pitot-Vereisung',
    shortLabel: 'Pitot-Eis',
    description: 'Fahrtmesser (IAS) eingefroren – Pitot-Heizung [I] einschalten!',
  },
  electrical: {
    id: 'electrical',
    label: 'Elektrik-Ausfall',
    shortLabel: 'Elektrik',
    description: 'Autopilot, Außenlichter und ILS-Anzeigen fallen aus.',
  },
  rudder_jam: {
    id: 'rudder_jam',
    label: 'Seitenruder-Klemmer',
    shortLabel: 'Seitenruder',
    description: 'Verklemmtes Seitenruder zieht das Flugzeug dauerhaft nach rechts.',
  },
  gear_jam: {
    id: 'gear_jam',
    label: 'Fahrwerk-Klemmer',
    shortLabel: 'Fahrwerk',
    description: 'Fahrwerks-Aktuator klemmt – Ein-/Ausfahren nicht möglich.',
  },
  brake_damage: {
    id: 'brake_damage',
    label: 'Bremsenschaden',
    shortLabel: 'Bremsen',
    description: 'Radbremsen überhitzt/beschädigt – stark verlängerter Bremsweg beim Ausrollen.',
  },
};

export const TECHNICAL_FAULTS_LIST: TechnicalFaultMeta[] = [
  TECHNICAL_FAULTS_CATALOG.engine_failure,
  TECHNICAL_FAULTS_CATALOG.hydraulics,
  TECHNICAL_FAULTS_CATALOG.pitot_icing,
  TECHNICAL_FAULTS_CATALOG.electrical,
  TECHNICAL_FAULTS_CATALOG.rudder_jam,
  TECHNICAL_FAULTS_CATALOG.gear_jam,
  TECHNICAL_FAULTS_CATALOG.brake_damage,
];

export interface ExteriorLightsState {
  nav: boolean;
  strobe: boolean;
  landing: boolean;
}

export interface AutopilotTargets {
  headingDeg: number; // 0 .. 359
  altitudeM: number;  // 60 .. 2500
  speedKt: number;    // 55 .. 320
}

export interface ControlProfile {
  sensitivity: number; // 0.4 .. 1.6
  mouseYoke: boolean;
}

export interface WeatherState {
  windSpeedMs: number;
  windDirDeg: number; // meteorological: direction wind blows FROM (deg)
  turbulence: number; // 0 .. 1
  temperatureC: number;
  conditionLabel: string;
  source: 'preset' | 'google_weather';
  precipitation?: 'none' | 'rain' | 'snow';
  fogDensity?: number;
}

export type MissionType = 'passenger' | 'cargo' | 'medical' | 'express' | 'firefighting';

export interface WildfireSite {
  name: string;
  x: number;
  z: number;
  radiusM: number;
}

export interface FlightMission {
  id: string;
  type: MissionType;
  title: string;
  description: string;
  fromAirport: AirportId;
  toAirport: AirportId;
  rewardEur: number;
  bonusTimeSec: number;
  wildfire?: WildfireSite;
}

export interface FlightState {
  // Position in world meters: +X East, +Y Up, -Z North
  x: number;
  y: number;
  z: number;
  // World velocity (m/s)
  vx: number;
  vy: number;
  vz: number;
  // Orientation quaternion [x, y, z, w]
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  // Angular velocity in body frame (rad/s): p (roll), q (pitch), r (yaw)
  wx: number; // pitch rate (+ nose up)
  wy: number; // yaw rate (+ left/CCW)
  wz: number; // roll rate (- right wing down)
  // Engine spool & resources
  engineRpm: number;
  fuelPct: number;       // 0 .. 100 %
  waterTankPct: number;  // 0 .. 100 % (Löschflug)
  lastDamageFault: TechnicalFaultId | null;
  // Surface & landing state
  onGround: boolean;
  stall: boolean;
  stallWarning: boolean;
  onFire: boolean;
  fireCountdownSec: number;
  waterExtinguished: boolean;
  crashed: boolean;
  crashReason: string;
  landedSafely: boolean;
  landingGrade: 'Perfekt' | 'Sanft' | 'Hart' | 'Bruchlandung' | null;
  touchdownVsMs: number;
  // Derived telemetry (SI & aviation units)
  iasMs: number;
  iasKt: number;
  tasMs: number;
  groundSpeedKt: number;
  altitudeM: number;
  altitudeFt: number;
  aglM: number;
  verticalSpeedMs: number;
  verticalSpeedFpm: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
  gForce: number;
  mach: number;
  // Run stats
  flightTimeSec: number;
  maxAltitudeM: number;
  maxSpeedKt: number;
  distanceM: number;
  liftoffSpeedKt: number;
  takeoffRecorded: boolean;
  touchdownSpeedKt: number;
  touchdownCenterlineOffsetM: number;
  touchdownDistFromThresholdM: number;
  touchdownOnRunway: boolean;
  touchdownGForce: number;
  landedAirportId: AirportId;
  score: number;
}

export type PapiLight = 'white' | 'red';

export interface IlsGuidance {
  airportId: AirportId;
  airportName: string;
  activeRunway: string;
  targetHeadingDeg: number;
  runwayElevationY: number;
  aimX: number;
  aimZ: number;
  distToThresholdM: number;
  distToThresholdNm: number;
  bearingDeg: number;
  glideslopeDeg: number;
  glideslopeDevDots: number; // -2 (too low) .. +2 (too high)
  localizerOffsetM: number;
  localizerDevDots: number; // -2 (left) .. +2 (right)
  papi: [PapiLight, PapiLight, PapiLight, PapiLight]; // left to right
}

export interface LandingReport {
  airportId: AirportId;
  airportName: string;
  runwayLabel: string;
  grade: 'Perfekt' | 'Sanft' | 'Hart' | 'Bruchlandung';
  gradeLabel: 'Butterweich' | 'Sehr gut' | 'Akzeptabel' | 'Hart' | 'Bruchlandung';
  vsFpm: number;
  vsMs: number;
  speedKt: number;
  centerlineOffsetM: number;
  distFromThresholdM: number;
  onRunway: boolean;
  gForce: number;
  flightTimeSec: number;
  liftoffSpeedKt: number;
  score: number;
  reason?: string;
}

export interface AiTrafficAircraft {
  id: string;
  callsign: string;
  aircraft: AircraftId;
  color: string;
  phase: 'START' | 'STEIGFLUG' | 'GEGENANFLUG' | 'QUERANFLUG' | 'ENDANFLUG';
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  headingDeg: number;
  altitudeM: number;
  iasKt: number;
  gearDown: boolean;
  vx?: number;
  vy?: number;
  vz?: number;
}

export interface RemotePlayer {
  id: string;
  callsign: string;
  aircraft: AircraftId;
  color: string;
  room: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  headingDeg: number;
  altitudeM: number;
  iasKt: number;
  throttle: number;
  gearDown: boolean;
  role?: PlayerRole;
  money?: number;
  updatedAt: number;
}

export interface FlightLogEntry {
  id: string;
  ownerId: string;
  aircraft: AircraftId;
  origin: string;
  durationSec: number;
  maxAltitudeM: number;
  maxSpeedKt: number;
  landingGrade: string;
  score: number;
  createdAt?: unknown;
  createdAtIso?: string;
}

export interface LeaderboardEntry {
  id: string;
  ownerId: string;
  callsign: string;
  aircraft: AircraftId;
  score: number;
  landingGrade: string;
  createdAt?: unknown;
}

export interface AtcMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  persona: AtcPersona;
  model: string;
  timestamp: number;
}

export type AtcPersona = 'tower' | 'instructor' | 'atis';

export interface MultiplayerChatMsg {
  id: string;
  callsign: string;
  text: string;
  color: string;
  timestamp: number;
}

export type TimeOfDay = 'day' | 'dusk' | 'night';

export type AutopilotMode = 'off' | 'ils' | 'hold' | 'follow' | 'ram';

export type ClearanceKind = 'takeoff' | 'landing';
export type ClearanceStatus = 'none' | 'pending' | 'granted' | 'denied';

export interface ClearanceRequest {
  id: string;
  playerId: string;
  callsign: string;
  kind: ClearanceKind;
  requestedAt: number;
}

export interface PoliceUnitState {
  id: string;
  callsign: string;
  mode: 'patrol' | 'pursuit' | 'stunned';
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  headingDeg: number;
  iasKt: number;
  wantedLevel: number;
  distanceM: number;
  stunnedUntilSec: number;
  vx?: number;
  vy?: number;
  vz?: number;
}

export interface CollisionEvent {
  targetId: string;
  targetCallsign: string;
  isAi: boolean;
  isPolice: boolean;
  shielded: boolean;
  x: number;
  y: number;
  z: number;
}

export type SabotageAction =
  | 'emp'
  | 'crosswind'
  | 'engine_cut'
  | 'chaff_smoke'
  | 'fire'
  | 'hydraulics'
  | 'pitot_icing'
  | 'electrical'
  | 'rudder_jam'
  | 'gear_jam';

export interface SabotageEvent {
  id: string;
  action: SabotageAction;
  fromId: string;
  fromCallsign: string;
  targetId: string;
  targetCallsign: string;
  isAi: boolean;
  durationSec: number;
  timestamp: number;
}

export interface ActiveSabotageEffect {
  action: SabotageAction;
  fromCallsign: string;
  expiresAtMs: number;
  durationSec: number;
}

export interface SabotageMeta {
  id: SabotageAction;
  label: string;
  shortLabel: string;
  description: string;
  durationSec: number;
  cooldownSec: number;
  color: string;
  persistentFault?: TechnicalFaultId;
}

export const SABOTAGE_CATALOG: Record<SabotageAction, SabotageMeta> = {
  emp: {
    id: 'emp',
    label: 'EMP-Störsender',
    shortLabel: 'EMP',
    description: 'Stört HUD/ILS-Anzeigen und trennt den Autopiloten.',
    durationSec: 10,
    cooldownSec: 10,
    color: '#a855f7',
  },
  crosswind: {
    id: 'crosswind',
    label: 'Scherwind-Böe',
    shortLabel: 'Böe',
    description: 'Schleudert das Ziel mit starkem Seitenwind aus der Achse.',
    durationSec: 8,
    cooldownSec: 9,
    color: '#38bdf8',
  },
  engine_cut: {
    id: 'engine_cut',
    label: 'Triebwerksausfall',
    shortLabel: 'Motor',
    description: 'Drosselt den Schub kurzzeitig auf Leerlauf (Gleitflug).',
    durationSec: 6,
    cooldownSec: 12,
    color: '#ef4444',
  },
  chaff_smoke: {
    id: 'chaff_smoke',
    label: 'Rauch-Markierung',
    shortLabel: 'Rauch',
    description: 'Zündet grellen Leuchtrauch und nimmt dem Ziel die Sicht.',
    durationSec: 9,
    cooldownSec: 8,
    color: '#f97316',
  },
  fire: {
    id: 'fire',
    label: 'Triebwerksbrand',
    shortLabel: 'Brand',
    description: 'Entzündet einen Brand – Ziel muss auf dem Wasser notlanden!',
    durationSec: 45,
    cooldownSec: 12,
    color: '#f43f5e',
  },
  hydraulics: {
    id: 'hydraulics',
    label: 'Hydraulik-Sabotage',
    shortLabel: 'Hydraulik',
    description: 'Beschädigt die Hydraulik – schwache Ruder, Klappen & Fahrwerk blockiert bis zur Landung.',
    durationSec: 25,
    cooldownSec: 12,
    color: '#fb7185',
    persistentFault: 'hydraulics',
  },
  pitot_icing: {
    id: 'pitot_icing',
    label: 'Pitot-Vereisung',
    shortLabel: 'Pitot-Eis',
    description: 'Friert die IAS-Fahrtanzeige des Ziels ein (Pitot-Heizung [I] nötig).',
    durationSec: 25,
    cooldownSec: 10,
    color: '#67e8f9',
    persistentFault: 'pitot_icing',
  },
  electrical: {
    id: 'electrical',
    label: 'Elektrik-Sabotage',
    shortLabel: 'Elektrik',
    description: 'Legt Autopilot, Außenlicht & ILS bis zur Landung komplett lahm.',
    durationSec: 25,
    cooldownSec: 12,
    color: '#facc15',
    persistentFault: 'electrical',
  },
  rudder_jam: {
    id: 'rudder_jam',
    label: 'Seitenruder-Sabotage',
    shortLabel: 'Seitenruder',
    description: 'Klemmt das Seitenruder auf Rechtszug fest – erst am Boden reparierbar.',
    durationSec: 25,
    cooldownSec: 12,
    color: '#fb923c',
    persistentFault: 'rudder_jam',
  },
  gear_jam: {
    id: 'gear_jam',
    label: 'Fahrwerk-Sabotage',
    shortLabel: 'Fahrwerk',
    description: 'Blockiert das Fahrwerk des Ziels bis zur Landung.',
    durationSec: 25,
    cooldownSec: 11,
    color: '#cbd5e1',
    persistentFault: 'gear_jam',
  },
};

export const SABOTAGE_LIST: SabotageMeta[] = [
  SABOTAGE_CATALOG.emp,
  SABOTAGE_CATALOG.crosswind,
  SABOTAGE_CATALOG.engine_cut,
  SABOTAGE_CATALOG.chaff_smoke,
  SABOTAGE_CATALOG.fire,
  SABOTAGE_CATALOG.hydraulics,
  SABOTAGE_CATALOG.pitot_icing,
  SABOTAGE_CATALOG.electrical,
  SABOTAGE_CATALOG.rudder_jam,
  SABOTAGE_CATALOG.gear_jam,
];

export type AdTariffSlot = 'terminal' | 'runway' | 'radio' | 'sky';

export interface AdTariff {
  id: string;
  name: string;
  sponsor: string;
  slot: AdTariffSlot;
  ratePerMin: number;
  feePerLanding: number;
  active: boolean;
  color: string;
  ownerId?: string;
  ownerCallsign?: string;
}

export interface EconomyStanding {
  id: string;
  callsign: string;
  role: PlayerRole;
  money: number;
  color: string;
  activeTariffCount: number;
  isWinner?: boolean;
}

export interface EconomySyncPayload {
  tariffs: AdTariff[];
  landingFee: number;
  standings: EconomyStanding[];
  winnerId: string | null;
  goalEuro: number;
}


