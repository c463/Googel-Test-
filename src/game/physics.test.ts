import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT_SPECS } from './aircraft';
import {
  airDensityAt,
  buildLandingReport,
  canRefuelAndService,
  canRepairFaults,
  computeLiftCoefficient,
  createInitialFlightState,
  stepFlightPhysics,
} from './physics';
import {
  groundHeightAt,
  isOnRunway,
  nearestWaterLocation,
  RUNWAY_08_AIM_X,
  WATER_LEVEL_Y,
} from './terrain';
import {
  applyAiSabotage,
  clearAllAiSabotage,
  computeAutopilotControls,
  computeIlsGuidance,
  createInitialPoliceUnit,
  findNearestCollisionTarget,
  getAiSabotageState,
  stepPoliceUnit,
  stunPoliceUnit,
  updateAiTraffic,
} from './traffic';
import { AIRPORTS, AIRPORT_LIST, runwayLocalToWorld } from './airports';
import { latLngToWorld, ORIGIN_LAT, ORIGIN_LNG, worldToLatLng } from './geo';
import { WEATHER_PRESETS } from './weather';
import {
  computeMissionReward,
  DEFAULT_WILDFIRE_SITE,
  generateMissionsForAirport,
  isInWaterScoopEnvelope,
  isOverWildfireZone,
} from './missions';
import { SABOTAGE_CATALOG, SABOTAGE_LIST, type FlightControls, type WeatherState } from './types';
import {
  findObstacleCollision,
  getAirportBuildings,
  getAirportTowers,
  getForestTrees,
} from './obstacles';

const CALM_WEATHER: WeatherState = {
  windSpeedMs: 0,
  windDirDeg: 0,
  turbulence: 0,
  temperatureC: 15,
  conditionLabel: 'Klar',
  source: 'preset',
};

const DEFAULT_CONTROLS: FlightControls = {
  pitch: 0,
  roll: 0,
  yaw: 0,
  throttle: 0,
  flaps: 0,
  gearDown: true,
  brakes: false,
};

test('ISA air density decreases monotonically with altitude', () => {
  const rho0 = airDensityAt(0);
  const rho2k = airDensityAt(2000);
  const rho8k = airDensityAt(8000);
  assert.ok(Math.abs(rho0 - 1.225) < 0.01);
  assert.ok(rho2k < rho0);
  assert.ok(rho8k < rho2k);
});

test('lift coefficient rises with AoA and drops past stall angle', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const low = computeLiftCoefficient(0.05, 0, spec);
  const mid = computeLiftCoefficient(0.20, 0, spec);
  const stalled = computeLiftCoefficient(0.45, 0, spec);

  assert.ok(mid.cl > low.cl);
  assert.equal(low.stalled, false);
  assert.equal(stalled.stalled, true);
  assert.ok(stalled.cl < mid.cl);
});

test('flaps increase lift coefficient at equal AoA', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const clean = computeLiftCoefficient(0.08, 0, spec);
  const withFlaps = computeLiftCoefficient(0.08, 1, spec);
  assert.ok(withFlaps.cl > clean.cl + 0.3);
});

test('runway corridor is completely level and surrounded by Alpine mountains', () => {
  assert.equal(isOnRunway(0, 0), true);
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(groundHeightAt(-820, 0), 0);
  assert.equal(groundHeightAt(820, 0), 0);
  assert.equal(isOnRunway(0, 120), false);
  assert.ok(groundHeightAt(0, -3800) > 250, 'Northern peaks should rise significantly');
  assert.ok(groundHeightAt(0, 3800) > 200, 'Southern peaks should rise significantly');
});

test('aircraft accelerates down runway and climbs when rotating with full throttle', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'runway');
  const takeoff: FlightControls = {
    ...DEFAULT_CONTROLS,
    throttle: 1.0,
    flaps: 0.5,
  };

  // Run 18 seconds down runway and climb out at realistic ~9.5 deg pitch attitude
  for (let i = 0; i < 900; i++) {
    takeoff.pitch =
      state.iasMs > 28
        ? Math.max(-0.2, Math.min(0.42, (9.5 - state.pitchDeg) * 0.08))
        : 0;
    stepFlightPhysics(state, takeoff, spec, CALM_WEATHER, 0.02);
  }

  assert.ok(state.x > -520, `Aircraft should travel East (+X), got x=${state.x.toFixed(1)}`);
  assert.ok(state.iasKt > 50, `Expected airspeed > 50 kt, got ${state.iasKt.toFixed(1)}`);
  assert.ok(state.altitudeM > 5, `Expected aircraft to lift off, got alt=${state.altitudeM.toFixed(1)}`);
  assert.equal(state.crashed, false);
});

test('aircraft survives stationary runway idle without crashing or drifting', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'runway');
  for (let i = 0; i < 200; i++) {
    stepFlightPhysics(state, DEFAULT_CONTROLS, spec, CALM_WEATHER, 0.02);
  }
  assert.equal(state.crashed, false);
  assert.equal(state.onGround, true);
  assert.ok(Math.abs(state.altitudeM) < 0.1);
});

test('hard vertical descent triggers crash detection', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'airborne');
  state.x = 0;
  state.z = 0;
  state.vx = 0;
  state.y = spec.gearHeightM + 0.25;
  state.vy = -18;
  stepFlightPhysics(state, DEFAULT_CONTROLS, spec, CALM_WEATHER, 0.04);
  assert.equal(state.crashed, true);
  assert.equal(state.landingGrade, 'Bruchlandung');
});

