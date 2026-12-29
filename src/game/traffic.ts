import type {
  AircraftId,
  AircraftSpec,
  AirportId,
  AiTrafficAircraft,
  AutopilotMode,
  AutopilotTargets,
  FlightControls,
  FlightState,
  IlsGuidance,
  PapiLight,
  PoliceUnitState,
  SabotageAction,
} from './types';
import {
  AIRPORTS,
  bearingDistanceToAirport,
  findNearestAirport,
  runwayLocalToWorld,
  worldToRunwayLocal,
} from './airports';
import { groundHeightAt } from './terrain';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const M_TO_NM = 1 / 1852;

/**
 * Compute real-time ILS Localizer / Glideslope deviations and 4-light ICAO PAPI indications
 * relative to the targeted or nearest Alpine airport and active runway end.
 */
export function computeIlsGuidance(
  x: number,
  altitudeM: number,
  z: number,
  headingDeg: number,
  targetAirportId?: AirportId | null
): IlsGuidance {
  const ap = targetAirportId ? AIRPORTS[targetAirportId] : findNearestAirport(x, z).airport;
  const local = worldToRunwayLocal(x, z, ap);

  // Pick primary vs secondary runway end closest to current heading
  const primaryDiff = Math.abs(normalizeAngleDeg(ap.headingDeg - headingDeg));
  const isPrimary = primaryDiff <= 90;
  const activeRunway = isPrimary ? ap.runwayPrimary : ap.runwaySecondary;
  const targetHeadingDeg = isPrimary ? ap.headingDeg : (ap.headingDeg + 180) % 360;

  const halfLen = ap.lengthM / 2;
  const thresholdAlong = isPrimary ? -halfLen + 22 : halfLen - 22;
  const aimOffset = Math.min(220, ap.lengthM * 0.14);
  const aimAlong = isPrimary ? -halfLen + aimOffset : halfLen - aimOffset;
  const aimWorld = runwayLocalToWorld(aimAlong, 0, ap);

  // Signed distance along approach path before aiming point (positive = still approaching)
  const alongToAim = isPrimary ? aimAlong - local.along : local.along - aimAlong;
  const alongToThresh = isPrimary ? thresholdAlong - local.along : local.along - thresholdAlong;
  const horizToAim = Math.max(40, Math.abs(alongToAim));

  // Elevation angle to aiming point (degrees) relative to airport deck elevation
  const altAboveRwy = Math.max(0, altitudeM - ap.elevationY);
  const glideslopeDeg = Math.atan2(altAboveRwy, horizToAim) * RAD_TO_DEG;

  // Standard 3.0° glidepath (±0.7° full scale = ±2 dots)
  const glideslopeDevDots = Math.max(-2, Math.min(2, (glideslopeDeg - 3.0) / 0.35));

  // Lateral offset relative to centerline (positive = right of runway centerline from pilot view)
  const localizerOffsetM = isPrimary ? local.cross : -local.cross;
  const fullScaleLat = Math.max(60, Math.min(480, horizToAim * 0.095));
  const localizerDevDots = Math.max(-2, Math.min(2, (localizerOffsetM / fullScaleLat) * 2));

  // ICAO Annex 14 PAPI switching angles (2 red + 2 white = on 3.0° slope)
  const papi: [PapiLight, PapiLight, PapiLight, PapiLight] = [
    glideslopeDeg >= 3.5 ? 'white' : 'red',
    glideslopeDeg >= 3.17 ? 'white' : 'red',
    glideslopeDeg >= 2.83 ? 'white' : 'red',
    glideslopeDeg >= 2.5 ? 'white' : 'red',
  ];

  const { distanceM: distToAirportM, bearingDeg } = bearingDistanceToAirport(x, z, ap);
  const distM =
    alongToThresh > 0
      ? alongToThresh
      : Math.abs(local.along) > halfLen + 250
        ? distToAirportM
        : 0;

  return {
    airportId: ap.id,
    airportName: ap.city,
    activeRunway,
    targetHeadingDeg,
    runwayElevationY: ap.elevationY,
    aimX: aimWorld.x,
    aimZ: aimWorld.z,
    distToThresholdM: distM,
    distToThresholdNm: distM * M_TO_NM,
    bearingDeg,
    glideslopeDeg,
    glideslopeDevDots,
    localizerOffsetM,
    localizerDevDots,
    papi,
  };
}

export interface FollowTarget {
  x: number;
  y: number;
  z: number;
  iasKt: number;
  headingDeg?: number;
  vx?: number;
  vy?: number;
  vz?: number;
}

/**
 * Compute smooth, realistic AI Autopilot / Tactical Flight Director control outputs
 * supporting 'ils' (3° Autoland), 'hold' (altitude & heading cruise),
 * 'follow' (formation), and 'ram' (3D Proportional-Navigation Kollider-Autopilot).
 */
