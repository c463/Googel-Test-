import type { AircraftSpec, AirportId, FlightControls, FlightState, LandingReport, WeatherState } from './types';
import { AIRPORTS, findAirportUnderPoint, findNearestAirport, runwayLocalToWorld, worldToRunwayLocal } from './airports';
import { groundHeightAt, isOnAirportApron, isOnRunway, terrainSlopeAt, WATER_LEVEL_Y } from './terrain';
import { findObstacleCollision } from './obstacles';

const GRAVITY = 9.80665;
const RHO_SEA_LEVEL = 1.225;
const MS_TO_KT = 1.943844;
const M_TO_FT = 3.28084;
const MS_TO_FPM = 196.8504;
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const BASE_ELEVATION_M = 581; // Innsbruck LOWI elevation

/** Standard Atmosphere (ISA) air density as function of MSL altitude (meters). */
export function airDensityAt(altitudeMsl: number): number {
  const h = Math.max(0, Math.min(20000, altitudeMsl));
  if (h <= 11000) {
    const tempRatio = 1 - 2.25577e-5 * h;
    return RHO_SEA_LEVEL * Math.pow(tempRatio, 4.25588);
  }
  const rho11 = 0.363918;
  return rho11 * Math.exp(-(h - 11000) / 6341.62);
}

/** Speed of sound (m/s) in ISA troposphere. */
export function speedOfSoundAt(altitudeMsl: number): number {
  const tempK = Math.max(216.65, 288.15 - 0.0065 * Math.max(0, altitudeMsl));
  return Math.sqrt(1.4 * 287.05 * tempK);
}

/**
 * Lift coefficient C_L(alpha, flaps) with linear slope and smooth post-stall drop-off.
 */
export function computeLiftCoefficient(
  alphaRad: number,
  flaps: number,
  spec: AircraftSpec
): { cl: number; stalled: boolean } {
  const flapCl = flaps * spec.flapClBonus;
  const effAlpha = Math.max(-0.55, Math.min(0.65, alphaRad));
  const stallPos = spec.stallAngleRad - flaps * 0.025;
  const stallNeg = -spec.stallAngleRad * 0.85;

  let cl = spec.cl0 + flapCl + spec.clAlpha * effAlpha;
  let stalled = false;

  if (effAlpha > stallPos) {
    stalled = true;
    const peakCl = Math.min(spec.clMax + flapCl, spec.cl0 + flapCl + spec.clAlpha * stallPos);
    const excess = effAlpha - stallPos;
    // Smooth stall decay toward flat-plate ~0.45 lift
    const decay = Math.exp(-excess * 5.2);
    cl = peakCl * (0.35 + 0.65 * decay);
  } else if (effAlpha < stallNeg) {
    stalled = true;
    const peakNeg = spec.cl0 + flapCl + spec.clAlpha * stallNeg;
    const excess = stallNeg - effAlpha;
    const decay = Math.exp(-excess * 5.2);
    cl = peakNeg * (0.35 + 0.65 * decay);
  } else {
    cl = Math.min(spec.clMax + flapCl, cl);
  }

  return { cl, stalled };
}

/** Minimal quaternion math (zero heap allocations for callers that mutate). */
function quatNormalize(x: number, y: number, z: number, w: number): [number, number, number, number] {
  const len = Math.hypot(x, y, z, w) || 1;
  return [x / len, y / len, z / len, w / len];
}