test('ILS guidance and ICAO PAPI lights match 3.0 degree glideslope', () => {
  const x = -2780;
  const horiz = RUNWAY_08_AIM_X - x;
  const altOnSlope = horiz * Math.tan((3.0 * Math.PI) / 180);

  const onSlope = computeIlsGuidance(x, altOnSlope, 0, 90);
  assert.equal(onSlope.activeRunway, '08');
  assert.deepEqual(onSlope.papi, ['red', 'red', 'white', 'white']);
  assert.ok(Math.abs(onSlope.glideslopeDevDots) < 0.05);
  assert.ok(Math.abs(onSlope.localizerOffsetM) < 1e-6);

  const tooHigh = computeIlsGuidance(x, altOnSlope * 1.5, 45, 90);
  assert.deepEqual(tooHigh.papi, ['white', 'white', 'white', 'white']);
  assert.ok(tooHigh.localizerOffsetM > 0);
  assert.ok(tooHigh.localizerDevDots > 0);

  const tooLow = computeIlsGuidance(x, altOnSlope * 0.5, -45, 90);
  assert.deepEqual(tooLow.papi, ['red', 'red', 'red', 'red']);
  assert.ok(tooLow.localizerOffsetM < 0);
});

test('AI air traffic returns 5 valid aircraft above terrain across full cycle', () => {
  clearAllAiSabotage();
  for (const t of [0, 35, 90, 180]) {
    const traffic = updateAiTraffic(t);
    assert.equal(traffic.length, 5);
    for (const ac of traffic) {
      assert.ok(Number.isFinite(ac.x) && Number.isFinite(ac.y) && Number.isFinite(ac.z));
      const terrain = groundHeightAt(ac.x, ac.z);
      assert.ok(ac.y >= terrain + 1.5, `${ac.callsign} clipped terrain at t=${t}`);
      const qLen = Math.hypot(ac.qx, ac.qy, ac.qz, ac.qw);
      assert.ok(Math.abs(qLen - 1) < 1e-3, `${ac.callsign} quaternion not unit length`);
    }
  }
});

test('AI sabotage perturbs aircraft state and expires cleanly', () => {
  clearAllAiSabotage();
  const base = updateAiTraffic(20).find((a) => a.id === 'ai-oe-kia')!;
  const applied = applyAiSabotage('ai-oe-kia', 'engine_cut', 20, 8);
  assert.equal(applied, true);
  assert.equal(applyAiSabotage('unknown-id', 'emp', 20, 8), false);

  const active = getAiSabotageState('ai-oe-kia', 24);
  assert.ok(active !== null && active.action === 'engine_cut');

  const hit = updateAiTraffic(24).find((a) => a.id === 'ai-oe-kia')!;
  assert.ok(hit.iasKt < base.iasKt, `Expected slowed AI airspeed, got ${hit.iasKt} vs ${base.iasKt}`);

  assert.equal(getAiSabotageState('ai-oe-kia', 30), null);
  clearAllAiSabotage();
});

test('autopilot HOLD and FOLLOW modes steer cleanly toward cruise altitude and target', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'airborne');
  state.onGround = false;
  state.altitudeM = 120;
  state.headingDeg = 90;
  const ils = computeIlsGuidance(state.x, state.altitudeM, state.z, state.headingDeg);

  const hold = computeAutopilotControls(state, spec, ils, 'hold');
  assert.ok((hold.pitch ?? 0) > 0, 'HOLD below 300m should command positive climb pitch');
  assert.equal(hold.gearDown, false);

  const follow = computeAutopilotControls(state, spec, ils, 'follow', {
    x: state.x + 200,
    y: 260,
    z: state.z + 300,
    iasKt: 100,
  });
  assert.ok((follow.roll ?? 0) > 0, 'FOLLOW with target to the right should bank right');
  assert.ok((follow.pitch ?? 0) > 0, 'FOLLOW below target altitude should climb');
});

test('autopilot commands full throttle on runway and gear/flaps on RWY 08 final', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const rwyState = createInitialFlightState(spec, 'runway');
  const rwyIls = computeIlsGuidance(rwyState.x, rwyState.altitudeM, rwyState.z, rwyState.headingDeg);
  const rwyAp = computeAutopilotControls(rwyState, spec, rwyIls);
  assert.equal(rwyAp.throttle, 1.0);
  assert.equal(rwyAp.brakes, false);

  const finalState = createInitialFlightState(spec, 'airborne');
  const finalIls = computeIlsGuidance(finalState.x, finalState.altitudeM, finalState.z, finalState.headingDeg);
  const finalAp = computeAutopilotControls(finalState, spec, finalIls);
  assert.equal(finalAp.gearDown, true);
  assert.ok((finalAp.flaps ?? 0) >= 0.5);
});

test('buildLandingReport grades butterweich runway touchdown and crashes accurately', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const good = createInitialFlightState(spec, 'runway');
  good.landingGrade = 'Perfekt';
  good.touchdownVsMs = 0.65; // ~128 fpm
  good.touchdownSpeedKt = 58;
  good.touchdownCenterlineOffsetM = 2.1;
  good.touchdownDistFromThresholdM = 285;
  good.touchdownOnRunway = true;
  good.touchdownGForce = 1.16;

  const goodReport = buildLandingReport(good);
  assert.equal(goodReport.grade, 'Perfekt');
  assert.equal(goodReport.gradeLabel, 'Butterweich');

  const crash = createInitialFlightState(spec, 'runway');
  crash.crashed = true;
  crash.landingGrade = 'Bruchlandung';
  crash.crashReason = 'Zu harte Landung';
  const crashReport = buildLandingReport(crash);
  assert.equal(crashReport.grade, 'Bruchlandung');
  assert.equal(crashReport.gradeLabel, 'Bruchlandung');
});