export function computeAutopilotControls(
  state: FlightState,
  spec: AircraftSpec,
  ils: IlsGuidance,
  mode: AutopilotMode = 'ils',
  followTarget?: FollowTarget | null,
  apTargets?: AutopilotTargets | null
): Partial<FlightControls> {
  if (spec.isHelicopter) {
    return computeHelicopterAutopilot(state, ils, mode, followTarget, apTargets);
  }

  const approachSpeedKt =
    spec.id === 'alpenjet'
      ? 132
      : spec.id === 'airliner'
        ? 118
        : spec.id === 'extra330'
          ? 78
          : 66;
  const cruiseSpeedKt =
    spec.id === 'alpenjet'
      ? 210
      : spec.id === 'airliner'
        ? 185
        : spec.id === 'extra330'
          ? 105
          : 88;

  // RAM / KOLLIDER MODE: 3D Intercept + Proportional Navigation + Cornering Speed Control
  if (mode === 'ram' && followTarget && !state.onGround) {
    // 1. Safe climb-out immediately after liftoff before hard maneuvering
    if (state.aglM < 26 && state.verticalSpeedMs < 4.5) {
      const targetHdgRad = ((followTarget.headingDeg ?? state.headingDeg) * DEG_TO_RAD);
      void targetHdgRad;
      const climbPitch = Math.max(-0.2, Math.min(0.65, (9.5 - state.pitchDeg) * 0.1));
      const levelRoll = Math.max(-0.4, Math.min(0.4, -state.rollDeg * 0.06));
      return {
        pitch: climbPitch,
        roll: levelRoll,
        yaw: 0,
        throttle: 1.0,
        flaps: state.iasMs < 34 ? 0.5 : 0,
        gearDown: false,
        brakes: false,
      };
    }

    const ownSpdMs = Math.max(30, Math.hypot(state.vx, state.vy, state.vz) || state.iasMs);
    const targetSpdMs = Math.max(18, followTarget.iasKt / 1.943844);
    const targetHdgRad = (followTarget.headingDeg ?? state.headingDeg) * DEG_TO_RAD;
    const tvx = followTarget.vx ?? Math.sin(targetHdgRad) * targetSpdMs;
    const tvy = followTarget.vy ?? 0;
    const tvz = followTarget.vz ?? -Math.cos(targetHdgRad) * targetSpdMs;

    const rx = followTarget.x - state.x;
    const ry = followTarget.y - state.y;
    const rz = followTarget.z - state.z;
    const dist3D = Math.hypot(rx, ry, rz);

    // 2. Solve 3D collision-triangle intercept time t: |r + vT*t|^2 = (pursuitSpd * t)^2
    const pursuitSpd =
      dist3D < 600
        ? ownSpdMs
        : Math.max(ownSpdMs, spec.id === 'alpenjet' ? 98 : spec.id === 'extra330' ? 58 : 48);
    const vT2 = tvx * tvx + tvy * tvy + tvz * tvz;
    const rDotVt = rx * tvx + ry * tvy + rz * tvz;
    const r2 = rx * rx + ry * ry + rz * rz;
    const qa = vT2 - pursuitSpd * pursuitSpd;
    const qb = 2 * rDotVt;
    const qc = r2;

    let leadSec: number | null = null;
    if (Math.abs(qa) < 1e-3) {
      if (qb < -1e-3) {
        const t = -qc / qb;
        if (t > 0) leadSec = t;
      }
    } else {
      const disc = qb * qb - 4 * qa * qc;
      if (disc >= 0) {
        const sqrtD = Math.sqrt(disc);
        const t1 = (-qb - sqrtD) / (2 * qa);
        const t2 = (-qb + sqrtD) / (2 * qa);
        const posTimes = [t1, t2].filter((t) => t > 0.02);
        if (posTimes.length > 0) {
          leadSec = Math.min(...posTimes);
        }
      }
    }

    // Continuous collision-triangle lead + turn-arc lag compensation (converges to 0 as dist3D -> 0)
    const maxLead = dist3D > 550 ? 15.0 : 8.5;
    const fallbackLead = Math.min(6.0, Math.max(0.08, (dist3D / (ownSpdMs + 28)) * 0.85));
    const baseLead = leadSec !== null ? Math.min(maxLead, leadSec) : fallbackLead;
    const dxRaw = followTarget.x + tvx * baseLead - state.x;
    const dzRaw = followTarget.z + tvz * baseLead - state.z;
    let rawAimHdg = Math.atan2(dxRaw, -dzRaw) * RAD_TO_DEG;
    if (rawAimHdg < 0) rawAimHdg += 360;
    const rawTurnErrDeg = Math.abs(normalizeAngleDeg(rawAimHdg - state.headingDeg));
    const turnArcScale = dist3D > 55 ? Math.min(1.38, 1 + rawTurnErrDeg / 110) : 1.0;
    const effLead = Math.min(maxLead, baseLead * turnArcScale);

    const aimX = followTarget.x + tvx * effLead;
    const aimZ = followTarget.z + tvz * effLead;

    // Desired horizontal bearing to predicted intercept point
    const dx = aimX - state.x;
    const dz = aimZ - state.z;
    let baseHdg = Math.atan2(dx, -dz) * RAD_TO_DEG;
    if (baseHdg < 0) baseHdg += 360;
    const baseErr = normalizeAngleDeg(baseHdg - state.headingDeg);

    // 3. Proportional Navigation (PN) lateral LOS-rate bias to kill cross-track drift
    const relVx = tvx - state.vx;
    const relVz = tvz - state.vz;
    const horizSq = Math.max(900, rx * rx + rz * rz);
    const losYawRateRad = (rx * relVz - rz * relVx) / horizSq;
    const pnBlend = Math.max(0, 1 - Math.abs(baseErr) / 75);
    const pnYawBiasDeg =
      dist3D < 1500
        ? Math.max(-32, Math.min(32, losYawRateRad * RAD_TO_DEG * 3.4)) * pnBlend
        : 0;
    const hdgErr = normalizeAngleDeg(baseErr + pnYawBiasDeg);

    // 4. Forward terrain clearance lookahead clamped to target range (avoid false pull-ups from mountains behind target)
    const ownHdgRad = state.headingDeg * DEG_TO_RAD;
    const fwdX = Math.sin(ownHdgRad);
    const fwdZ = -Math.cos(ownHdgRad);
    const look1 = Math.min(120, Math.max(40, dist3D * 0.4));
    const look2 = Math.min(280, Math.max(80, dist3D * 0.85));
    const maxTerrainAhead = Math.max(
      groundHeightAt(aimX, aimZ),
      groundHeightAt(state.x + fwdX * look1, state.z + fwdZ * look1),
      groundHeightAt(state.x + fwdX * look2, state.z + fwdZ * look2)
    );
    const minSafeAlt = maxTerrainAhead + (dist3D < 240 ? 6 : 24);
    const rawAimY = followTarget.y + tvy * effLead;
    const aimY = Math.max(minSafeAlt, rawAimY);

    // 5. Spiral-proof bank & terrain-lookahead GPWS recovery envelope
    const aheadClearanceM = state.altitudeM - maxTerrainAhead;
    const timeToTerrainSec =
      state.verticalSpeedMs < -2 ? state.aglM / Math.max(1, -state.verticalSpeedMs) : 99;
    const inTerminalCone = dist3D < 360;
    const gpwsPullUp =
      state.aglM < (inTerminalCone ? 24 : 56) ||
      timeToTerrainSec < (inTerminalCone ? 3.5 : 5.4) ||
      (aheadClearanceM < (inTerminalCone ? 16 : 36) && state.verticalSpeedMs < 1);

    const absErr = Math.abs(hdgErr);
    const closeGainScale = dist3D < 220 ? 2.65 : 2.1;
    // Dynamically limit bank during wide low-energy reversals or dangerous low-AGL sink
    const sinkPenaltyDeg =
      (absErr > 65 && state.verticalSpeedMs < -4.5) || (state.aglM < 75 && state.verticalSpeedMs < -8.0)
        ? Math.min(26, (-state.verticalSpeedMs - 4.5) * 2.2)
        : 0;
    const baseMaxBankDeg = absErr > 75 && state.iasKt < (spec.id === 'alpenjet' ? 165 : 95) ? 40 : 54;
    const maxBankDeg = gpwsPullUp ? 10 : Math.max(24, baseMaxBankDeg - sinkPenaltyDeg);
    const desiredBank = Math.max(-maxBankDeg, Math.min(maxBankDeg, hdgErr * closeGainScale));
    const roll = Math.max(-0.98, Math.min(0.98, (desiredBank - state.rollDeg) * 0.095));

    // Coordinated rudder assist (tightens high-G terminal intercept turn cleanly)
    const yaw =
      state.iasMs > 20 && absErr > 1.5
        ? Math.max(-0.68, Math.min(0.68, hdgErr * 0.028))
        : 0;

    // 6. Bank-aware vertical speed & AoA-protected pitch control (keep full turn lift up to 86% stall AoA)
    const tGoVert = Math.max(0.5, Math.min(3.2, dist3D / Math.max(30, ownSpdMs)));
    const altErr = aimY - state.altitudeM;
    const closeTerminal = dist3D < 260 && state.aglM > 28;
    const maxSafeSink = gpwsPullUp
      ? 7.0
      : !closeTerminal && absErr > 75
        ? -2.0
        : -Math.max(6.5, Math.min(20, (state.aglM - 18) * 0.24));
    const targetVs = gpwsPullUp
      ? Math.max(8.5, Math.min(18, (minSafeAlt + 48 - state.altitudeM) * 0.35))
      : Math.max(maxSafeSink, Math.min(18, altErr / tGoVert));

    const bankRad = Math.abs(state.rollDeg) * DEG_TO_RAD;
    const bankBackpressureDeg = (1 / Math.max(0.54, Math.cos(bankRad)) - 1) * 6.5;
    const gammaTargetDeg = Math.atan2(targetVs, Math.max(25, ownSpdMs)) * RAD_TO_DEG;
    const trimDeg = gammaTargetDeg + (targetVs >= -0.5 ? 2.0 + bankBackpressureDeg : 0.8 + bankBackpressureDeg * 0.4);
    const minPitchLim = gpwsPullUp ? 5 : state.aglM > 55 ? -24 : -15;
    const desiredPitch = Math.max(
      minPitchLim,
      Math.min(22, trimDeg + (targetVs - state.verticalSpeedMs) * 1.45)
    );

    let pitch = Math.max(-0.88, Math.min(0.92, (desiredPitch - state.pitchDeg) * 0.16));

    // Direct physical AoA limiter: keep wing below stall angle while preserving high-G turn lift
    const stallDeg = spec.stallAngleRad * RAD_TO_DEG;
    const maxSafeAoaDeg = gpwsPullUp ? stallDeg * 0.92 : stallDeg * 0.86;
    if (state.aoaDeg > maxSafeAoaDeg) {
      const excessAoa = state.aoaDeg - maxSafeAoaDeg;
      pitch = Math.min(pitch, -Math.min(0.55, excessAoa * 0.12));
    }

    // 7. Constant-velocity intercept speed control: steady speed preserves collision-triangle geometry; slow only in sharp (>25°) turns
    let throttle = 1.0;
    const flaps = 0;
    const cornerSpeedKt = spec.id === 'alpenjet' ? 155 : spec.id === 'extra330' ? 90 : 76;
    const sprintCapKt = spec.id === 'alpenjet' ? 205 : spec.id === 'extra330' ? 112 : 94;
    const turnSpeedCapKt = absErr > 25 ? cornerSpeedKt : sprintCapKt;
    if (!gpwsPullUp && state.iasKt > turnSpeedCapKt) {
      throttle = Math.max(0.32, 1.0 - (state.iasKt - turnSpeedCapKt) * 0.035);
    }

    return { pitch, roll, yaw, throttle, flaps, gearDown: false, brakes: false };
  }

  // FOLLOW MODE: Intercept / fly formation slightly behind target aircraft
  if (mode === 'follow' && followTarget && !state.onGround) {
    const dx = followTarget.x - state.x;
    const dz = followTarget.z - state.z;
    const dist = Math.hypot(dx, dz);
    let desiredHdg = Math.atan2(dx, -dz) * RAD_TO_DEG;
    if (desiredHdg < 0) desiredHdg += 360;
    const hdgErr = normalizeAngleDeg(desiredHdg - state.headingDeg);
    const desiredBank = Math.max(-32, Math.min(32, hdgErr * 1.1));
    const roll = Math.max(-0.75, Math.min(0.75, (desiredBank - state.rollDeg) * 0.042));

    const targetAlt = Math.max(85, followTarget.y + 8);
    const altErr = targetAlt - state.altitudeM;
    const targetVs = Math.max(-7, Math.min(7, altErr * 0.14));
    const desiredPitch = Math.max(-7, Math.min(14, 2.2 + (targetVs - state.verticalSpeedMs) * 1.1));
    const pitch = Math.max(-0.6, Math.min(0.7, (desiredPitch - state.pitchDeg) * 0.08));

    const targetSpeed = Math.max(
      approachSpeedKt,
      Math.min(cruiseSpeedKt * 1.18, followTarget.iasKt + (dist > 320 ? 30 : dist < 90 ? -15 : 0))
    );
    const throttle = Math.max(0.1, Math.min(1.0, 0.55 + (targetSpeed - state.iasKt) * 0.025));
    return { pitch, roll, yaw: 0, throttle, flaps: 0, gearDown: false, brakes: false };
  }

  // HOLD MODE: Technical MCP/FCU Heading, Altitude & Speed Hold (defaults to wings-level 300m cruise)
  if (mode === 'hold' && !state.onGround) {
    const desiredBank = apTargets
      ? Math.max(-28, Math.min(28, normalizeAngleDeg(apTargets.headingDeg - state.headingDeg) * 1.1))
      : 0;
    const roll = Math.max(-0.65, Math.min(0.65, (desiredBank - state.rollDeg) * 0.045));
    const safeAltTarget = apTargets
      ? Math.max(groundHeightAt(state.x, state.z) + 45, apTargets.altitudeM)
      : 300;
    const altErr = safeAltTarget - state.altitudeM;
    const targetVs = Math.max(-6.5, Math.min(7.5, altErr * 0.09));
    const desiredPitch = Math.max(-6, Math.min(12, 2.4 + (targetVs - state.verticalSpeedMs) * 1.1));
    const pitch = Math.max(-0.55, Math.min(0.6, (desiredPitch - state.pitchDeg) * 0.075));
    const targetSpdKt = apTargets ? apTargets.speedKt : cruiseSpeedKt;
    const throttle = Math.max(0.08, Math.min(1.0, 0.52 + (targetSpdKt - state.iasKt) * 0.022));
    return { pitch, roll, yaw: 0, throttle, flaps: 0, gearDown: false, brakes: false };
  }

  // On runway takeoff roll: full throttle, track centerline, rotate cleanly at Vr
  if (state.onGround) {
    if (state.landedSafely && mode === 'ils') {
      return {
        throttle: 0,
        pitch: 0,
        roll: 0,
        yaw: 0,
        brakes: true,
        flaps: 0,
        gearDown: true,
      };
    }
    const vrMs = spec.id === 'alpenjet' ? 58 : spec.id === 'airliner' ? 52 : 30;
    const hdgErr = normalizeAngleDeg(ils.targetHeadingDeg - state.headingDeg);
    return {
      throttle: 1.0,
      flaps: 0.5,
      gearDown: true,
      brakes: false,
      yaw: Math.max(-0.5, Math.min(0.5, hdgErr * 0.04)),
      pitch: state.iasMs > vrMs ? Math.max(-0.15, Math.min(0.45, (9.5 - state.pitchDeg) * 0.08)) : 0,
      roll: 0,
    };
  }

  // Airborne ILS Approach / Landing Flare guidance (works for any selected or nearest airport)
  const targetRunwayHdg = ils.targetHeadingDeg;
  const distToThresh = ils.distToThresholdM;
  const distToAim = Math.hypot(ils.aimX - state.x, ils.aimZ - state.z);
  const hdgAlignErr = Math.abs(normalizeAngleDeg(targetRunwayHdg - state.headingDeg));
  const isCloseFinal = distToThresh < 3200 && distToAim < 3500 && hdgAlignErr < 65;

  let desiredHdg: number;
  if (isCloseFinal || distToThresh < 2800) {
    // Intercept angle corrects lateral localizer offset smoothly (max ±28° intercept)
    const interceptDeg = Math.max(-28, Math.min(28, -ils.localizerOffsetM * 0.14));
    desiredHdg = targetRunwayHdg + interceptDeg;
  } else {
    // En-route / approach intercept toward extended centerline entry 2.4 km before runway aim point
    const rwyRad = targetRunwayHdg * DEG_TO_RAD;
    const entryX = ils.aimX - Math.sin(rwyRad) * 2400;
    const entryZ = ils.aimZ + Math.cos(rwyRad) * 2400;
    let toEntry = Math.atan2(entryX - state.x, -(entryZ - state.z)) * RAD_TO_DEG;
    if (toEntry < 0) toEntry += 360;
    desiredHdg = Math.hypot(entryX - state.x, entryZ - state.z) > 450 ? toEntry : targetRunwayHdg;
  }
  const hdgErr = normalizeAngleDeg(desiredHdg - state.headingDeg);

  // Desired bank angle (capped at 22° for passenger-smooth flying)
  const desiredBank = Math.max(-22, Math.min(22, hdgErr * 0.85));
  const rollErr = desiredBank - state.rollDeg;
  const roll = Math.max(-0.65, Math.min(0.65, rollErr * 0.038));

  // Glideslope & Flare pitch guidance
  let desiredPitch: number;
  let targetSpeedKt: number;
  let flaps: number;
  let gearDown: boolean;

  if (state.aglM < 13 && isCloseFinal) {
    // Smooth touchdown flare!
    desiredPitch = 4.2;
    targetSpeedKt = approachSpeedKt - 8;
    flaps = 1.0;
    gearDown = true;
  } else if (isCloseFinal) {
    const horiz = Math.max(80, distToAim);
    const targetAltM = ils.runwayElevationY + horiz * Math.tan(3.0 * DEG_TO_RAD);
    const altErr = targetAltM - state.altitudeM;
    const targetVsMs = Math.max(-6.5, Math.min(4.5, altErr * 0.14 - 3.2));
    const vsErr = targetVsMs - state.verticalSpeedMs;
    desiredPitch = Math.max(-5.5, Math.min(11, 2.5 + vsErr * 1.15));
    targetSpeedKt = approachSpeedKt;
    flaps = distToThresh < 1800 ? 1.0 : 0.5;
    gearDown = true;
  } else {
    // Stabilized en-route / valley cruise above terrain & target runway elevation
    const safeAlt = Math.max(groundHeightAt(state.x, state.z) + 90, ils.runwayElevationY + 260);
    const altErr = safeAlt - state.altitudeM;
    const targetVsMs = Math.max(-5, Math.min(6, altErr * 0.08));
    desiredPitch = Math.max(-4, Math.min(11, 3.0 + (targetVsMs - state.verticalSpeedMs) * 1.0));
    targetSpeedKt = cruiseSpeedKt;
    flaps = 0;
    gearDown = state.aglM < 45;
  }

  const pitchErr = desiredPitch - state.pitchDeg;
  const pitch = Math.max(-0.55, Math.min(0.65, pitchErr * 0.075));

  // Auto-throttle speed hold
  const speedErr = targetSpeedKt - state.iasKt;
  const baseThrottle = state.aglM < 12 && isCloseFinal ? 0.08 : 0.52;
  const throttle = Math.max(0.04, Math.min(1.0, baseThrottle + speedErr * 0.022));

  return {
    pitch,
    roll,
    yaw: 0,
    throttle,
    flaps,
    gearDown,
    brakes: false,
  };
}