function quatRotateVec(
  qx: number, qy: number, qz: number, qw: number,
  vx: number, vy: number, vz: number
): [number, number, number] {
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

function quatInvRotateVec(
  qx: number, qy: number, qz: number, qw: number,
  vx: number, vy: number, vz: number
): [number, number, number] {
  return quatRotateVec(-qx, -qy, -qz, qw, vx, vy, vz);
}

/** Integrate quaternion by body-frame angular velocity (wx, wy, wz) over dt. */
function quatIntegrate(
  qx: number, qy: number, qz: number, qw: number,
  wx: number, wy: number, wz: number,
  dt: number
): [number, number, number, number] {
  const dx = 0.5 * (qw * wx + qy * wz - qz * wy);
  const dy = 0.5 * (qw * wy + qz * wx - qx * wz);
  const dz = 0.5 * (qw * wz + qx * wy - qy * wx);
  const dw = 0.5 * (-qx * wx - qy * wy - qz * wz);
  return quatNormalize(qx + dx * dt, qy + dy * dt, qz + dz * dt, qw + dw * dt);
}

/**
 * Derive aviation Euler angles from quaternion.
 * Local aircraft axes: -Z = forward (nose), +X = right wing, +Y = up.
 */
export function computeEulerAngles(qx: number, qy: number, qz: number, qw: number): {
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
} {
  const [fx, fy, fz] = quatRotateVec(qx, qy, qz, qw, 0, 0, -1);
  const [rx, ry, rz] = quatRotateVec(qx, qy, qz, qw, 1, 0, 0);
  const [, uy] = quatRotateVec(qx, qy, qz, qw, 0, 1, 0);

  // Heading: North (-Z) = 0°, East (+X) = 90°, South (+Z) = 180°, West (-X) = 270°
  let headingDeg = Math.atan2(fx, -fz) * RAD_TO_DEG;
  if (headingDeg < 0) headingDeg += 360;

  const pitchDeg = Math.asin(Math.max(-1, Math.min(1, fy))) * RAD_TO_DEG;
  const rollDeg = Math.atan2(-ry, uy === 0 ? 0.0001 : uy) * RAD_TO_DEG;

  // Guard unused locals cleanly
  void rx;
  void rz;

  return { headingDeg, pitchDeg, rollDeg };
}

/** Quaternion facing East (+X, heading 090°) for Runway 08 takeoff. */
export function yawToQuat(yawRad: number): [number, number, number, number] {
  const half = yawRad * 0.5;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/**
 * Create initial flight state on Runway 08 facing East (+X) or airborne on final.
 */
export function createInitialFlightState(
  spec: AircraftSpec,
  mode: 'runway' | 'airborne' = 'runway',
  airportId: AirportId = 'LOWI'
): FlightState {
  const ap = AIRPORTS[airportId] ?? AIRPORTS.LOWI;
  const hdgRad = ap.headingDeg * DEG_TO_RAD;
  const [qx, qy, qz, qw] = yawToQuat(-hdgRad);

  if (mode === 'airborne') {
    // Stabilized 3.0° ILS Final Approach to chosen airport's primary runway
    const approachSpeed =
      spec.id === 'alpenjet'
        ? 72
        : spec.id === 'airliner'
          ? 64
          : spec.id === 'extra330'
            ? 42
            : spec.isHelicopter
              ? 30
              : 36;
    const halfLen = ap.lengthM / 2;
    const aimAlong = -halfLen + Math.min(220, ap.lengthM * 0.14);
    const startAlong = -halfLen - 2250;
    const distToAim = aimAlong - startAlong;
    const alt = ap.elevationY + Math.tan(3.0 * DEG_TO_RAD) * distToAim;
    const pos = runwayLocalToWorld(startAlong, 0, ap);
    const vx = Math.sin(hdgRad) * approachSpeed;
    const vz = -Math.cos(hdgRad) * approachSpeed;
    const initialVs = -approachSpeed * Math.tan(3.0 * DEG_TO_RAD);
    return {
      x: pos.x,
      y: alt + spec.gearHeightM,
      z: pos.z,
      vx,
      vy: initialVs,
      vz,
      qx, qy, qz, qw,
      wx: 0, wy: 0, wz: 0,
      engineRpm: spec.isHelicopter ? 0.56 : 0.42,
      fuelPct: 100,
      waterTankPct: 0,
      lastDamageFault: null,
      onGround: false,
      stall: false,
      stallWarning: false,
      onFire: false,
      fireCountdownSec: 0,
      waterExtinguished: false,
      crashed: false,
      crashReason: '',
      landedSafely: false,
      landingGrade: null,
      touchdownVsMs: 0,
      iasMs: approachSpeed,
      iasKt: approachSpeed * MS_TO_KT,
      tasMs: approachSpeed,
      groundSpeedKt: approachSpeed * MS_TO_KT,
      altitudeM: alt,
      altitudeFt: (alt + BASE_ELEVATION_M) * M_TO_FT,
      aglM: Math.max(0, alt - groundHeightAt(pos.x, pos.z)),
      verticalSpeedMs: initialVs,
      verticalSpeedFpm: initialVs * MS_TO_FPM,
      headingDeg: ap.headingDeg,
      pitchDeg: 0,
      rollDeg: 0,
      aoaDeg: 0,
      gForce: 1.0,
      mach: approachSpeed / speedOfSoundAt(alt + BASE_ELEVATION_M),
      flightTimeSec: 0,
      maxAltitudeM: alt,
      maxSpeedKt: approachSpeed * MS_TO_KT,
      distanceM: 0,
      liftoffSpeedKt: 0,
      takeoffRecorded: true,
      touchdownSpeedKt: 0,
      touchdownCenterlineOffsetM: 0,
      touchdownDistFromThresholdM: 0,
      touchdownOnRunway: false,
      touchdownGForce: 1.0,
      landedAirportId: ap.id,
      score: 0,
    };
  }

  const startAlong = -(ap.lengthM / 2) + 180;
  const startPos = runwayLocalToWorld(startAlong, 0, ap);
  return {
    x: startPos.x,
    y: ap.elevationY + spec.gearHeightM,
    z: startPos.z,
    vx: 0,
    vy: 0,
    vz: 0,
    qx, qy, qz, qw,
    wx: 0, wy: 0, wz: 0,
    engineRpm: 0.12,
    fuelPct: 100,
    waterTankPct: 0,
    lastDamageFault: null,
    onGround: true,
    stall: false,
    stallWarning: false,
    onFire: false,
    fireCountdownSec: 0,
    waterExtinguished: false,
    crashed: false,
    crashReason: '',
    landedSafely: false,
    landingGrade: null,
    touchdownVsMs: 0,
    iasMs: 0,
    iasKt: 0,
    tasMs: 0,
    groundSpeedKt: 0,
    altitudeM: ap.elevationY,
    altitudeFt: (ap.elevationY + BASE_ELEVATION_M) * M_TO_FT,
    aglM: 0,
    verticalSpeedMs: 0,
    verticalSpeedFpm: 0,
    headingDeg: ap.headingDeg,
    pitchDeg: 0,
    rollDeg: 0,
    aoaDeg: 0,
    gForce: 1.0,
    mach: 0,
    flightTimeSec: 0,
    maxAltitudeM: ap.elevationY,
    maxSpeedKt: 0,
    distanceM: 0,
    liftoffSpeedKt: 0,
    takeoffRecorded: false,
    touchdownSpeedKt: 0,
    touchdownCenterlineOffsetM: 0,
    touchdownDistFromThresholdM: 0,
    touchdownOnRunway: false,
    touchdownGForce: 1.0,
    landedAirportId: ap.id,
    score: 0,
  };
}

/** Build a structured aviation landing debrief from current FlightState. */
export function buildLandingReport(state: FlightState): LandingReport {
  const ap = AIRPORTS[state.landedAirportId] ?? AIRPORTS.LOWI;
  const vsFpm = Math.round(state.touchdownVsMs * MS_TO_FPM);
  const grade = state.landingGrade ?? (state.crashed ? 'Bruchlandung' : 'Sanft');
  let gradeLabel: LandingReport['gradeLabel'] = 'Sehr gut';
  if (state.crashed || grade === 'Bruchlandung') {
    gradeLabel = 'Bruchlandung';
  } else if (vsFpm <= 160 && state.touchdownOnRunway && Math.abs(state.touchdownCenterlineOffsetM) <= 6) {
    gradeLabel = 'Butterweich';
  } else if (vsFpm <= 320 && state.touchdownOnRunway) {
    gradeLabel = 'Sehr gut';
  } else if (vsFpm <= 560) {
    gradeLabel = 'Akzeptabel';
  } else {
    gradeLabel = 'Hart';
  }

  return {
    airportId: ap.id,
    airportName: ap.name,
    runwayLabel: ap.runwayLabel,
    grade,
    gradeLabel,
    vsFpm,
    vsMs: state.touchdownVsMs,
    speedKt: state.touchdownSpeedKt,
    centerlineOffsetM: state.touchdownCenterlineOffsetM,
    distFromThresholdM: state.touchdownDistFromThresholdM,
    onRunway: state.touchdownOnRunway,
    gForce: state.touchdownGForce,
    flightTimeSec: state.flightTimeSec,
    liftoffSpeedKt: state.liftoffSpeedKt,
    score: state.score,
    reason: state.crashReason || undefined,
  };
}

/**
 * Advance the 6-DOF flight physics simulation by dt seconds (clamped internally to <= 0.05s).
 */
export function stepFlightPhysics(
  state: FlightState,
  controls: FlightControls,
  spec: AircraftSpec,
  weather: WeatherState,
  rawDt: number
): void {
  if (state.crashed) return;

  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt === 0) return;

  // Use 2 substeps for crisp spring/aerodynamic stability at low framerates (software WebGL)
  const substeps = dt > 0.025 ? 2 : 1;
  const h = dt / substeps;

  for (let s = 0; s < substeps; s++) {
    stepSub(state, controls, spec, weather, h);
    if (state.crashed) break;
  }
}

function stepSub(
  state: FlightState,
  controls: FlightControls,
  spec: AircraftSpec,
  weather: WeatherState,
  dt: number
): void {
  const prevX = state.x;
  const prevY = state.y;
  const prevZ = state.z;

  // 0. Active fire emergency countdown (must ditch on water before structure burns out)
  if (state.onFire) {
    state.fireCountdownSec = Math.max(0, state.fireCountdownSec - dt);
    if (state.fireCountdownSec <= 0) {
      state.crashed = true;
      state.landingGrade = 'Bruchlandung';
      state.crashReason = 'Flugzeug ausgebrannt – Notwasserung nicht rechtzeitig erreicht';
      return;
    }
  }

  // 1. Engine spool response & fuel burn (engineMaster=false, engine_failure, or empty tank cuts fuel/thrust)
  const faults = controls.faults;
  const engineFailed = Boolean(faults?.engine_failure);
  const hasFuel = state.fuelPct > 0;
  const engineOn = (controls.engineMaster ?? true) && !engineFailed && hasFuel;
  const targetThrottle = engineOn ? controls.throttle : 0;
  const spoolRate = spec.propellerDriven ? 2.8 : 1.15;
  state.engineRpm += (targetThrottle - state.engineRpm) * Math.min(1, spoolRate * dt);
  if (engineOn && spec.fuelCapacityL > 0) {
    const burnRateLPerSec = (spec.fuelBurnLPerMin / 60) * (0.2 + 0.8 * state.engineRpm);
    const burnedPct = (burnRateLPerSec * dt * 100) / spec.fuelCapacityL;
    state.fuelPct = Math.max(0, state.fuelPct - burnedPct);
  }

  // 2. Atmosphere & wind vector (meteorological windDirDeg = direction wind comes FROM)
  const altMsl = Math.max(0, state.y - spec.gearHeightM) + BASE_ELEVATION_M;
  const rho = airDensityAt(altMsl);
  const windToRad = (weather.windDirDeg + 180) * DEG_TO_RAD;
  const gust = weather.turbulence > 0
    ? Math.sin(state.flightTimeSec * 1.7 + state.x * 0.004) * weather.turbulence * 2.4
    : 0;
  const windX = Math.sin(windToRad) * (weather.windSpeedMs + gust);
  const windZ = -Math.cos(windToRad) * (weather.windSpeedMs + gust);
  const windY = weather.turbulence > 0
    ? Math.sin(state.flightTimeSec * 2.3 + state.z * 0.006) * weather.turbulence * 0.85
    : 0;

  // Air-relative velocity in world frame
  const vAirWorldX = state.vx - windX;
  const vAirWorldY = state.vy - windY;
  const vAirWorldZ = state.vz - windZ;

  // Transform air-relative velocity into aircraft body frame (-Z forward, +X right, +Y up)
  const [vbX, vbY, vbZ] = quatInvRotateVec(
    state.qx, state.qy, state.qz, state.qw,
    vAirWorldX, vAirWorldY, vAirWorldZ
  );

  const tasMs = Math.hypot(vbX, vbY, vbZ);
  const forwardSpeed = Math.max(0, -vbZ); // positive when moving nose-first
  const qDyn = 0.5 * rho * tasMs * tasMs; // dynamic pressure (Pa)

  // Indicated airspeed (scales TAS by sqrt(rho / rho0))
  const iasMs = tasMs * Math.sqrt(rho / RHO_SEA_LEVEL);

  // Angle of attack (positive when nose above velocity vector)
  const aoaRad = forwardSpeed > 1.0 ? Math.atan2(-vbY, forwardSpeed) : 0;
  // Sideslip angle (positive when relative wind hits right side)
  const betaRad = forwardSpeed > 1.0 ? Math.atan2(vbX, forwardSpeed) : 0;

  // 3. Aerodynamic Lift & Drag (VTOL helicopter rotor vs fixed-wing airfoil)
  const terrainY = groundHeightAt(state.x, state.z);
  const aglM = Math.max(0, state.y - spec.gearHeightM - terrainY);
  const spoilersOn = Boolean(controls.spoilers);
  const hydraulicsDegraded = Boolean(faults?.hydraulics);
  const rudderJammed = Boolean(faults?.rudder_jam);
  const hydFactor = hydraulicsDegraded ? 0.42 : 1.0;
  const trimInput = Math.max(-1, Math.min(1, controls.trimPitch ?? 0));

  let cl = 0;
  let stalled = false;
  let liftMag = 0;
  let ax = 0;
  let ay = 0;
  let az = 0;

  if (spec.isHelicopter) {
    // Helicopter Collective + Cyclic Rotor Dynamics (hover equilibrium around 56% collective)
    const groundEffectRatio = Math.max(0, 1 - aglM / (spec.wingSpanM * 1.15));
    const densityFactor = Math.max(0.45, Math.pow(rho / RHO_SEA_LEVEL, 0.72));
    const collectiveRatio = engineOn
      ? Math.min(1.42, (state.engineRpm / 0.56) * (1 + groundEffectRatio * 0.14) * densityFactor)
      : 0;
    const rotorThrust = spec.massKg * GRAVITY * collectiveRatio;
    const verticalRotorDamp = -vAirWorldY * (engineOn ? 460 : 720);
    const fbYRotor = rotorThrust + verticalRotorDamp;
    const dragK = 10.5 + (spoilersOn ? 22 : 0);
    const dragBx = -vbX * dragK * Math.max(1, tasMs * 0.06);
    const dragBy = -vbY * 72;
    const dragBz = -vbZ * (dragK * 0.58) * Math.max(1, tasMs * 0.05);
    const [fwX, fwY, fwZ] = quatRotateVec(
      state.qx, state.qy, state.qz, state.qw,
      dragBx, fbYRotor + dragBy, dragBz
    );
    liftMag = rotorThrust;
    ax = fwX / spec.massKg;
    ay = fwY / spec.massKg - GRAVITY;
    az = fwZ / spec.massKg;

    // Helicopter cyclic pitch/roll + tail rotor yaw + gentle hover SAS self-leveling
    const curAngles = computeEulerAngles(state.qx, state.qy, state.qz, state.qw);
    const curPitchRad = curAngles.pitchDeg * DEG_TO_RAD;
    const curRollRad = curAngles.rollDeg * DEG_TO_RAD;
    const cycScale = (state.onGround ? 0.35 : 1.0) * hydFactor;

    const pitchMoment =
      ((controls.pitch + trimInput * 0.35) * spec.pitchAuthority * cycScale -
        curPitchRad * 1.35 -
        state.wx * spec.pitchDamp) *
      spec.ixx;

    const rollMoment =
      (-controls.roll * spec.rollAuthority * cycScale -
        curRollRad * 1.55 -
        state.wz * spec.rollDamp) *
      spec.izz;

    // Tail rotor works at 0 kt hover as well as forward cruise
    const effectiveYaw = Math.max(-1, Math.min(1, controls.yaw + (rudderJammed ? 0.34 : 0)));
    const yawCtrlScale = (engineOn ? 1.0 : 0.35) * hydFactor;
    const yawMoment =
      (-effectiveYaw * spec.yawAuthority * yawCtrlScale - state.wy * spec.yawDamp) * spec.iyy;

    state.wx += (pitchMoment / spec.ixx) * dt;
    state.wy += (yawMoment / spec.iyy) * dt;
    state.wz += (rollMoment / spec.izz) * dt;
  } else {
    const liftRes = computeLiftCoefficient(aoaRad, controls.flaps, spec);
    cl = liftRes.cl;
    stalled = liftRes.stalled;

    // Ground effect: noticeable cushion when within 1 wingspan of ground (spoiled if airbrakes deployed)
    const groundEffectRatio = spoilersOn ? 0 : Math.max(0, 1 - aglM / (spec.wingSpanM * 1.1));
    const liftBoost = (1 + groundEffectRatio * 0.16) * (spoilersOn ? 0.82 : 1.0);
    const inducedReduction = 1 - groundEffectRatio * 0.25;

    liftMag = qDyn * spec.wingAreaM2 * cl * liftBoost;

    const cdInduced = ((cl * cl) / (Math.PI * spec.oswaldEfficiency * spec.aspectRatio)) * inducedReduction;
    const cdTotal =
      spec.cd0 +
      controls.flaps * spec.flapCdBonus +
      (controls.gearDown ? spec.gearCdBonus : 0) +
      (spoilersOn ? 0.085 : 0) +
      cdInduced +
      (stalled ? 0.35 * Math.sin(Math.abs(aoaRad)) : 0);

    const dragMag = qDyn * spec.wingAreaM2 * cdTotal;

    const speedYZ = Math.hypot(vbY, vbZ);
    let liftBodyY = 0;
    let liftBodyZ = 0;
    if (forwardSpeed > 0.5 && speedYZ > 0.5) {
      liftBodyY = liftMag * (-vbZ / speedYZ);
      liftBodyZ = liftMag * (vbY / speedYZ);
    }
    let dragBx = 0;
    let dragBy = 0;
    let dragBz = 0;
    if (tasMs > 0.2) {
      dragBx = -dragMag * (vbX / tasMs);
      dragBy = -dragMag * (vbY / tasMs);
      dragBz = -dragMag * (vbZ / tasMs);
    }

    const densityThrustFactor = Math.pow(rho / RHO_SEA_LEVEL, spec.propellerDriven ? 0.85 : 0.7);
    const speedThrustFactor = spec.propellerDriven
      ? Math.max(0.32, 1 - 0.42 * (forwardSpeed / spec.refSpeedMs))
      : 1 - 0.12 * Math.max(0, (forwardSpeed / spec.refSpeedMs) - 0.5);
    const reverseActive = Boolean(controls.reverseThrust) && engineOn && (state.onGround || forwardSpeed < spec.refSpeedMs * 0.9);
    let thrustMag = engineOn
      ? spec.maxThrustN * state.engineRpm * densityThrustFactor * speedThrustFactor
      : 0;
    if (reverseActive) {
      const revEffort = Math.max(0.35, state.engineRpm);
      thrustMag = forwardSpeed > 1.2 ? -spec.maxThrustN * 0.48 * revEffort * densityThrustFactor : 0;
    }

    const sideForceBx = -qDyn * spec.wingAreaM2 * 0.55 * betaRad;

    const fbX = dragBx + sideForceBx;
    const fbY = dragBy + liftBodyY;
    const fbZ = dragBz + liftBodyZ - thrustMag;

    const [fwX, fwY, fwZ] = quatRotateVec(state.qx, state.qy, state.qz, state.qw, fbX, fbY, fbZ);

    ax = fwX / spec.massKg;
    ay = fwY / spec.massKg - GRAVITY;
    az = fwZ / spec.massKg;

    // 4. Angular moments (body frame: wx=pitch+, wy=yaw_left+, wz=roll_left+)
    const ctrlScale = Math.min(1.6, Math.max(0.18, qDyn / 1100)) * hydFactor;
    const pitchMoment =
      (controls.pitch + trimInput * 0.36) * spec.pitchAuthority * ctrlScale * spec.ixx -
      aoaRad * 0.48 * Math.min(1.6, Math.max(0.18, qDyn / 1100)) * spec.ixx -
      state.wx * spec.pitchDamp * (0.45 + ctrlScale * 0.75) * spec.ixx;

    const groundRollFactor = state.onGround && controls.gearDown ? 0.06 : 1;
    const rollMoment =
      (-controls.roll * spec.rollAuthority * ctrlScale * groundRollFactor -
        state.wz * spec.rollDamp * (0.45 + ctrlScale * 0.75)) *
      spec.izz;

    const [, rightY] = quatRotateVec(state.qx, state.qy, state.qz, state.qw, 1, 0, 0);
    const bankTurnRate = Math.max(-1, Math.min(1, rightY)) * (forwardSpeed > 18 ? 0.28 : 0);
    const effectiveYaw = Math.max(-1, Math.min(1, controls.yaw + (rudderJammed ? 0.34 : 0)));
    const yawMoment =
      (-effectiveYaw * spec.yawAuthority * ctrlScale - betaRad * 0.65 * Math.min(1.6, Math.max(0.18, qDyn / 1100)) + bankTurnRate) * spec.iyy -
      state.wy * spec.yawDamp * (0.45 + ctrlScale * 0.75) * spec.iyy;

    state.wx += (pitchMoment / spec.ixx) * dt;
    state.wy += (yawMoment / spec.iyy) * dt;
    state.wz += (rollMoment / spec.izz) * dt;
  }

  // Clamp extreme angular rates
  state.wx = Math.max(-2.6, Math.min(2.6, state.wx));
  state.wy = Math.max(-1.8, Math.min(1.8, state.wy));
  state.wz = Math.max(-3.6, Math.min(3.6, state.wz));

  // Integrate world velocity & position
  state.vx += ax * dt;
  state.vy += ay * dt;
  state.vz += az * dt;

  // Ground/Runway/Water contact & landing gear physics
  const overWater = terrainY <= WATER_LEVEL_Y + 0.5;
  const surfaceHeight = overWater ? WATER_LEVEL_Y : terrainY;
  const effectiveGearDown = spec.isHelicopter ? true : controls.gearDown;
  const baseRest = surfaceHeight + (overWater ? 0.65 : effectiveGearDown ? spec.gearHeightM : 0.75);
  const restHeight = state.waterExtinguished ? Math.max(WATER_LEVEL_Y + 0.65, baseRest) : baseRest;
  const nextY = state.y + state.vy * dt;

  if (nextY <= restHeight) {
    const impactVs = Math.max(0, -state.vy);
    const wasAirborne = !state.onGround;
    const onRunway = isOnRunway(state.x, state.z);
    const onApron = isOnAirportApron(state.x, state.z);
    const slope = terrainSlopeAt(state.x, state.z);
    const horizSpeed = Math.hypot(state.vx, state.vz);

    // High-speed terrain / mountain wall impact check (even when flight path is shallow/level)
    if (!onRunway && !onApron) {
      if (wasAirborne && !overWater && slope > 0.22 && horizSpeed > (spec.isHelicopter ? 18 : 14)) {
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = 'Kollision mit Bergwand / steilem Gelände';
        state.touchdownVsMs = Math.max(impactVs, horizSpeed * slope);
        state.touchdownSpeedKt = iasMs * MS_TO_KT;
        state.touchdownOnRunway = false;
        state.touchdownGForce = Math.max(4.5, Math.min(8.0, horizSpeed * 0.14));
        state.y = restHeight;
        state.vx *= 0.15;
        state.vy = 0;
        state.vz *= 0.15;
        return;
      }
      if (!wasAirborne && slope > 0.26 && horizSpeed > 32) {
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = 'Von Piste abgekommen – Geländekollision';
        state.touchdownSpeedKt = iasMs * MS_TO_KT;
        state.y = restHeight;
        state.vx *= 0.15;
        state.vy = 0;
        state.vz *= 0.15;
        return;
      }
      if (wasAirborne && !overWater && !spec.isHelicopter && horizSpeed > 32 && terrainY > 18) {
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = 'Bodenaufprall außerhalb des Flughafens';
        state.touchdownVsMs = impactVs;
        state.touchdownSpeedKt = iasMs * MS_TO_KT;
        state.y = restHeight;
        state.vx *= 0.15;
        state.vy = 0;
        state.vz *= 0.15;
        return;
      }
    }

    if (
      wasAirborne &&
      (impactVs > 1.0 || (overWater && (state.onFire || !spec.amphibious)) || state.pitchDeg < -20)
    ) {
      const landedAp = findAirportUnderPoint(state.x, state.z) ?? findNearestAirport(state.x, state.z).airport;
      const localTouch = worldToRunwayLocal(state.x, state.z, landedAp);
      const halfLen = landedAp.lengthM / 2;
      const fwdDot =
        Math.sin(state.headingDeg * DEG_TO_RAD) * Math.sin(landedAp.headingDeg * DEG_TO_RAD) +
        Math.cos(state.headingDeg * DEG_TO_RAD) * Math.cos(landedAp.headingDeg * DEG_TO_RAD);
      const fromPrimary = fwdDot >= 0;

      state.touchdownVsMs = impactVs;
      state.touchdownSpeedKt = iasMs * MS_TO_KT;
      state.touchdownCenterlineOffsetM = localTouch.cross;
      state.touchdownDistFromThresholdM = Math.max(
        0,
        fromPrimary ? localTouch.along - (-halfLen + 22) : (halfLen - 22) - localTouch.along
      );
      state.touchdownOnRunway = onRunway;
      state.touchdownGForce = Math.max(1.0, Math.min(8.0, 1.0 + impactVs * 0.24));
      state.landedAirportId = landedAp.id;

      if (overWater) {
        // Amphibious floatplane (e.g. DHC-2 Alpen-Beaver) lands & floats safely on water within safe sink rate!
        if (spec.amphibious && impactVs < spec.crashVsMs) {
          if (state.onFire) {
            state.onFire = false;
            state.fireCountdownSec = 0;
            state.waterExtinguished = true;
            state.score += 1500;
          } else {
            state.score += impactVs <= 2.2 ? 950 : 650;
          }
          state.landedSafely = true;
          state.landingGrade = impactVs <= 2.2 ? 'Perfekt' : impactVs <= 4.0 ? 'Sanft' : 'Hart';
          state.y = WATER_LEVEL_Y + 0.68;
          state.vy = 0;
          state.vx *= 0.72;
          state.vz *= 0.72;
          state.onGround = true;
          return;
        }
        // Emergency water landing (Notwasserung) saves burning aircraft if reasonably controlled!
        if (state.onFire && impactVs < spec.crashVsMs + 2.2) {
          state.onFire = false;
          state.fireCountdownSec = 0;
          state.waterExtinguished = true;
          state.landedSafely = true;
          state.landingGrade = impactVs <= 2.4 ? 'Perfekt' : 'Sanft';
          state.score += 1500;
          state.y = WATER_LEVEL_Y + 0.65;
          state.vy = 0;
          state.vx *= 0.55;
          state.vz *= 0.55;
          state.onGround = true;
          return;
        }
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = 'Wasserlandung außerhalb der Piste';
        state.y = WATER_LEVEL_Y + 0.6;
        state.vx *= 0.2;
        state.vy = 0;
        state.vz *= 0.2;
        return;
      }
      if (!effectiveGearDown && impactVs > 2.2) {
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = 'Bauchlandung ohne ausgefahrenes Fahrwerk';
        state.y = restHeight;
        state.vy = 0;
        return;
      }
      if (state.pitchDeg < -22 && horizSpeed > 22) {
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = 'Steiler Bodenaufprall';
        state.y = restHeight;
        state.vy = 0;
        return;
      }
      if (impactVs >= spec.crashVsMs) {
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = `Zu harte Landung (${Math.round(impactVs * MS_TO_FPM)} fpm)`;
        state.y = restHeight;
        state.vy = 0;
        return;
      }
      // Progressive partial system damage on marginal hard landings instead of instant crash
      if (impactVs > spec.maxSafeVsMs * 1.15) {
        state.lastDamageFault =
          impactVs > spec.crashVsMs * 0.85
            ? 'gear_jam'
            : impactVs > spec.maxSafeVsMs * 1.45
              ? 'hydraulics'
              : 'brake_damage';
      }
      // Precision aviation landing score (based on vertical speed, runway & centerline accuracy)
      const vsBonus = Math.max(0, Math.round(500 - impactVs * 65));
      const clBonus = onRunway ? Math.max(0, Math.round(300 - Math.abs(localTouch.cross) * 12)) : 0;
      const rwyBonus = onRunway ? 200 : spec.isHelicopter && slope <= 0.25 ? 160 : 0;
      if (impactVs <= 1.8 && (onRunway || spec.isHelicopter) && Math.abs(localTouch.cross) <= 8) {
        state.landingGrade = 'Perfekt';
      } else if (impactVs <= 3.6 && (onRunway || spec.isHelicopter)) {
        state.landingGrade = 'Sanft';
      } else {
        state.landingGrade = 'Hart';
      }
      state.score = vsBonus + clBonus + rwyBonus;
      state.landedSafely = true;
    }

    state.y = restHeight;
    if (state.vy < 0) state.vy = 0;
    state.onGround = true;

    // Ground/Water roll friction, wheel brakes (weakened on brake_damage) & parking brake
    const groundSpeed = Math.hypot(state.vx, state.vz);
    const muRoll = overWater ? 0.032 : spec.isHelicopter ? 0.22 : onRunway ? 0.018 : 0.075;
    const brakeScale = overWater ? 0.25 : faults?.brake_damage ? 0.22 : 1.0;
    const parkingOn = Boolean(controls.parkingBrake) && !overWater;
    const decel =
      muRoll * GRAVITY +
      (controls.brakes ? spec.brakeDecelMs2 * brakeScale : 0) +
      (parkingOn ? spec.brakeDecelMs2 * 1.45 * brakeScale : 0);
    if (parkingOn && !faults?.brake_damage && groundSpeed < 3.5 && (!engineOn || controls.throttle < 0.72)) {
      state.vx = 0;
      state.vz = 0;
    } else if (groundSpeed > 0.05) {
      const nextSpeed = Math.max(0, groundSpeed - decel * dt);
      const scale = nextSpeed / groundSpeed;
      state.vx *= scale;
      state.vz *= scale;
    } else if (controls.throttle < 0.05 || !engineOn) {
      state.vx = 0;
      state.vz = 0;
    }

    // Align nose-wheel steering & stabilize roll on ground
    const [fx, , fz] = quatRotateVec(state.qx, state.qy, state.qz, state.qw, 0, 0, -1);
    const curYaw = Math.atan2(-fx, -fz);
    const steerRate = spec.isHelicopter
      ? controls.yaw * 0.9
      : controls.yaw * (groundSpeed > 2 ? 0.9 : 0.25) * Math.min(1, groundSpeed / 12);
    const [eulerInfo] = [computeEulerAngles(state.qx, state.qy, state.qz, state.qw)];

    // Smoothly keep wings level when rolling on gear (wz > 0 rolls left wing down, i.e. lowers rollDeg)
    state.wz += (eulerInfo.rollDeg * DEG_TO_RAD * 18 - state.wz * 10) * dt;
    state.wz = Math.max(-1.2, Math.min(1.2, state.wz));
    // Clear landed flag as soon as pilot opens throttle for Touch-and-Go / another takeoff
    if (state.landedSafely && controls.throttle > 0.45) {
      state.landedSafely = false;
      state.landingGrade = null;
    }
    // Allow nose-up pitch rotation above 22 m/s (liftoff rotation)
    const minPitchRad = spec.isHelicopter ? -0.18 : -0.02;
    const curPitchRad = eulerInfo.pitchDeg * DEG_TO_RAD;
    if (curPitchRad < minPitchRad) {
      state.wx = Math.max(state.wx, (minPitchRad - curPitchRad) * 4);
    } else if (!spec.isHelicopter && forwardSpeed < 22 && curPitchRad > 0.04) {
      state.wx += (-curPitchRad * 6 - state.wx * 4) * dt;
    }
    if (steerRate !== 0) {
      state.wy = -steerRate;
    } else {
      state.wy *= 0.85;
    }

    // Suppress lateral skidding on tires / skids
    if (!spec.isHelicopter) {
      const [newRightX, , newRightZ] = quatRotateVec(state.qx, state.qy, state.qz, state.qw, 1, 0, 0);
      const latSpeed = state.vx * newRightX + state.vz * newRightZ;
      const grip = Math.min(1, 6 * dt);
      state.vx -= newRightX * latSpeed * grip;
      state.vz -= newRightZ * latSpeed * grip;
    }
    void curYaw;
  } else {
    if (state.onGround && (iasMs > 18 || (spec.isHelicopter && state.y > restHeight + 1.0))) {
      if (!state.takeoffRecorded) {
        state.takeoffRecorded = true;
        state.liftoffSpeedKt = iasMs * MS_TO_KT;
      }
      state.landedSafely = false;
      state.landingGrade = null;
    }
    state.onGround = false;
    state.y = nextY;
  }

  // Integrate X / Z position and verify 3D obstacle & post-step mountain terrain collisions
  state.x += state.vx * dt;
  state.z += state.vz * dt;

  if (!state.onGround && !isOnRunway(state.x, state.z) && !isOnAirportApron(state.x, state.z)) {
    const newTerrainY = groundHeightAt(state.x, state.z);
    const newOverWater = newTerrainY <= WATER_LEVEL_Y + 0.5;
    const newRest = (newOverWater ? WATER_LEVEL_Y : newTerrainY) + (spec.isHelicopter ? spec.gearHeightM : 1.0);
    if (state.y <= newRest) {
      const horizSpd = Math.hypot(state.vx, state.vz);
      const newSlope = terrainSlopeAt(state.x, state.z);
      if (!newOverWater && newSlope > 0.18 && horizSpd > (spec.isHelicopter ? 16 : 12)) {
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = 'Kollision mit Bergwand / steilem Gelände';
        state.touchdownVsMs = Math.max(Math.abs(state.vy), horizSpd * newSlope);
        state.touchdownSpeedKt = iasMs * MS_TO_KT;
        state.touchdownOnRunway = false;
        state.touchdownGForce = Math.max(4.5, Math.min(8.0, horizSpd * 0.14));
        state.y = newRest;
        state.vx *= 0.15;
        state.vy = 0;
        state.vz *= 0.15;
        return;
      }
      if (!newOverWater && !spec.isHelicopter && horizSpd > 30 && newTerrainY > 18) {
        state.crashed = true;
        state.landingGrade = 'Bruchlandung';
        state.crashReason = 'Bodenaufprall außerhalb des Flughafens';
        state.touchdownVsMs = Math.abs(state.vy);
        state.touchdownSpeedKt = iasMs * MS_TO_KT;
        state.y = newRest;
        state.vx *= 0.15;
        state.vy = 0;
        state.vz *= 0.15;
        return;
      }
    }
  }

  const hitObstacle = findObstacleCollision(
    { x: prevX, y: prevY, z: prevZ },
    { x: state.x, y: state.y, z: state.z },
    Math.max(2.2, spec.wingSpanM * 0.28),
    1.35
  );
  if (hitObstacle) {
    state.crashed = true;
    state.landingGrade = 'Bruchlandung';
    state.crashReason = hitObstacle.reason;
    state.touchdownSpeedKt = iasMs * MS_TO_KT;
    state.touchdownVsMs = Math.abs(state.vy);
    state.touchdownOnRunway = false;
    state.touchdownGForce = Math.max(4.5, Math.min(9.0, 2.0 + Math.hypot(state.vx, state.vy, state.vz) * 0.14));
    state.vx *= 0.15;
    state.vy = 0;
    state.vz *= 0.15;
    return;
  }

  // Integrate orientation quaternion
  const [nqx, nqy, nqz, nqw] = quatIntegrate(
    state.qx, state.qy, state.qz, state.qw,
    state.wx, state.wy, state.wz,
    dt
  );
  state.qx = nqx;
  state.qy = nqy;
  state.qz = nqz;
  state.qw = nqw;

  // Soft boundary turnback warning far out (13.5 km covering all 4 Alpine airports)
  const radFromOrigin = Math.hypot(state.x, state.z);
  if (radFromOrigin > 13500) {
    const pull = (radFromOrigin - 13500) * 0.02;
    state.vx -= (state.x / radFromOrigin) * pull * dt;
    state.vz -= (state.z / radFromOrigin) * pull * dt;
  }

  // Update derived aviation telemetry
  const { headingDeg, pitchDeg, rollDeg } = computeEulerAngles(state.qx, state.qy, state.qz, state.qw);
  const groundSpeedMs = Math.hypot(state.vx, state.vz);
  const altitudeM = Math.max(0, state.y - spec.gearHeightM);

  const pitotIced = Boolean(faults?.pitot_icing) && !controls.pitotHeat;
  state.iasMs = iasMs;
  if (!pitotIced) {
    state.iasKt = iasMs * MS_TO_KT;
  }
  state.tasMs = tasMs;
  state.groundSpeedKt = groundSpeedMs * MS_TO_KT;
  state.altitudeM = altitudeM;
  state.altitudeFt = (altitudeM + BASE_ELEVATION_M) * M_TO_FT;
  state.aglM = aglM;
  state.verticalSpeedMs = state.vy;
  state.verticalSpeedFpm = state.vy * MS_TO_FPM;
  state.headingDeg = headingDeg;
  state.pitchDeg = pitchDeg;
  state.rollDeg = rollDeg;
  state.aoaDeg = aoaRad * RAD_TO_DEG;
  state.stall = !spec.isHelicopter && stalled && !state.onGround && forwardSpeed > 10;
  state.stallWarning =
    !spec.isHelicopter &&
    !state.onGround &&
    forwardSpeed > 12 &&
    (stalled || aoaRad > (spec.stallAngleRad - controls.flaps * 0.025) * 0.82);

  // Instantaneous load factor (G) perpendicular to relative airflow
  state.gForce = state.onGround ? 1.0 : Math.max(-4, Math.min(9, liftMag / (spec.massKg * GRAVITY)));
  state.mach = tasMs / speedOfSoundAt(altMsl);

  // Stats accumulation
  state.flightTimeSec += dt;
  if (altitudeM > state.maxAltitudeM) state.maxAltitudeM = altitudeM;
  if (state.iasKt > state.maxSpeedKt) state.maxSpeedKt = state.iasKt;
  state.distanceM += Math.hypot(state.x - prevX, state.z - prevZ);
}

/**
 * Technical malfunctions can only be repaired on the ground, never mid-air.
 */
export function canRepairFaults(onGround: boolean): boolean {
  return onGround;
}

/**
 * Refueling and full ground maintenance requires being stopped/slow on ground.
 */
export function canRefuelAndService(onGround: boolean, groundSpeedKt: number): boolean {
  return onGround && groundSpeedKt < 12;
}