test('geo-projection round-trips cleanly around Innsbruck origin', () => {
  const origin = worldToLatLng(0, 0);
  assert.ok(Math.abs(origin.lat - ORIGIN_LAT) < 1e-6);
  assert.ok(Math.abs(origin.lng - ORIGIN_LNG) < 1e-6);

  const world = { x: 1540, z: -2380 };
  const geo = worldToLatLng(world.x, world.z);
  const back = latLngToWorld(geo.lat, geo.lng);
  assert.ok(Math.abs(back.x - world.x) < 0.01);
  assert.ok(Math.abs(back.z - world.z) < 0.01);
});

test('ground roll levels banked wings back to zero without flipping over', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  for (const dir of [-1, 1] as const) {
    const state = createInitialFlightState(spec, 'runway');
    state.vx = 28;
    state.iasMs = 28;
    state.wz = dir * 0.65;
    let maxAbsRoll = 0;
    const ctrl: FlightControls = {
      ...DEFAULT_CONTROLS,
      throttle: 0,
      flaps: 1,
      roll: dir * 0.4,
    };
    for (let i = 0; i < 100; i++) {
      stepFlightPhysics(state, ctrl, spec, CALM_WEATHER, 0.02);
      maxAbsRoll = Math.max(maxAbsRoll, Math.abs(state.rollDeg));
    }
    assert.ok(maxAbsRoll < 18, `Expected roll to stay bounded during rollout, peaked at ${maxAbsRoll.toFixed(1)}°`);
    assert.ok(Math.abs(state.rollDeg) < 3, `Expected wings to level on runway, got ${state.rollDeg.toFixed(1)}°`);
    assert.equal(state.crashed, false);
  }
});

test('aircraft can push throttle and climb normally after landing (Touch-and-Go)', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'runway');
  state.x = -700;
  state.vx = 26;
  state.landedSafely = true;
  state.landingGrade = 'Hart';

  const ctrl: FlightControls = {
    ...DEFAULT_CONTROLS,
    throttle: 1.0,
    flaps: 0.5,
  };
  for (let i = 0; i < 500; i++) {
    ctrl.pitch = state.iasMs > 28 ? Math.max(-0.2, Math.min(0.45, (9.5 - state.pitchDeg) * 0.08)) : 0;
    stepFlightPhysics(state, ctrl, spec, CALM_WEATHER, 0.02);
  }
  assert.equal(state.onGround, false);
  assert.equal(state.landedSafely, false);
  assert.ok(state.altitudeM > 15, `Expected climb after touch-and-go, got alt=${state.altitudeM.toFixed(1)}m`);
  assert.equal(state.crashed, false);
});

test('autopilot RAM (Kollider) intercepts target aggressively at full throttle', () => {
  const spec = AIRCRAFT_SPECS.alpenjet;
  const state = createInitialFlightState(spec, 'airborne');
  state.altitudeM = 220;
  state.y = 220;
  const ils = computeIlsGuidance(state.x, state.altitudeM, state.z, state.headingDeg);
  const ram = computeAutopilotControls(state, spec, ils, 'ram', {
    x: state.x + 400,
    y: 260,
    z: state.z + 320,
    iasKt: 110,
    headingDeg: 90,
  });
  assert.equal(ram.throttle, 1.0);
  assert.equal(ram.gearDown, false);
  assert.ok((ram.roll ?? 0) > 0.25, 'RAM autopilot should bank hard right toward intercept target');
});

test('police unit chases wanted player and enters stunned state on shield knockback', () => {
  const police = createInitialPoliceUnit();
  const startDist = Math.hypot(police.x - 1000, police.z - 500);
  for (let i = 0; i < 60; i++) {
    stepPoliceUnit(police, { x: 1000, y: 240, z: 500 }, 2, i * 0.1, 0.1);
  }
  assert.equal(police.mode, 'pursuit');
  const afterDist = Math.hypot(police.x - 1000, police.z - 500);
  assert.ok(afterDist < startDist, 'Police interceptor should close distance on wanted player');

  stunPoliceUnit(police, 6.0, 9.0);
  stepPoliceUnit(police, { x: 1000, y: 240, z: 500 }, 2, 7.0, 0.1);
  assert.equal(police.mode, 'stunned');
});

test('findNearestCollisionTarget matches aircraft within collision radius', () => {
  const hit = findNearestCollisionTarget(
    { x: 100, y: 200, z: 50 },
    [
      { id: 'far', callsign: 'FAR', x: 300, y: 200, z: 50, isAi: true, isPolice: false },
      { id: 'close', callsign: 'CLOSE', x: 112, y: 204, z: 55, isAi: true, isPolice: false },
    ],
    22
  );
  assert.ok(hit !== null && hit.id === 'close');
});

test('fire on board extinguishes safely on water landing and crashes if timer expires', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const lake = nearestWaterLocation(2500, 500);
  assert.equal(lake.name, 'Inn-See Ost');

  const ditch = createInitialFlightState(spec, 'airborne');
  ditch.x = 2650;
  ditch.z = 520;
  ditch.y = WATER_LEVEL_Y + 0.75;
  ditch.vy = -2.1;
  ditch.onFire = true;
  ditch.fireCountdownSec = 18;
  stepFlightPhysics(ditch, DEFAULT_CONTROLS, spec, CALM_WEATHER, 0.12);
  assert.equal(ditch.crashed, false);
  assert.equal(ditch.onFire, false);
  assert.equal(ditch.waterExtinguished, true);
  assert.equal(ditch.landedSafely, true);

  const burned = createInitialFlightState(spec, 'airborne');
  burned.onFire = true;
  burned.fireCountdownSec = 0.03;
  stepFlightPhysics(burned, DEFAULT_CONTROLS, spec, CALM_WEATHER, 0.05);
  assert.equal(burned.crashed, true);
});