function computeHelicopterAutopilot(
  state: FlightState,
  ils: IlsGuidance,
  mode: AutopilotMode,
  followTarget?: FollowTarget | null,
  apTargets?: AutopilotTargets | null
): Partial<FlightControls> {
  let desiredHdg = state.headingDeg;
  let targetAltM = ils.runwayElevationY + 180;
  let targetSpeedKt = 75;

  if (mode === 'ram' && followTarget) {
    const dx = followTarget.x - state.x;
    const dz = followTarget.z - state.z;
    const dist = Math.hypot(dx, dz);
    desiredHdg = Math.atan2(dx, -dz) * RAD_TO_DEG;
    if (desiredHdg < 0) desiredHdg += 360;
    const terrainAhead = groundHeightAt(followTarget.x, followTarget.z);
    targetAltM = Math.max(terrainAhead + 18, followTarget.y);
    targetSpeedKt = dist > 260 ? 128 : 96;
  } else if (mode === 'follow' && followTarget) {
    const dx = followTarget.x - state.x;
    const dz = followTarget.z - state.z;
    const dist = Math.hypot(dx, dz);
    desiredHdg = Math.atan2(dx, -dz) * RAD_TO_DEG;
    if (desiredHdg < 0) desiredHdg += 360;
    targetAltM = Math.max(groundHeightAt(state.x, state.z) + 35, followTarget.y + 8);
    targetSpeedKt = Math.max(20, Math.min(125, followTarget.iasKt + (dist > 250 ? 25 : dist < 70 ? -15 : 0)));
  } else if (mode === 'hold') {
    desiredHdg = apTargets ? apTargets.headingDeg : state.headingDeg;
    targetAltM = apTargets
      ? Math.max(groundHeightAt(state.x, state.z) + 30, apTargets.altitudeM)
      : ils.runwayElevationY + 220;
    targetSpeedKt = apTargets ? Math.max(0, Math.min(130, apTargets.speedKt)) : 75;
  } else {
    // ILS / VTOL approach & touchdown
    if (state.onGround && state.landedSafely) {
      return { throttle: 0.12, pitch: 0, roll: 0, yaw: 0, brakes: true, flaps: 0, gearDown: true };
    }
    const distToAim = Math.hypot(ils.aimX - state.x, ils.aimZ - state.z);
    let toAim = Math.atan2(ils.aimX - state.x, -(ils.aimZ - state.z)) * RAD_TO_DEG;
    if (toAim < 0) toAim += 360;
    desiredHdg = distToAim > 140 ? toAim : ils.targetHeadingDeg;
    if (state.onGround) {
      // Vertical takeoff climb first
      return { throttle: 0.92, pitch: 0, roll: 0, yaw: 0, brakes: false, flaps: 0, gearDown: true };
    }
    if (distToAim < 180) {
      targetAltM = ils.runwayElevationY + Math.max(0, (distToAim / 180) * 18);
      targetSpeedKt = Math.max(6, Math.min(35, distToAim * 0.2));
    } else if (distToAim < 1400) {
      targetAltM = ils.runwayElevationY + Math.max(22, distToAim * Math.tan(4.0 * DEG_TO_RAD));
      targetSpeedKt = Math.max(35, Math.min(75, distToAim * 0.065));
    } else {
      targetAltM = Math.max(groundHeightAt(state.x, state.z) + 75, ils.runwayElevationY + 190);
      targetSpeedKt = 92;
    }
  }

  const hdgErr = normalizeAngleDeg(desiredHdg - state.headingDeg);
  const altErr = targetAltM - state.altitudeM;
  const targetVs = Math.max(-5.5, Math.min(8.5, altErr * 0.16));
  const throttle = Math.max(0.24, Math.min(1.0, 0.56 + (targetVs - state.verticalSpeedMs) * 0.068));

  const desiredPitchDeg = Math.max(-16, Math.min(10, -(targetSpeedKt - state.iasKt) * 0.34));
  const pitch = Math.max(-0.72, Math.min(0.72, (desiredPitchDeg - state.pitchDeg) * 0.08));

  const desiredBank = state.iasKt > 28 ? Math.max(-26, Math.min(26, hdgErr * 0.72)) : 0;
  const roll = Math.max(-0.65, Math.min(0.65, (desiredBank - state.rollDeg) * 0.055));
  const yaw = Math.max(-0.85, Math.min(0.85, hdgErr * 0.032));

  return { pitch, roll, yaw, throttle, flaps: 0, gearDown: true, brakes: false };
}