test('closed-loop RAM (Kollider) autopilot intercepts crossing and orbiting AI aircraft cleanly', () => {
  clearAllAiSabotage();
  const spec = AIRCRAFT_SPECS.alpenjet;
  const state = createInitialFlightState(spec, 'airborne');
  state.x = -1200;
  state.y = 260;
  state.altitudeM = 260;
  state.z = 200;
  state.vx = 95;
  state.iasMs = 95;
  state.iasKt = 95 * 1.943844;

  const ctrl: FlightControls = { ...DEFAULT_CONTROLS, throttle: 1, gearDown: false };
  let hit = false;
  let minDist = Infinity;

  // Chase live moving AI traffic OE-KIA over max 45 simulated seconds
  for (let step = 0; step < 2250; step++) {
    const tSec = 35 + step * 0.02;
    const ai = updateAiTraffic(tSec).find((a) => a.id === 'ai-oe-kia')!;
    const ils = computeIlsGuidance(state.x, state.altitudeM, state.z, state.headingDeg);
    const ap = computeAutopilotControls(state, spec, ils, 'ram', {
      x: ai.x,
      y: ai.y,
      z: ai.z,
      iasKt: ai.iasKt,
      headingDeg: ai.headingDeg,
      vx: ai.vx,
      vy: ai.vy,
      vz: ai.vz,
    });
    const smooth = 1 - Math.exp(-15 * 0.02);
    ctrl.pitch += ((ap.pitch ?? 0) - ctrl.pitch) * smooth;
    ctrl.roll += ((ap.roll ?? 0) - ctrl.roll) * smooth;
    ctrl.yaw += ((ap.yaw ?? 0) - ctrl.yaw) * smooth;
    ctrl.throttle += ((ap.throttle ?? 1) - ctrl.throttle) * smooth;
    ctrl.flaps = ap.flaps ?? 0;
    ctrl.gearDown = ap.gearDown ?? false;

    const prevPos = { x: state.x, y: state.y, z: state.z };
    stepFlightPhysics(state, ctrl, spec, CALM_WEATHER, 0.02);
    assert.equal(state.crashed, false, `RAM autopilot crashed into terrain at t=${tSec.toFixed(1)}s`);

    const d = Math.hypot(ai.x - state.x, ai.y - state.y, ai.z - state.z);
    if (d < minDist) minDist = d;
    const collision = findNearestCollisionTarget(
      state,
      [{ id: ai.id, callsign: ai.callsign, x: ai.x, y: ai.y, z: ai.z, isAi: true, isPolice: false }],
      28,
      prevPos
    );
    if (collision) {
      hit = true;
      break;
    }
  }

  assert.ok(hit, `Expected Alpenjet RAM autopilot to hit OE-KIA within 45s (closest dist was ${minDist.toFixed(1)}m)`);
});

test('swept-segment collision check catches fast head-on pass without tunneling', () => {
  const prevPos = { x: 0, y: 200, z: 0 };
  const curPos = { x: 75, y: 200, z: 0 };
  const hit = findNearestCollisionTarget(
    curPos,
    [{ id: 'fast', callsign: 'FAST', x: 38, y: 204, z: 6, isAi: true, isPolice: false }],
    28,
    prevPos
  );
  assert.ok(hit !== null && hit.id === 'fast');
});

test('elevator trim pitches aircraft without stick input', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const trimUp = createInitialFlightState(spec, 'airborne');
  const trimDown = createInitialFlightState(spec, 'airborne');
  for (let i = 0; i < 60; i++) {
    stepFlightPhysics(trimUp, { ...DEFAULT_CONTROLS, throttle: 0.6, trimPitch: 0.8 }, spec, CALM_WEATHER, 0.02);
    stepFlightPhysics(trimDown, { ...DEFAULT_CONTROLS, throttle: 0.6, trimPitch: -0.8 }, spec, CALM_WEATHER, 0.02);
  }
  assert.ok(trimUp.pitchDeg > trimDown.pitchDeg + 3, `Expected trimUp (${trimUp.pitchDeg.toFixed(1)}°) > trimDown (${trimDown.pitchDeg.toFixed(1)}°)`);
});

test('spoilers dump lift and increase drag during descent/flight', () => {
  const spec = AIRCRAFT_SPECS.alpenjet;
  const clean = createInitialFlightState(spec, 'airborne');
  const spoiled = createInitialFlightState(spec, 'airborne');
  for (let i = 0; i < 80; i++) {
    stepFlightPhysics(clean, { ...DEFAULT_CONTROLS, throttle: 0.2, gearDown: false, spoilers: false }, spec, CALM_WEATHER, 0.02);
    stepFlightPhysics(spoiled, { ...DEFAULT_CONTROLS, throttle: 0.2, gearDown: false, spoilers: true }, spec, CALM_WEATHER, 0.02);
  }
  assert.ok(spoiled.iasKt < clean.iasKt - 3, `Expected spoilers to reduce speed (${spoiled.iasKt.toFixed(1)} vs ${clean.iasKt.toFixed(1)} kt)`);
  assert.ok(spoiled.altitudeM < clean.altitudeM, 'Expected spoilers to reduce lift / lower altitude');
});

test('reverse thrust and parking brake decelerate ground roll cleanly', () => {
  const spec = AIRCRAFT_SPECS.alpenjet;
  const idleRoll = createInitialFlightState(spec, 'runway');
  idleRoll.vx = 45;
  idleRoll.iasMs = 45;
  const revRoll = createInitialFlightState(spec, 'runway');
  revRoll.vx = 45;
  revRoll.iasMs = 45;

  for (let i = 0; i < 120; i++) {
    stepFlightPhysics(idleRoll, { ...DEFAULT_CONTROLS, throttle: 0.35, reverseThrust: false, parkingBrake: false }, spec, CALM_WEATHER, 0.02);
    stepFlightPhysics(revRoll, { ...DEFAULT_CONTROLS, throttle: 0.6, reverseThrust: true, parkingBrake: true }, spec, CALM_WEATHER, 0.02);
  }
  assert.ok(revRoll.groundSpeedKt < idleRoll.groundSpeedKt - 18, `Expected reverse+parking brake to slow ground roll (${revRoll.groundSpeedKt.toFixed(1)} vs ${idleRoll.groundSpeedKt.toFixed(1)} kt)`);
});

test('engineMaster cutoff spools RPM down and removes thrust', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'airborne');
  state.engineRpm = 0.85;
  for (let i = 0; i < 80; i++) {
    stepFlightPhysics(state, { ...DEFAULT_CONTROLS, throttle: 1.0, engineMaster: false }, spec, CALM_WEATHER, 0.02);
  }
  assert.ok(state.engineRpm < 0.05, `Expected engineRpm to spool down near 0 when master off, got ${state.engineRpm}`);
});

test('technical autopilot HOLD tracks dialed HDG, ALT and SPD targets', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'airborne');
  state.headingDeg = 90;
  state.altitudeM = 200;
  state.iasKt = 70;
  const ils = computeIlsGuidance(state.x, state.altitudeM, state.z, state.headingDeg);
  const ap = computeAutopilotControls(state, spec, ils, 'hold', null, {
    headingDeg: 180,
    altitudeM: 600,
    speedKt: 110,
  });
  assert.ok((ap.roll ?? 0) > 0.2, 'Expected right bank toward HDG 180 from 090');
  assert.ok((ap.pitch ?? 0) > 0.1, 'Expected climb pitch toward ALT 600m from 200m');
  assert.ok((ap.throttle ?? 0) > 0.8, 'Expected high throttle to accelerate toward 110 kt');
});

test('engine_failure fault cuts engine RPM and thrust despite full throttle', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'airborne');
  state.engineRpm = 0.9;
  for (let i = 0; i < 80; i++) {
    stepFlightPhysics(
      state,
      { ...DEFAULT_CONTROLS, throttle: 1.0, faults: { engine_failure: true } },
      spec,
      CALM_WEATHER,
      0.02
    );
  }
  assert.ok(state.engineRpm < 0.05, `Expected engineRpm to drop near 0 on engine_failure, got ${state.engineRpm}`);
});

test('hydraulics leak reduces roll & pitch control responsiveness', () => {
  const spec = AIRCRAFT_SPECS.extra330;
  const healthy = createInitialFlightState(spec, 'airborne');
  const hydFail = createInitialFlightState(spec, 'airborne');
  for (let i = 0; i < 30; i++) {
    stepFlightPhysics(healthy, { ...DEFAULT_CONTROLS, throttle: 0.7, roll: 0.8 }, spec, CALM_WEATHER, 0.02);
    stepFlightPhysics(
      hydFail,
      { ...DEFAULT_CONTROLS, throttle: 0.7, roll: 0.8, faults: { hydraulics: true } },
      spec,
      CALM_WEATHER,
      0.02
    );
  }
  assert.ok(
    Math.abs(hydFail.rollDeg) < Math.abs(healthy.rollDeg) * 0.65,
    `Expected degraded hydraulics roll (${hydFail.rollDeg.toFixed(1)}°) < healthy (${healthy.rollDeg.toFixed(1)}°)`
  );
});

test('rudder_jam fault pulls heading off course without yaw input', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const jammed = createInitialFlightState(spec, 'airborne');
  const startHdg = jammed.headingDeg;
  for (let i = 0; i < 90; i++) {
    stepFlightPhysics(
      jammed,
      { ...DEFAULT_CONTROLS, throttle: 0.6, yaw: 0, faults: { rudder_jam: true } },
      spec,
      CALM_WEATHER,
      0.02
    );
  }
  assert.ok(Math.abs(jammed.headingDeg - startHdg) > 2.5, `Expected jammed rudder to drift heading, got ${jammed.headingDeg.toFixed(2)}°`);
});

test('pitot_icing freezes reported IAS until pitotHeat melts ice', () => {
  const spec = AIRCRAFT_SPECS.alpenjet;
  const iced = createInitialFlightState(spec, 'airborne');
  const frozenKt = iced.iasKt;
  for (let i = 0; i < 60; i++) {
    stepFlightPhysics(
      iced,
      { ...DEFAULT_CONTROLS, throttle: 1.0, spoilers: false, pitotHeat: false, faults: { pitot_icing: true } },
      spec,
      CALM_WEATHER,
      0.02
    );
  }
  assert.equal(iced.iasKt, frozenKt, 'Pitot icing should freeze indicated iasKt while true speed increases');
  assert.ok(iced.tasMs * 1.943844 > frozenKt + 5, 'True airspeed should continue accelerating under pitot icing');

  stepFlightPhysics(
    iced,
    { ...DEFAULT_CONTROLS, throttle: 1.0, pitotHeat: true, faults: { pitot_icing: true } },
    spec,
    CALM_WEATHER,
    0.02
  );
  assert.ok(iced.iasKt > frozenKt + 3, 'Turning on pitotHeat should immediately unfreeze IAS readout');
});

test('canRepairFaults rejects mid-air repairs and allows repairs only on the ground', () => {
  assert.equal(canRepairFaults(false), false);
  assert.equal(canRepairFaults(true), true);
});