function normalizeAngleDeg(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a;
}

interface TrafficBlueprint {
  id: string;
  callsign: string;
  aircraft: AircraftId;
  color: string;
  speedMs: number;
  startT: number;
  waypoints: Array<{ x: number; y: number; z: number; phase: AiTrafficAircraft['phase'] }>;
}

/** Authentic Innsbruck (LOWI) valley traffic patterns for live AI air traffic. */
const TRAFFIC_BLUEPRINTS: TrafficBlueprint[] = [
  {
    id: 'ai-oe-kia',
    callsign: 'OE-KIA',
    aircraft: 'cessna172',
    color: '#38bdf8',
    speedMs: 42,
    startT: 0.62,
    waypoints: [
      { x: -920, y: 2, z: 0, phase: 'START' },
      { x: 180, y: 2, z: 0, phase: 'START' },
      { x: 1550, y: 120, z: 0, phase: 'STEIGFLUG' },
      { x: 2450, y: 240, z: -560, phase: 'QUERANFLUG' },
      { x: 1100, y: 290, z: -980, phase: 'GEGENANFLUG' },
      { x: -1650, y: 290, z: -980, phase: 'GEGENANFLUG' },
      { x: -2950, y: 210, z: -480, phase: 'QUERANFLUG' },
      { x: -2750, y: 112, z: 0, phase: 'ENDANFLUG' },
      { x: -1450, y: 38, z: 0, phase: 'ENDANFLUG' },
    ],
  },
  {
    id: 'ai-aua-902',
    callsign: 'AUA-902',
    aircraft: 'alpenjet',
    color: '#fb7185',
    speedMs: 84,
    startT: 0.14,
    waypoints: [
      { x: -1600, y: 65, z: 0, phase: 'ENDANFLUG' },
      { x: 0, y: 12, z: 0, phase: 'START' },
      { x: 2400, y: 240, z: -650, phase: 'STEIGFLUG' },
      { x: 5600, y: 290, z: -2100, phase: 'GEGENANFLUG' },
      { x: 6800, y: 18, z: -2600, phase: 'ENDANFLUG' },
      { x: 8100, y: 240, z: -3100, phase: 'STEIGFLUG' },
      { x: 6200, y: 460, z: -600, phase: 'QUERANFLUG' },
      { x: 1800, y: 420, z: 980, phase: 'GEGENANFLUG' },
      { x: -3400, y: 260, z: 260, phase: 'QUERANFLUG' },
    ],
  },
  {
    id: 'ai-dlh-418',
    callsign: 'DLH-418',
    aircraft: 'extra330',
    color: '#34d399',
    speedMs: 54,
    startT: 0.42,
    waypoints: [
      { x: 2800, y: 210, z: 320, phase: 'GEGENANFLUG' },
      { x: 1100, y: 260, z: 820, phase: 'GEGENANFLUG' },
      { x: -1400, y: 280, z: 840, phase: 'GEGENANFLUG' },
      { x: -2650, y: 195, z: 380, phase: 'QUERANFLUG' },
      { x: -2450, y: 98, z: 0, phase: 'ENDANFLUG' },
      { x: -900, y: 12, z: 0, phase: 'ENDANFLUG' },
      { x: 1150, y: 115, z: 0, phase: 'STEIGFLUG' },
      { x: 2650, y: 205, z: 60, phase: 'STEIGFLUG' },
    ],
  },
  {
    id: 'ai-oe-med',
    callsign: 'OE-MED',
    aircraft: 'cessna172',
    color: '#f59e0b',
    speedMs: 50,
    startT: 0.65,
    waypoints: [
      { x: 520, y: 20, z: 0, phase: 'START' },
      { x: 2800, y: 260, z: 1850, phase: 'STEIGFLUG' },
      { x: 4900, y: 280, z: 4200, phase: 'ENDANFLUG' },
      { x: 5600, y: 78, z: 4800, phase: 'ENDANFLUG' },
      { x: 6900, y: 240, z: 5800, phase: 'STEIGFLUG' },
      { x: 4200, y: 420, z: 2400, phase: 'GEGENANFLUG' },
      { x: 1100, y: 310, z: -850, phase: 'QUERANFLUG' },
      { x: -1850, y: 180, z: 0, phase: 'ENDANFLUG' },
    ],
  },
  {
    id: 'ai-viper-1',
    callsign: 'VIPER-1',
    aircraft: 'alpenjet',
    color: '#a855f7',
    speedMs: 92,
    startT: 0.25,
    waypoints: [
      { x: -6400, y: 75, z: -3200, phase: 'START' },
      { x: -3900, y: 340, z: -2100, phase: 'STEIGFLUG' },
      { x: 0, y: 480, z: -1200, phase: 'GEGENANFLUG' },
      { x: 4800, y: 460, z: -600, phase: 'QUERANFLUG' },
      { x: 1200, y: 410, z: 1350, phase: 'GEGENANFLUG' },
      { x: -4200, y: 340, z: 420, phase: 'QUERANFLUG' },
      { x: -7700, y: 220, z: -2700, phase: 'ENDANFLUG' },
    ],
  },
];