test('technical fault sabotage catalog covers persistent faults and perturbs AI traffic', () => {
  const persistentActions = SABOTAGE_LIST.filter((s) => s.persistentFault);
  assert.deepEqual(
    persistentActions.map((s) => s.persistentFault).sort(),
    ['electrical', 'gear_jam', 'hydraulics', 'pitot_icing', 'rudder_jam']
  );
  assert.equal(SABOTAGE_CATALOG.hydraulics.persistentFault, 'hydraulics');

  clearAllAiSabotage();
  const baseHyd = updateAiTraffic(40).find((a) => a.id === 'ai-oe-kia')!;
  assert.equal(applyAiSabotage('ai-oe-kia', 'hydraulics', 40, 25), true);
  const hitHyd = updateAiTraffic(44).find((a) => a.id === 'ai-oe-kia')!;
  assert.notEqual(hitHyd.y, baseHyd.y, 'Hydraulics sabotage should perturb AI altitude');

  clearAllAiSabotage();
  const baseRud = updateAiTraffic(40).find((a) => a.id === 'ai-oe-kia')!;
  assert.equal(applyAiSabotage('ai-oe-kia', 'rudder_jam', 40, 25), true);
  const hitRud = updateAiTraffic(44).find((a) => a.id === 'ai-oe-kia')!;
  assert.notEqual(hitRud.headingDeg, baseRud.headingDeg, 'Rudder jam sabotage should pull AI heading');
  clearAllAiSabotage();
});

test('all 4 Alpine airports flatten terrain at their elevations and detect rotated runways accurately', () => {
  assert.equal(AIRPORT_LIST.length, 4);
  for (const ap of AIRPORT_LIST) {
    assert.equal(groundHeightAt(ap.x, ap.z), ap.elevationY, `${ap.id} center elevation mismatch`);
    assert.equal(isOnRunway(ap.x, ap.z), true, `${ap.id} center should be on runway`);

    const thr = runwayLocalToWorld(-ap.lengthM / 2 + 40, 0, ap);
    assert.equal(groundHeightAt(thr.x, thr.z), ap.elevationY, `${ap.id} threshold elevation mismatch`);
    assert.equal(isOnRunway(thr.x, thr.z), true, `${ap.id} threshold should be on runway`);

    const side = runwayLocalToWorld(0, ap.widthM / 2 + 30, ap);
    assert.equal(isOnRunway(side.x, side.z), false, `${ap.id} lateral offset should be off-runway`);

    // Both approach & departure ends (1500m beyond threshold) must stay well below a 3° glideslope (~78m above deck)
    const approachPt = runwayLocalToWorld(-ap.lengthM / 2 - 1500, 0, ap);
    const departurePt = runwayLocalToWorld(ap.lengthM / 2 + 1500, 0, ap);
    assert.ok(groundHeightAt(approachPt.x, approachPt.z) <= ap.elevationY + 25, `${ap.id} approach corridor blocked`);
    assert.ok(groundHeightAt(departurePt.x, departurePt.z) <= ap.elevationY + 25, `${ap.id} departure corridor blocked`);
  }
  assert.equal(AIRPORTS.LOIJ.elevationY, 65);
  assert.equal(AIRPORTS.LOIR.elevationY, 45);
});

test('createInitialFlightState spawns accurately on rotated & plateau airports', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  for (const id of ['LOIK', 'LOIJ', 'LOIR'] as const) {
    const ap = AIRPORTS[id];
    const rwy = createInitialFlightState(spec, 'runway', id);
    assert.equal(rwy.landedAirportId, id);
    assert.ok(Math.abs(rwy.headingDeg - ap.headingDeg) < 0.2, `${id} runway heading mismatch`);
    assert.ok(Math.abs(rwy.altitudeM - ap.elevationY) < 0.2, `${id} runway altitude mismatch`);
    assert.equal(isOnRunway(rwy.x, rwy.z), true, `${id} runway spawn should lie on runway`);

    const air = createInitialFlightState(spec, 'airborne', id);
    assert.ok(Math.abs(air.headingDeg - ap.headingDeg) < 0.5, `${id} approach heading mismatch`);
    assert.ok(air.altitudeM > ap.elevationY + 80, `${id} approach should be above plateau`);
  }
});

test('ILS targets explicit destination airport and handles LOIJ 65m plateau glideslope', () => {
  const loij = AIRPORTS.LOIJ;
  const finalPt = runwayLocalToWorld(-loij.lengthM / 2 - 1500, 0, loij);
  const aimOffset = Math.min(220, loij.lengthM * 0.14);
  const horiz = 1500 + aimOffset;
  const altOnSlope = loij.elevationY + horiz * Math.tan((3.0 * Math.PI) / 180);

  const ils = computeIlsGuidance(finalPt.x, altOnSlope, finalPt.z, loij.headingDeg, 'LOIJ');
  assert.equal(ils.airportId, 'LOIJ');
  assert.equal(ils.activeRunway, '13');
  assert.deepEqual(ils.papi, ['red', 'red', 'white', 'white']);
  assert.ok(Math.abs(ils.glideslopeDevDots) < 0.08);
  assert.ok(Math.abs(ils.localizerOffsetM) < 1.0);

  // Explicit cross-airport target from LOWI toward LOIK
  const crossIls = computeIlsGuidance(0, 350, 0, 90, 'LOIK');
  assert.equal(crossIls.airportId, 'LOIK');
  assert.ok(crossIls.distToThresholdM > 4000);
});

test('buildLandingReport records destination airport metadata and en-route ILS autopilot turns toward LOIK', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'airborne', 'LOWI');
  state.x = 0;
  state.z = 0;
  state.altitudeM = 350;
  state.y = 350;
  state.headingDeg = 180;

  const ilsToLoik = computeIlsGuidance(state.x, state.altitudeM, state.z, state.headingDeg, 'LOIK');
  const ap = computeAutopilotControls(state, spec, ilsToLoik, 'ils');
  assert.ok((ap.roll ?? 0) < -0.1, 'Should bank left from HDG 180 toward NE bearing to LOIK');

  const touch = createInitialFlightState(spec, 'runway', 'LOIJ');
  touch.landingGrade = 'Perfekt';
  touch.touchdownVsMs = 0.7;
  touch.touchdownSpeedKt = 56;
  touch.touchdownCenterlineOffsetM = 1.5;
  touch.touchdownDistFromThresholdM = 250;
  touch.touchdownOnRunway = true;
  touch.touchdownGForce = 1.12;
  const report = buildLandingReport(touch);
  assert.equal(report.airportId, 'LOIJ');
  assert.equal(report.airportName, AIRPORTS.LOIJ.name);
  assert.equal(report.runwayLabel, '13/31');
});