// Active sabotage perturbation state per AI aircraft ID
export interface AiSabotageState {
  action: SabotageAction;
  startedAtSec: number;
  expiresAtSec: number;
}

const aiSabotageMap = new Map<string, AiSabotageState>();

export function applyAiSabotage(
  aiId: string,
  action: SabotageAction,
  simTimeSec: number,
  durationSec = 9
): boolean {
  if (!TRAFFIC_BLUEPRINTS.some((b) => b.id === aiId)) return false;
  aiSabotageMap.set(aiId, {
    action,
    startedAtSec: simTimeSec,
    expiresAtSec: simTimeSec + durationSec,
  });
  return true;
}

export function getAiSabotageState(aiId: string, simTimeSec: number): AiSabotageState | null {
  const s = aiSabotageMap.get(aiId);
  if (!s) return null;
  if (simTimeSec >= s.expiresAtSec) {
    aiSabotageMap.delete(aiId);
    return null;
  }
  return s;
}

export function clearAllAiSabotage(): void {
  aiSabotageMap.clear();
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleCircuit(bp: TrafficBlueprint, uRaw: number): {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  turnRate: number;
  phase: AiTrafficAircraft['phase'];
} {
  const pts = bp.waypoints;
  const n = pts.length;
  const sampleAt = (uIn: number) => {
    const u = ((uIn % 1) + 1) % 1;
    const f = u * n;
    const i1 = Math.floor(f) % n;
    const t = f - Math.floor(f);
    const i0 = (i1 - 1 + n) % n;
    const i2 = (i1 + 1) % n;
    const i3 = (i1 + 2) % n;
    const x = catmullRom(pts[i0].x, pts[i1].x, pts[i2].x, pts[i3].x, t);
    const yRaw = catmullRom(pts[i0].y, pts[i1].y, pts[i2].y, pts[i3].y, t);
    const z = catmullRom(pts[i0].z, pts[i1].z, pts[i2].z, pts[i3].z, t);
    const terrain = groundHeightAt(x, z);
    const y = Math.max(terrain + 2, yRaw);
    return { x, y, z, phase: pts[i1].phase };
  };

  const pPrev = sampleAt(uRaw - 0.008);
  const p = sampleAt(uRaw);
  const pNext = sampleAt(uRaw + 0.008);
  const pAhead = sampleAt(uRaw + 0.016);

  const tx = pNext.x - pPrev.x;
  const ty = pNext.y - pPrev.y;
  const tz = pNext.z - pPrev.z;

  const h1 = Math.atan2(p.x - pPrev.x, -(p.z - pPrev.z));
  const h2 = Math.atan2(pAhead.x - pNext.x, -(pAhead.z - pNext.z));
  let dh = h2 - h1;
  while (dh > Math.PI) dh -= Math.PI * 2;
  while (dh < -Math.PI) dh += Math.PI * 2;

  return { x: p.x, y: p.y, z: p.z, tx, ty, tz, turnRate: dh, phase: p.phase };
}

function eulerYXZToQuat(yaw: number, pitch: number, roll: number): [number, number, number, number] {
  const cy = Math.cos(yaw * 0.5);
  const sy = Math.sin(yaw * 0.5);
  const cp = Math.cos(pitch * 0.5);
  const sp = Math.sin(pitch * 0.5);
  const cr = Math.cos(roll * 0.5);
  const sr = Math.sin(roll * 0.5);

  // Rotation order: yaw (Y), pitch (X), roll (Z) for nose along -Z
  const x = cy * sp * cr + sy * cp * sr;
  const y = sy * cp * cr - cy * sp * sr;
  const z = cy * cp * sr - sy * sp * cr;
  const w = cy * cp * cr + sy * sp * sr;
  const len = Math.hypot(x, y, z, w) || 1;
  return [x / len, y / len, z / len, w / len];
}

export function createInitialAiTraffic(): AiTrafficAircraft[] {
  return updateAiTraffic(0);
}

/** Deterministic AI air traffic circuit state at elapsed simulation time (seconds). */
export function updateAiTraffic(simTimeSec: number): AiTrafficAircraft[] {
  return TRAFFIC_BLUEPRINTS.map((bp) => {
    const loopDurationSec = (11500 / bp.speedMs);
    const u = bp.startT + simTimeSec / loopDurationSec;
    const s = sampleCircuit(bp, u);

    const sab = getAiSabotageState(bp.id, simTimeSec);
    let offsetY = 0;
    let offsetZ = 0;
    let extraBank = 0;
    let speedScale = 1.0;

    if (sab) {
      const elapsed = simTimeSec - sab.startedAtSec;
      const dur = Math.max(0.1, sab.expiresAtSec - sab.startedAtSec);
      const env = Math.sin(Math.min(1, elapsed / dur) * Math.PI); // smooth in/out envelope
      if (sab.action === 'emp') {
        extraBank = Math.sin(elapsed * 5.2) * 0.62 * env;
        offsetY = -28 * env + Math.sin(elapsed * 3.1) * 14 * env;
      } else if (sab.action === 'crosswind') {
        offsetZ = 140 * env * Math.sin(elapsed * 1.9);
        extraBank = 0.55 * env * Math.cos(elapsed * 2.4);
      } else if (sab.action === 'engine_cut' || sab.action === 'fire') {
        offsetY = -58 * env;
        speedScale = 1 - 0.35 * env;
      } else if (sab.action === 'chaff_smoke') {
        extraBank = Math.sin(elapsed * 3.6) * 0.32 * env;
      } else if (sab.action === 'hydraulics') {
        extraBank = Math.sin(elapsed * 2.4) * 0.45 * env;
        offsetY = -34 * env;
      } else if (sab.action === 'rudder_jam') {
        offsetZ = 95 * env;
        extraBank = 0.38 * env;
      } else if (sab.action === 'electrical') {
        extraBank = Math.sin(elapsed * 4.0) * 0.28 * env;
        speedScale = 1 - 0.15 * env;
      } else if (sab.action === 'pitot_icing') {
        speedScale = 1 - 0.25 * env;
        offsetY = -18 * env;
      } else if (sab.action === 'gear_jam') {
        speedScale = 1 - 0.2 * env;
      }
    }

    const horizLen = Math.hypot(s.tx, s.tz) || 1;
    // Nose points along -Z in local frame: yaw = atan2(-tx, -tz)
    const yaw = Math.atan2(-s.tx, -s.tz);
    const pitch = Math.atan2(s.ty + (sab?.action === 'engine_cut' ? -12 : 0), horizLen);
    // Bank into the turn (clamped ±48° during sabotage)
    const bank = Math.max(-0.85, Math.min(0.85, -s.turnRate * 4.5 + extraBank));
    const [qx, qy, qz, qw] = eulerYXZToQuat(yaw, pitch, bank);

    let headingDeg = Math.atan2(s.tx, -s.tz) * RAD_TO_DEG;
    if (headingDeg < 0) headingDeg += 360;

    const finalZ = s.z + offsetZ;
    const terrainY = groundHeightAt(s.x, finalZ);
    const finalY = Math.max(terrainY + 6, s.y + offsetY);
    const agl = Math.max(0, finalY - terrainY);
    const tangentLen = Math.hypot(s.tx, s.ty, s.tz) || 1;
    const actualSpdMs = bp.speedMs * speedScale;

    return {
      id: bp.id,
      callsign: bp.callsign,
      aircraft: bp.aircraft,
      color: bp.color,
      phase: s.phase,
      x: s.x,
      y: finalY,
      z: finalZ,
      qx,
      qy,
      qz,
      qw,
      headingDeg,
      altitudeM: finalY,
      iasKt: actualSpdMs * 1.943844,
      gearDown: agl < 55 || s.phase === 'START' || s.phase === 'ENDANFLUG',
      vx: (s.tx / tangentLen) * actualSpdMs,
      vy: (s.ty / tangentLen) * actualSpdMs,
      vz: (s.tz / tangentLen) * actualSpdMs,
    };
  });
}

/** Create initial LOWI Polizei-1 aerial patrol / interceptor state. */
export function createInitialPoliceUnit(): PoliceUnitState {
  const [qx, qy, qz, qw] = eulerYXZToQuat(0, 0, 0);
  return {
    id: 'police-1',
    callsign: 'POLIZEI-1',
    mode: 'patrol',
    x: -220,
    y: 220,
    z: -620,
    qx,
    qy,
    qz,
    qw,
    headingDeg: 90,
    iasKt: 112,
    wantedLevel: 0,
    distanceM: 800,
    stunnedUntilSec: 0,
  };
}

/** Knock/stun Police interceptor cleanly (e.g. from Kollisions-Schutz ramming or EMP). */
export function stunPoliceUnit(
  unit: PoliceUnitState,
  simTimeSec: number,
  durationSec = 9
): void {
  unit.mode = 'stunned';
  unit.stunnedUntilSec = simTimeSec + durationSec;
}

/** Advance Police unit 3D patrol or active pursuit intercept toward offending player. */
export function stepPoliceUnit(
  unit: PoliceUnitState,
  player: { x: number; y: number; z: number },
  wantedLevel: number,
  simTimeSec: number,
  dt: number
): void {
  unit.wantedLevel = wantedLevel;
  const isStunned = simTimeSec < unit.stunnedUntilSec;

  let targetX: number;
  let targetY: number;
  let targetZ: number;
  let speedMs: number;
  let extraBank = 0;

  if (isStunned) {
    unit.mode = 'stunned';
    const ang = simTimeSec * 1.6;
    targetX = unit.x + Math.cos(ang) * 180;
    targetZ = unit.z + Math.sin(ang) * 180;
    targetY = Math.max(groundHeightAt(unit.x, unit.z) + 45, unit.y - 12 * dt);
    speedMs = 44;
    extraBank = Math.sin(simTimeSec * 6.5) * 0.72;
  } else if (wantedLevel > 0) {
    unit.mode = 'pursuit';
    targetX = player.x;
    targetZ = player.z;
    targetY = Math.max(groundHeightAt(player.x, player.z) + 14, player.y + 4);
    speedMs = Math.min(115, 78 + wantedLevel * 10);
  } else {
    unit.mode = 'patrol';
    const orbitAng = simTimeSec * 0.14;
    targetX = -220 + Math.cos(orbitAng) * 1150;
    targetZ = -180 + Math.sin(orbitAng) * 760;
    targetY = 230;
    speedMs = 56;
  }

  const dx = targetX - unit.x;
  const dy = targetY - unit.y;
  const dz = targetZ - unit.z;
  const horiz = Math.hypot(dx, dz) || 1;
  const dist3d = Math.hypot(dx, dy, dz);

  const desiredYaw = Math.atan2(-dx, -dz);
  const currentYaw = Math.atan2(-Math.sin((unit.headingDeg * DEG_TO_RAD)), -Math.cos((unit.headingDeg * DEG_TO_RAD)));
  let yawDiff = desiredYaw - currentYaw;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

  const maxTurnRate = unit.mode === 'pursuit' ? 1.15 : 0.45;
  const nextYaw = currentYaw + Math.max(-maxTurnRate * dt, Math.min(maxTurnRate * dt, yawDiff));

  const dirX = -Math.sin(nextYaw);
  const dirZ = -Math.cos(nextYaw);
  const pitch = Math.max(-0.35, Math.min(0.4, Math.atan2(dy, horiz)));

  unit.x += dirX * Math.cos(pitch) * speedMs * dt;
  unit.z += dirZ * Math.cos(pitch) * speedMs * dt;
  const nextY = unit.y + Math.sin(pitch) * speedMs * dt;
  const terrainY = groundHeightAt(unit.x, unit.z);
  unit.y = Math.max(terrainY + 12, nextY);

  let hdg = Math.atan2(dirX, -dirZ) * RAD_TO_DEG;
  if (hdg < 0) hdg += 360;
  unit.headingDeg = hdg;
  unit.iasKt = speedMs * 1.943844;
  unit.distanceM = dist3d;
  unit.vx = dirX * Math.cos(pitch) * speedMs;
  unit.vy = Math.sin(pitch) * speedMs;
  unit.vz = dirZ * Math.cos(pitch) * speedMs;

  const bank = Math.max(-0.85, Math.min(0.85, yawDiff * 0.95 + extraBank));
  const [qx, qy, qz, qw] = eulerYXZToQuat(nextYaw, pitch, bank);
  unit.qx = qx;
  unit.qy = qy;
  unit.qz = qz;
  unit.qw = qw;
}

export interface CollisionCandidate {
  id: string;
  callsign: string;
  x: number;
  y: number;
  z: number;
  isAi: boolean;
  isPolice: boolean;
}

/** Shortest 3D distance from point C to line segment A -> B (prevents high-speed tunneling). */
function distancePointToSegment(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-6) {
    return Math.hypot(cx - bx, cy - by, cz - bz);
  }
  const t = Math.max(0, Math.min(1, ((cx - ax) * abx + (cy - ay) * aby + (cz - az) * abz) / lenSq));
  const px = ax + abx * t;
  const py = ay + aby * t;
  const pz = az + abz * t;
  return Math.hypot(cx - px, cy - py, cz - pz);
}

/** Check whether the player aircraft collides with any nearby opponent within radiusM (swept segment aware). */
export function findNearestCollisionTarget(
  playerPos: { x: number; y: number; z: number },
  candidates: CollisionCandidate[],
  radiusM = 28,
  prevPlayerPos?: { x: number; y: number; z: number }
): CollisionCandidate | null {
  let best: CollisionCandidate | null = null;
  let bestDist = radiusM;
  const ax = prevPlayerPos ? prevPlayerPos.x : playerPos.x;
  const ay = prevPlayerPos ? prevPlayerPos.y : playerPos.y;
  const az = prevPlayerPos ? prevPlayerPos.z : playerPos.z;
  for (const c of candidates) {
    const d = distancePointToSegment(ax, ay, az, playerPos.x, playerPos.y, playerPos.z, c.x, c.y, c.z);
    if (d <= bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