test('fuel consumption burns continuously and stops engine when fuelPct hits 0', () => {
  const spec = AIRCRAFT_SPECS.alpenjet;
  const state = createInitialFlightState(spec, 'airborne');
  const startFuel = state.fuelPct;
  for (let i = 0; i < 60; i++) {
    stepFlightPhysics(state, { ...DEFAULT_CONTROLS, throttle: 1.0, gearDown: false }, spec, CALM_WEATHER, 0.05);
  }
  assert.ok(state.fuelPct < startFuel, 'Fuel should burn under full throttle');

  state.fuelPct = 0;
  for (let i = 0; i < 100; i++) {
    stepFlightPhysics(state, { ...DEFAULT_CONTROLS, throttle: 1.0, gearDown: false }, spec, CALM_WEATHER, 0.04);
  }
  assert.ok(state.engineRpm < 0.05, 'Empty fuel tank should starve and shut down the engine');
});

test('amphibious Beaver lands safely on water and can accelerate on lake surface', () => {
  const spec = AIRCRAFT_SPECS.beaver;
  assert.equal(spec.amphibious, true);
  const lake = nearestWaterLocation(2650, 520);
  const state = createInitialFlightState(spec, 'airborne');
  state.x = lake.x;
  state.z = lake.z;
  state.y = WATER_LEVEL_Y + 0.72;
  state.vy = -1.8;
  state.vx = 28;
  stepFlightPhysics(state, { ...DEFAULT_CONTROLS, throttle: 0.4 }, spec, CALM_WEATHER, 0.05);
  assert.equal(state.crashed, false);
  assert.equal(state.onGround, true);

  for (let i = 0; i < 60; i++) {
    stepFlightPhysics(state, { ...DEFAULT_CONTROLS, throttle: 1.0 }, spec, CALM_WEATHER, 0.05);
  }
  assert.ok(state.iasKt > 40, 'Beaver should accelerate across water on floats');
  assert.equal(state.crashed, false);
});

test('airliner brake_damage fault degrades wheel braking and marginal hard impact triggers partial damage', () => {
  const spec = AIRCRAFT_SPECS.airliner;
  assert.equal(spec.twinEngine, true);

  const healthy = createInitialFlightState(spec, 'runway');
  healthy.vx = 52;
  healthy.iasMs = 52;
  const damaged = createInitialFlightState(spec, 'runway');
  damaged.vx = 52;
  damaged.iasMs = 52;

  for (let i = 0; i < 80; i++) {
    stepFlightPhysics(healthy, { ...DEFAULT_CONTROLS, brakes: true }, spec, CALM_WEATHER, 0.03);
    stepFlightPhysics(damaged, { ...DEFAULT_CONTROLS, brakes: true, faults: { brake_damage: true } }, spec, CALM_WEATHER, 0.03);
  }
  assert.ok(damaged.groundSpeedKt > healthy.groundSpeedKt + 5, 'Damaged brakes should stop much slower');

  const hard = createInitialFlightState(spec, 'airborne');
  hard.x = 0;
  hard.z = 0;
  hard.y = spec.gearHeightM + 0.1;
  hard.vy = -6.6; // Between maxSafeVsMs*1.15 and crashVsMs -> partial damage without instant crash
  stepFlightPhysics(hard, DEFAULT_CONTROLS, spec, CALM_WEATHER, 0.04);
  assert.equal(hard.crashed, false);
  assert.ok(hard.lastDamageFault !== null, 'Marginal hard touchdown should record progressive partial damage fault');
  assert.equal(canRefuelAndService(true, 5), true);
  assert.equal(canRefuelAndService(false, 5), false);
});

test('storm_rain and snow_fog weather presets and mission helpers behave as specified', () => {
  assert.equal(WEATHER_PRESETS.storm_rain.precipitation, 'rain');
  assert.ok((WEATHER_PRESETS.storm_rain.fogDensity ?? 0) > 0);
  assert.equal(WEATHER_PRESETS.snow_fog.precipitation, 'snow');
  assert.ok((WEATHER_PRESETS.snow_fog.fogDensity ?? 0) > WEATHER_PRESETS.storm_rain.fogDensity!);

  const missions = generateMissionsForAirport('LOWI');
  assert.equal(missions.length, 4);
  const fire = missions.find((m) => m.type === 'firefighting')!;
  assert.ok(fire && fire.wildfire);

  assert.equal(isInWaterScoopEnvelope(WATER_LEVEL_Y, 10, 75), true);
  assert.equal(isInWaterScoopEnvelope(10, 10, 75), false);
  assert.equal(isOverWildfireZone(DEFAULT_WILDFIRE_SITE.x, DEFAULT_WILDFIRE_SITE.z, 90, DEFAULT_WILDFIRE_SITE), true);
  assert.equal(isOverWildfireZone(0, 0, 90, DEFAULT_WILDFIRE_SITE), false);

  const reward = computeMissionReward(fire, 120, 'Perfekt');
  assert.equal(reward.base, fire.rewardEur);
  assert.ok(reward.speedBonus > 0);
  assert.equal(reward.gradeBonus, 600);
});

test('steep Alpine terrain slope triggers crash even at shallow vertical descent rate', () => {
  const spec = AIRCRAFT_SPECS.cessna172;
  const state = createInitialFlightState(spec, 'airborne');
  // Fly straight North into steep Nordkette slope around z = -3400..-3700
  const groundAhead = groundHeightAt(0, -3550);
  state.x = 0;
  state.z = -3450;
  state.y = groundAhead + 4;
  state.altitudeM = groundAhead + 4;
  state.vx = 0;
  state.vz = -52;
  state.vy = 0;
  for (let i = 0; i < 120 && !state.crashed; i++) {
    stepFlightPhysics(state, { ...DEFAULT_CONTROLS, throttle: 0.7 }, spec, CALM_WEATHER, 0.02);
  }
  assert.equal(state.crashed, true);
  assert.equal(state.landingGrade, 'Bruchlandung');
});

test('airport buildings, control towers, and forest trees trigger crash collisions while runways remain clear', () => {
  const trees = getForestTrees();
  const buildings = getAirportBuildings();
  const towers = getAirportTowers();
  assert.ok(trees.length > 500, 'Expected deterministic Alpine forest trees');
  assert.ok(buildings.length >= 10, 'Expected terminals/hangars across airports');
  assert.equal(towers.length, 4);

  // Runways and approach paths must remain 100% obstacle-free
  for (const ap of AIRPORT_LIST) {
    const rwyState = createInitialFlightState(AIRCRAFT_SPECS.cessna172, 'runway', ap.id);
    assert.equal(
      findObstacleCollision(rwyState, rwyState, 4, 1.5),
      null,
      `${ap.id} runway spawn blocked`
    );
    const appState = createInitialFlightState(AIRCRAFT_SPECS.cessna172, 'airborne', ap.id);
    assert.equal(
      findObstacleCollision(appState, appState, 4, 1.5),
      null,
      `${ap.id} approach spawn blocked`
    );
  }

  // Flying through LOWI tower triggers crash in stepFlightPhysics
  const lowiTower = towers.find((t) => t.airportId === 'LOWI')!;
  const spec = AIRCRAFT_SPECS.extra330;
  const towerHit = createInitialFlightState(spec, 'airborne', 'LOWI');
  towerHit.x = lowiTower.x - 20;
  towerHit.z = lowiTower.z;
  towerHit.y = lowiTower.minY + 12;
  towerHit.vx = 55;
  towerHit.vz = 0;
  towerHit.vy = 0;
  for (let i = 0; i < 40 && !towerHit.crashed; i++) {
    stepFlightPhysics(towerHit, { ...DEFAULT_CONTROLS, throttle: 0.7 }, spec, CALM_WEATHER, 0.02);
  }
  assert.equal(towerHit.crashed, true, 'Flying into LOWI tower should crash');
  assert.ok(towerHit.crashReason.toLowerCase().includes('tower lowi'), `Got reason: ${towerHit.crashReason}`);

  // Flying through first forest tree triggers tree collision crash
  const tree = trees[0];
  const treeHit = createInitialFlightState(spec, 'airborne', 'LOWI');
  treeHit.x = tree.x - 18;
  treeHit.z = tree.z;
  treeHit.y = tree.y + 8;
  treeHit.vx = 50;
  treeHit.vz = 0;
  treeHit.vy = 0;
  for (let i = 0; i < 40 && !treeHit.crashed; i++) {
    stepFlightPhysics(treeHit, { ...DEFAULT_CONTROLS, throttle: 0.7 }, spec, CALM_WEATHER, 0.02);
  }
  assert.equal(treeHit.crashed, true, 'Flying through Alpine forest tree should crash');
  assert.ok(treeHit.crashReason.toLowerCase().includes('baum'), `Got reason: ${treeHit.crashReason}`);
});

test('rescue helicopter performs vertical takeoff, 0 kt yaw turn, forward cyclic acceleration, and VTOL autopilot', () => {
  const heli = AIRCRAFT_SPECS.helicopter;
  assert.equal(heli.isHelicopter, true);

  const state = createInitialFlightState(heli, 'runway', 'LOWI');
  assert.equal(state.onGround, true);

  // Full collective climb straight up from stationary hover without rolling forward
  for (let i = 0; i < 150; i++) {
    stepFlightPhysics(
      state,
      { ...DEFAULT_CONTROLS, throttle: 0.95, yaw: 0.6 },
      heli,
      CALM_WEATHER,
      0.02
    );
  }
  assert.equal(state.onGround, false, 'Helicopter should lift off vertically');
  assert.ok(state.altitudeM > 12, `Expected vertical climb > 12m, got ${state.altitudeM.toFixed(1)}m`);
  assert.notEqual(Math.round(state.headingDeg), 90, 'Tail rotor yaw should rotate heading at low/0 kt');
  assert.equal(state.stall, false, 'Helicopters should not fixed-wing stall');
  assert.equal(state.crashed, false);

  // Negative cyclic pitch tilts rotor forward and accelerates forward horizontally
  const preHoriz = Math.hypot(state.vx, state.vz);
  for (let i = 0; i < 180; i++) {
    stepFlightPhysics(
      state,
      { ...DEFAULT_CONTROLS, throttle: 0.68, pitch: -0.7 },
      heli,
      CALM_WEATHER,
      0.02
    );
  }
  const postHoriz = Math.hypot(state.vx, state.vz);
  assert.ok(postHoriz > preHoriz + 12, `Expected cyclic forward acceleration, got horiz=${postHoriz.toFixed(1)} m/s`);

  // Autopilot HOLD handles helicopter without stalling or NaN
  const ils = computeIlsGuidance(state.x, state.altitudeM, state.z, state.headingDeg, 'LOWI');
  const apHold = computeAutopilotControls(state, heli, ils, 'hold', null, {
    headingDeg: 180,
    altitudeM: 250,
    speedKt: 80,
  });
  assert.ok(Number.isFinite(apHold.throttle) && (apHold.throttle ?? 0) > 0.3);
  assert.ok(Math.abs(apHold.yaw ?? 0) > 0.1);
});



