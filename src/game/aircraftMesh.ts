import * as THREE from 'three';
import type { AircraftSpec } from './types';

export interface AircraftRig {
  root: THREE.Group;
  propeller: THREE.Object3D | null;
  propellers: THREE.Object3D[];
  mainRotor?: THREE.Object3D | null;
  tailRotor?: THREE.Object3D | null;
  gearGroup: THREE.Group;
  afterburner: THREE.Mesh | null;
  leftAileron: THREE.Mesh;
  rightAileron: THREE.Mesh;
  leftFlap: THREE.Mesh;
  rightFlap: THREE.Mesh;
  leftSpoiler: THREE.Mesh;
  rightSpoiler: THREE.Mesh;
  elevator: THREE.Mesh;
  rudder: THREE.Mesh;
  beacon: THREE.Mesh;
  navLights: THREE.Mesh[];
  strobes: THREE.Mesh[];
  landingLightGroup: THREE.Group;
  landingSpotLight: THREE.SpotLight | null;
}

/**
 * Builds a composite procedural aircraft THREE.Group with movable flaps, ailerons,
 * spoilers, elevator, rudder, optional floats (beaver), twin wing turboprops (airliner),
 * or jet intake + afterburner (alpenjet), plus real landing spotlight.
 * Local coordinates: -Z = nose (forward), +X = right wing, +Y = up.
 */
export function buildAircraftMesh(
  spec: AircraftSpec,
  overrideAccent?: string
): AircraftRig {
  const root = new THREE.Group();
  const isJet = !spec.propellerDriven;
  const isAirliner = spec.id === 'airliner';
  const isBeaver = spec.id === 'beaver';
  const isHighWing = spec.id === 'cessna172' || isBeaver || isAirliner;

  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: spec.liveryPrimary,
    roughness: 0.34,
    metalness: isJet ? 0.55 : isAirliner ? 0.28 : 0.18,
    clearcoat: 0.7,
    clearcoatRoughness: 0.2,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: overrideAccent ?? spec.liveryAccent,
    roughness: 0.28,
    metalness: 0.25,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.5,
    metalness: 0.75,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.88,
    metalness: 0.05,
  });

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: isJet ? '#1e3a5f' : '#334155',
    roughness: 0.1,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.68,
  });

  if (spec.isHelicopter) {
    return buildHelicopterRig(spec, root, primaryMat, accentMat, darkMetalMat, tireMat, canopyMat);
  }

  // 1. Primary sculpted fuselage (LatheGeometry rotated to point -Z)
  const fusePts = isAirliner
    ? [
        new THREE.Vector2(0.01, -9.2),
        new THREE.Vector2(0.68, -8.3),
        new THREE.Vector2(1.06, -6.2),
        new THREE.Vector2(1.12, -2.0),
        new THREE.Vector2(1.12, 3.2),
        new THREE.Vector2(0.86, 6.4),
        new THREE.Vector2(0.42, 8.9),
        new THREE.Vector2(0.01, 9.2),
      ]
    : isJet
      ? [
          new THREE.Vector2(0.01, -4.8),
          new THREE.Vector2(0.32, -4.1),
          new THREE.Vector2(0.62, -2.5),
          new THREE.Vector2(0.76, -0.5),
          new THREE.Vector2(0.74, 1.5),
          new THREE.Vector2(0.56, 3.6),
          new THREE.Vector2(0.42, 4.8),
          new THREE.Vector2(0.01, 4.85),
        ]
      : [
          new THREE.Vector2(0.01, -3.7),
          new THREE.Vector2(0.46, -3.4),
          new THREE.Vector2(0.68, -2.0),
          new THREE.Vector2(0.74, -0.4),
          new THREE.Vector2(0.64, 1.4),
          new THREE.Vector2(0.32, 3.5),
          new THREE.Vector2(0.16, 4.5),
          new THREE.Vector2(0.01, 4.6),
        ];
  const fuseGeo = new THREE.LatheGeometry(fusePts, 18);
  fuseGeo.rotateX(Math.PI / 2);
  fuseGeo.scale(0.95, 1.0, 1.0);
  const fuselage = new THREE.Mesh(fuseGeo, primaryMat);
  fuselage.castShadow = true;
  fuselage.receiveShadow = true;
  root.add(fuselage);

  // 2. Nose stripe / fuselage accent band
  const bandGeo = new THREE.CylinderGeometry(
    isAirliner ? 1.08 : isJet ? 0.69 : 0.66,
    isAirliner ? 1.1 : isJet ? 0.72 : 0.69,
    isAirliner ? 6.8 : isJet ? 2.6 : 2.1,
    16
  );
  bandGeo.rotateX(Math.PI / 2);
  const band = new THREE.Mesh(bandGeo, accentMat);
  band.position.set(0, -0.02, isAirliner ? -0.4 : isJet ? 0.9 : 0.2);
  band.scale.set(1.01, 0.42, 1.0);
  root.add(band);

  // 3. Tinted cockpit canopy / flight deck windshield
  const canopyGeo = new THREE.CapsuleGeometry(
    isAirliner ? 0.66 : isJet ? 0.44 : 0.52,
    isAirliner ? 1.5 : isJet ? 1.8 : 1.3,
    6,
    14
  );
  canopyGeo.rotateX(Math.PI / 2);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(
    0,
    isAirliner ? 0.68 : isJet ? 0.55 : 0.46,
    isAirliner ? -6.7 : isJet ? -1.45 : -0.75
  );
  canopy.scale.set(0.92, isJet ? 0.72 : 0.85, 1.0);
  root.add(canopy);

  // Cabin passenger windows strip on Alpenliner Q400
  if (isAirliner) {
    const winMat = new THREE.MeshBasicMaterial({ color: '#1e293b' });
    for (let i = -4; i <= 3; i++) {
      for (const side of [-1, 1]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.36), winMat);
        win.position.set(side * 1.06, 0.22, i * 1.05);
        root.add(win);
      }
    }
  }

  // 4. Main Wings
  const wingSpan = spec.wingSpanM;
  const halfSpan = wingSpan * 0.5;
  const wingY = isAirliner ? 0.95 : isHighWing ? 0.68 : isJet ? -0.08 : -0.22;
  const wingChord = isAirliner ? 2.55 : isJet ? 2.2 : 1.48;
  const wingZ = isAirliner ? -0.6 : isJet ? 0.45 : -0.2;
  const wingGeo = new THREE.BoxGeometry(wingSpan, isAirliner ? 0.22 : isJet ? 0.14 : 0.18, wingChord);
  const wings = new THREE.Mesh(wingGeo, primaryMat);
  wings.position.set(0, wingY, wingZ);
  wings.castShadow = true;
  wings.receiveShadow = true;
  root.add(wings);

  // Accent wing tips / winglets
  const wingletGeo = new THREE.BoxGeometry(0.14, isJet || isAirliner ? 0.7 : 0.28, isAirliner ? 1.15 : isJet ? 0.9 : 0.85);
  const leftWinglet = new THREE.Mesh(wingletGeo, accentMat);
  leftWinglet.position.set(-halfSpan - 0.04, wingY + (isJet || isAirliner ? 0.32 : 0.08), wingZ + 0.15);
  leftWinglet.rotation.z = isJet || isAirliner ? 0.22 : 0.1;
  root.add(leftWinglet);

  const rightWinglet = new THREE.Mesh(wingletGeo, accentMat);
  rightWinglet.position.set(halfSpan + 0.04, wingY + (isJet || isAirliner ? 0.32 : 0.08), wingZ + 0.15);
  rightWinglet.rotation.z = isJet || isAirliner ? -0.22 : -0.1;
  root.add(rightWinglet);

  // Wing struts for C-172 and Beaver high wing
  if (spec.id === 'cessna172' || isBeaver) {
    const up = new THREE.Vector3(0, 1, 0);
    for (const side of [-1, 1]) {
      const pBottom = new THREE.Vector3(side * 0.56, -0.32, -0.18);
      const pTop = new THREE.Vector3(side * (isBeaver ? 3.1 : 2.55), wingY - 0.06, -0.18);
      const diff = new THREE.Vector3().subVectors(pTop, pBottom);
      const strutGeo = new THREE.CylinderGeometry(0.035, 0.035, diff.length(), 8);
      const strut = new THREE.Mesh(strutGeo, darkMetalMat);
      strut.position.copy(pBottom).add(pTop).multiplyScalar(0.5);
      strut.quaternion.setFromUnitVectors(up, diff.normalize());
      root.add(strut);
    }
  }

  // 5. Movable Ailerons, Landing Flaps & Wing Spoilers (Airbrakes)
  const aileronGeo = new THREE.BoxGeometry(halfSpan * 0.36, 0.08, 0.34);
  const trailingZ = wingZ + wingChord * 0.5 + 0.16;
  const leftAileron = new THREE.Mesh(aileronGeo, accentMat);
  leftAileron.position.set(-halfSpan * 0.72, wingY, trailingZ);
  root.add(leftAileron);

  const rightAileron = new THREE.Mesh(aileronGeo, accentMat);
  rightAileron.position.set(halfSpan * 0.72, wingY, trailingZ);
  root.add(rightAileron);

  // Dedicated hinged inboard flaps (visually deflect down as flaps = 0..50..100%)
  const flapGeo = new THREE.BoxGeometry(halfSpan * 0.38, 0.07, 0.42);
  flapGeo.translate(0, 0, 0.21);
  const leftFlap = new THREE.Mesh(flapGeo, accentMat);
  leftFlap.position.set(-halfSpan * 0.31, wingY - 0.02, wingZ + wingChord * 0.46);
  root.add(leftFlap);

  const rightFlap = new THREE.Mesh(flapGeo, accentMat);
  rightFlap.position.set(halfSpan * 0.31, wingY - 0.02, wingZ + wingChord * 0.46);
  root.add(rightFlap);

  const spoilerGeo = new THREE.BoxGeometry(halfSpan * 0.32, 0.05, 0.44);
  spoilerGeo.translate(0, 0, 0.22);
  const leftSpoiler = new THREE.Mesh(spoilerGeo, darkMetalMat);
  leftSpoiler.position.set(-halfSpan * 0.36, wingY + 0.11, wingZ + 0.06);
  root.add(leftSpoiler);

  const rightSpoiler = new THREE.Mesh(spoilerGeo, darkMetalMat);
  rightSpoiler.position.set(halfSpan * 0.36, wingY + 0.11, wingZ + 0.06);
  root.add(rightSpoiler);

  // 6. Empennage: Horizontal Stabilizer + Elevator (T-Tail on Q400 Airliner!)
  const hStabY = isAirliner ? 3.05 : 0.14;
  const hStabZ = isAirliner ? 8.15 : isJet ? 3.95 : 3.9;
  const hStabGeo = new THREE.BoxGeometry(isAirliner ? 6.6 : isJet ? 3.9 : 3.4, 0.12, isAirliner ? 1.45 : isJet ? 1.1 : 0.85);
  const hStab = new THREE.Mesh(hStabGeo, primaryMat);
  hStab.position.set(0, hStabY, hStabZ);
  hStab.castShadow = true;
  root.add(hStab);

  const elevatorGeo = new THREE.BoxGeometry(isAirliner ? 6.0 : isJet ? 3.4 : 3.1, 0.08, 0.34);
  const elevator = new THREE.Mesh(elevatorGeo, accentMat);
  elevator.position.set(0, hStabY, hStabZ + (isAirliner ? 0.72 : 0.52));
  root.add(elevator);

  // 7. Vertical Tail Fin + Rudder
  const finShape = new THREE.Shape();
  const finHeight = isAirliner ? 3.15 : isJet ? 2.15 : 1.75;
  finShape.moveTo(0, 0);
  finShape.lineTo(isAirliner ? 2.5 : 1.75, 0);
  finShape.lineTo(isAirliner ? 1.65 : 1.15, finHeight);
  finShape.lineTo(isAirliner ? 0.6 : 0.45, finHeight);
  finShape.closePath();

  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.14, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1 });
  finGeo.translate(-1.0, 0, -0.07);
  finGeo.rotateY(-Math.PI / 2);
  const fin = new THREE.Mesh(finGeo, accentMat);
  fin.position.set(0, isAirliner ? 0.35 : 0.25, isAirliner ? 7.4 : isJet ? 3.65 : 3.7);
  fin.castShadow = true;
  root.add(fin);

  const rudderGeo = new THREE.BoxGeometry(0.09, finHeight * 0.84, 0.42);
  const rudder = new THREE.Mesh(rudderGeo, primaryMat);
  rudder.position.set(0, (isAirliner ? 0.35 : 0.25) + finHeight * 0.5, (isAirliner ? 8.85 : isJet ? 4.65 : 4.58));
  root.add(rudder);

  // 8. Propulsion: Single Prop, Twin Wing Turboprops (Q400), OR Jet Exhaust + Afterburner Cone
  let propeller: THREE.Object3D | null = null;
  const propellers: THREE.Object3D[] = [];
  let afterburner: THREE.Mesh | null = null;

  const makeProp = (x: number, y: number, z: number, bladeLen: number) => {
    const propGroup = new THREE.Group();
    propGroup.position.set(x, y, z);
    const spinnerGeo = new THREE.ConeGeometry(0.24, 0.56, 12);
    spinnerGeo.rotateX(-Math.PI / 2);
    const spinner = new THREE.Mesh(spinnerGeo, accentMat);
    propGroup.add(spinner);

    const bladeGeo = new THREE.BoxGeometry(bladeLen, 0.16, 0.04);
    const blade1 = new THREE.Mesh(bladeGeo, darkMetalMat);
    blade1.position.set(0, 0, 0.04);
    propGroup.add(blade1);

    const blade2 = new THREE.Mesh(bladeGeo, darkMetalMat);
    blade2.rotation.z = Math.PI / 2;
    blade2.position.set(0, 0, 0.04);
    propGroup.add(blade2);
    root.add(propGroup);
    return propGroup;
  };

  if (isAirliner) {
    for (const side of [-1, 1]) {
      const engX = side * 4.4;
      const nacGeo = new THREE.CylinderGeometry(0.46, 0.38, 3.2, 12);
      nacGeo.rotateX(Math.PI / 2);
      const nacelle = new THREE.Mesh(nacGeo, primaryMat);
      nacelle.position.set(engX, wingY - 0.18, wingZ - 0.7);
      nacelle.castShadow = true;
      root.add(nacelle);
      const p = makeProp(engX, wingY - 0.18, wingZ - 2.4, 2.75);
      propellers.push(p);
    }
    propeller = propellers[0] ?? null;
  } else if (!isJet) {
    propeller = makeProp(0, 0.02, -3.72, isBeaver ? 2.45 : 2.15);
    propellers.push(propeller);
  } else {
    const intakeGeo = new THREE.BoxGeometry(0.45, 0.52, 2.2);
    const lIntake = new THREE.Mesh(intakeGeo, darkMetalMat);
    lIntake.position.set(-0.78, -0.05, -0.6);
    root.add(lIntake);
    const rIntake = new THREE.Mesh(intakeGeo, darkMetalMat);
    rIntake.position.set(0.78, -0.05, -0.6);
    root.add(rIntake);

    const nozzleGeo = new THREE.CylinderGeometry(0.38, 0.44, 0.55, 16);
    nozzleGeo.rotateX(Math.PI / 2);
    const nozzle = new THREE.Mesh(nozzleGeo, darkMetalMat);
    nozzle.position.set(0, 0, 4.95);
    root.add(nozzle);

    const flameGeo = new THREE.ConeGeometry(0.32, 2.1, 14);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.72,
    });
    afterburner = new THREE.Mesh(flameGeo, flameMat);
    afterburner.position.set(0, 0, 6.0);
    root.add(afterburner);
  }

  // 8b. Amphibious Pontoon Floats for Alpen-Beaver DHC-2
  if (isBeaver) {
    const floatMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35, metalness: 0.3 });
    for (const side of [-1, 1]) {
      const fx = side * 1.45;
      const pontoonGeo = new THREE.CapsuleGeometry(0.32, 4.6, 6, 12);
      pontoonGeo.rotateX(Math.PI / 2);
      const pontoon = new THREE.Mesh(pontoonGeo, floatMat);
      pontoon.position.set(fx, -1.55, -0.45);
      pontoon.castShadow = true;
      root.add(pontoon);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.08, 4.5), accentMat);
      stripe.position.set(fx, -1.45, -0.45);
      root.add(stripe);

      // Struts attaching pontoons to fuselage
      for (const sz of [-1.5, 0.7]) {
        const pStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.35, 8), darkMetalMat);
        pStrut.position.set(fx * 0.78, -0.95, sz);
        pStrut.rotation.z = side * 0.25;
        root.add(pStrut);
      }
    }
  }

  // 9. Tricycle Landing Gear Group
  const gearGroup = new THREE.Group();
  const legH = spec.gearHeightM - 0.42;
  const strutCyl = new THREE.CylinderGeometry(0.05, 0.04, legH, 8);
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 12);
  wheelGeo.rotateZ(Math.PI / 2);

  const noseStrut = new THREE.Mesh(strutCyl, darkMetalMat);
  noseStrut.position.set(0, -legH * 0.5 - 0.28, isAirliner ? -6.2 : -2.55);
  gearGroup.add(noseStrut);
  const noseWheel = new THREE.Mesh(wheelGeo, tireMat);
  noseWheel.position.set(0, -spec.gearHeightM + 0.28, isAirliner ? -6.2 : -2.55);
  gearGroup.add(noseWheel);

  const mainOffsets = isAirliner ? [-2.2, 2.2] : [-1.45, 1.45];
  for (const ox of mainOffsets) {
    const mStrut = new THREE.Mesh(strutCyl, darkMetalMat);
    mStrut.position.set(ox, -legH * 0.5 - 0.28, isAirliner ? 0.2 : 0.35);
    mStrut.rotation.z = ox > 0 ? 0.18 : -0.18;
    gearGroup.add(mStrut);
    const mWheel = new THREE.Mesh(wheelGeo, tireMat);
    mWheel.position.set(ox * 1.08, -spec.gearHeightM + 0.28, isAirliner ? 0.2 : 0.35);
    gearGroup.add(mWheel);
  }
  root.add(gearGroup);

  // 10. Navigation, Strobe, Real SpotLight Landing Beam & Beacon
  const navGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const leftNav = new THREE.Mesh(navGeo, new THREE.MeshBasicMaterial({ color: '#ef4444' }));
  leftNav.position.set(-halfSpan - 0.05, wingY + 0.05, wingZ + 0.2);
  root.add(leftNav);

  const rightNav = new THREE.Mesh(navGeo, new THREE.MeshBasicMaterial({ color: '#22c55e' }));
  rightNav.position.set(halfSpan + 0.05, wingY + 0.05, wingZ + 0.2);
  root.add(rightNav);

  const strobeGeo = new THREE.SphereGeometry(0.14, 8, 8);
  const strobeMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
  const leftStrobe = new THREE.Mesh(strobeGeo, strobeMat);
  leftStrobe.position.set(-halfSpan - 0.08, wingY + 0.06, wingZ + 0.4);
  root.add(leftStrobe);

  const rightStrobe = new THREE.Mesh(strobeGeo, strobeMat);
  rightStrobe.position.set(halfSpan + 0.08, wingY + 0.06, wingZ + 0.4);
  root.add(rightStrobe);

  const landingLightGroup = new THREE.Group();
  const noseLightZ = isAirliner ? -8.4 : isJet ? -4.1 : -3.2;
  const headlamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#fef9c3' })
  );
  headlamp.position.set(0, -0.34, noseLightZ);
  landingLightGroup.add(headlamp);

  const beamGeo = new THREE.ConeGeometry(3.2, 28, 14, 1, true);
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, -14);
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, -0.36, noseLightZ);
  beam.rotation.x = -0.14;
  landingLightGroup.add(beam);

  const landingSpotLight = new THREE.SpotLight('#fef3c7', 4.5, 220, Math.PI / 7, 0.45, 1.2);
  landingSpotLight.position.set(0, -0.36, noseLightZ);
  landingSpotLight.target.position.set(0, -12, noseLightZ - 85);
  landingLightGroup.add(landingSpotLight);
  landingLightGroup.add(landingSpotLight.target);
  root.add(landingLightGroup);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#ef4444' })
  );
  beacon.position.set(
    0,
    (isAirliner ? 0.35 : 0.25) + finHeight + 0.12,
    isAirliner ? 8.3 : isJet ? 3.85 : 3.9
  );
  root.add(beacon);

  return {
    root,
    propeller,
    propellers,
    mainRotor: null,
    tailRotor: null,
    gearGroup,
    afterburner,
    leftAileron,
    rightAileron,
    leftFlap,
    rightFlap,
    leftSpoiler,
    rightSpoiler,
    elevator,
    rudder,
    beacon,
    navLights: [leftNav, rightNav],
    strobes: [leftStrobe, rightStrobe],
    landingLightGroup,
    landingSpotLight,
  };
}

function buildHelicopterRig(
  spec: AircraftSpec,
  root: THREE.Group,
  primaryMat: THREE.Material,
  accentMat: THREE.Material,
  darkMetalMat: THREE.Material,
  skidShoeMat: THREE.Material,
  canopyMat: THREE.Material
): AircraftRig {
  const dummyGeo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  const dummyMat = new THREE.MeshBasicMaterial({ visible: false });
  const makeDummy = () => new THREE.Mesh(dummyGeo, dummyMat);

  // 1. Primary sculpted rescue cabin fuselage (-Z forward nose)
  const cabinPts = [
    new THREE.Vector2(0.01, -3.55),
    new THREE.Vector2(0.68, -3.05),
    new THREE.Vector2(0.98, -1.9),
    new THREE.Vector2(1.04, -0.4),
    new THREE.Vector2(0.98, 1.15),
    new THREE.Vector2(0.58, 2.2),
    new THREE.Vector2(0.24, 2.7),
    new THREE.Vector2(0.01, 2.75),
  ];
  const cabinGeo = new THREE.LatheGeometry(cabinPts, 20);
  cabinGeo.rotateX(Math.PI / 2);
  cabinGeo.scale(0.96, 1.05, 1.0);
  const cabin = new THREE.Mesh(cabinGeo, primaryMat);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  root.add(cabin);

  // 2. Rescue red belly & lower side doors band
  const bellyGeo = new THREE.CylinderGeometry(1.0, 0.96, 3.2, 16);
  bellyGeo.rotateX(Math.PI / 2);
  const belly = new THREE.Mesh(bellyGeo, accentMat);
  belly.scale.set(0.98, 0.42, 1.0);
  belly.position.set(0, -0.35, -0.45);
  root.add(belly);

  // Side cabin windows + rescue sliding door frame
  const sideWinGeo = new THREE.BoxGeometry(0.08, 0.52, 1.55);
  for (const side of [-1, 1]) {
    const win = new THREE.Mesh(sideWinGeo, canopyMat);
    win.position.set(side * 0.94, 0.25, -0.35);
    root.add(win);
  }

  // 3. Panoramic bubble cockpit windshield
  const bubbleGeo = new THREE.SphereGeometry(0.94, 18, 14);
  const bubble = new THREE.Mesh(bubbleGeo, canopyMat);
  bubble.scale.set(0.92, 0.84, 1.28);
  bubble.position.set(0, 0.22, -2.05);
  root.add(bubble);

  // 4. Twin-turbine upper cowling & exhaust pipes
  const cowlGeo = new THREE.CapsuleGeometry(0.56, 2.2, 8, 14);
  cowlGeo.rotateX(Math.PI / 2);
  const cowl = new THREE.Mesh(cowlGeo, accentMat);
  cowl.scale.set(1.12, 0.68, 1.0);
  cowl.position.set(0, 1.05, 0.35);
  cowl.castShadow = true;
  root.add(cowl);

  for (const side of [-0.3, 0.3]) {
    const exhGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.65, 10);
    exhGeo.rotateX(Math.PI / 2);
    const exh = new THREE.Mesh(exhGeo, darkMetalMat);
    exh.position.set(side, 1.12, 1.85);
    exh.rotation.y = side * 0.35;
    root.add(exh);
  }

  // 5. Tail boom + swept vertical fin + horizontal stabilizers
  const boomGeo = new THREE.CylinderGeometry(0.16, 0.32, 4.9, 12);
  boomGeo.rotateX(Math.PI / 2);
  const boom = new THREE.Mesh(boomGeo, primaryMat);
  boom.position.set(0, 0.34, 4.6);
  boom.castShadow = true;
  root.add(boom);

  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.25, 0);
  finShape.lineTo(0.85, 1.75);
  finShape.lineTo(0.28, 1.75);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelSize: 0.02,
    bevelThickness: 0.02,
    bevelSegments: 1,
  });
  finGeo.translate(-0.6, 0, -0.06);
  finGeo.rotateY(-Math.PI / 2);
  const fin = new THREE.Mesh(finGeo, accentMat);
  fin.position.set(0, 0.28, 6.75);
  fin.castShadow = true;
  root.add(fin);

  const tailPlane = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.09, 0.45), accentMat);
  tailPlane.position.set(0, 0.36, 5.45);
  root.add(tailPlane);

  const endPlateGeo = new THREE.BoxGeometry(0.08, 0.52, 0.48);
  for (const side of [-1.18, 1.18]) {
    const plate = new THREE.Mesh(endPlateGeo, darkMetalMat);
    plate.position.set(side, 0.36, 5.45);
    root.add(plate);
  }

  // 6. Tubular Landing Skids (always mounted on gearGroup)
  const gearGroup = new THREE.Group();
  const skidY = -spec.gearHeightM + 0.08;
  for (const side of [-1, 1]) {
    const sx = side * 1.15;
    const tubeGeo = new THREE.CylinderGeometry(0.065, 0.065, 4.1, 10);
    tubeGeo.rotateX(Math.PI / 2);
    const tube = new THREE.Mesh(tubeGeo, darkMetalMat);
    tube.position.set(sx, skidY, -0.45);
    gearGroup.add(tube);

    const tipGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.45, 8);
    tipGeo.rotateX(Math.PI / 3);
    const tip = new THREE.Mesh(tipGeo, skidShoeMat);
    tip.position.set(sx, skidY + 0.14, -2.62);
    gearGroup.add(tip);

    for (const sz of [-1.45, 0.65]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.95, 8), darkMetalMat);
      leg.position.set(sx * 0.78, skidY + 0.42, sz);
      leg.rotation.z = side * 0.42;
      gearGroup.add(leg);
    }
  }
  root.add(gearGroup);

  // 7. 4-Blade Main Rotor (rotates around Y axis)
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.68, -0.25);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.62, 12), darkMetalMat);
  mast.position.y = -0.18;
  mainRotor.add(mast);

  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.24, 14), accentMat);
  hubCap.position.y = 0.12;
  mainRotor.add(hubCap);

  const bladeMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.62, metalness: 0.35 });
  const tipMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.4 });
  const bladeLen = 5.35;
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = (i * Math.PI) / 2;

    const blade = new THREE.Mesh(new THREE.BoxGeometry(bladeLen, 0.05, 0.28), bladeMat);
    blade.position.set(bladeLen * 0.5 + 0.2, 0.1, 0);
    blade.castShadow = true;
    arm.add(blade);

    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.055, 0.29), tipMat);
    tip.position.set(bladeLen - 0.02, 0.1, 0);
    arm.add(tip);
    mainRotor.add(arm);
  }
  root.add(mainRotor);

  // 8. 3-Blade Tail Rotor (rotates around X axis)
  const tailRotor = new THREE.Group();
  tailRotor.position.set(-0.22, 1.62, 7.08);
  const tHub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.18, 10), darkMetalMat);
  tHub.rotation.z = Math.PI / 2;
  tailRotor.add(tHub);
  for (let i = 0; i < 3; i++) {
    const tArm = new THREE.Group();
    tArm.rotation.x = (i * Math.PI * 2) / 3;
    const tBlade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.86, 0.12), accentMat);
    tBlade.position.set(-0.04, 0.44, 0);
    tArm.add(tBlade);
    tailRotor.add(tArm);
  }
  root.add(tailRotor);

  // 9. Navigation, Strobes, Searchlight SpotLight & Beacon
  const navGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const leftNav = new THREE.Mesh(navGeo, new THREE.MeshBasicMaterial({ color: '#ef4444' }));
  leftNav.position.set(-1.2, 0.36, 5.45);
  root.add(leftNav);
  const rightNav = new THREE.Mesh(navGeo, new THREE.MeshBasicMaterial({ color: '#22c55e' }));
  rightNav.position.set(1.2, 0.36, 5.45);
  root.add(rightNav);

  const strobeGeo = new THREE.SphereGeometry(0.13, 8, 8);
  const strobeMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
  const leftStrobe = new THREE.Mesh(strobeGeo, strobeMat);
  leftStrobe.position.set(-1.22, 0.42, 5.55);
  root.add(leftStrobe);
  const rightStrobe = new THREE.Mesh(strobeGeo, strobeMat);
  rightStrobe.position.set(1.22, 0.42, 5.55);
  root.add(rightStrobe);

  const landingLightGroup = new THREE.Group();
  const headlamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#fef9c3' })
  );
  headlamp.position.set(0, -0.78, -2.55);
  landingLightGroup.add(headlamp);

  const beamGeo = new THREE.ConeGeometry(3.4, 28, 14, 1, true);
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, -14);
  const beam = new THREE.Mesh(
    beamGeo,
    new THREE.MeshBasicMaterial({
      color: '#fef08a',
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  beam.position.set(0, -0.8, -2.55);
  beam.rotation.x = -0.22;
  landingLightGroup.add(beam);

  const landingSpotLight = new THREE.SpotLight('#fef3c7', 5.0, 240, Math.PI / 6, 0.45, 1.2);
  landingSpotLight.position.set(0, -0.8, -2.55);
  landingSpotLight.target.position.set(0, -18, -75);
  landingLightGroup.add(landingSpotLight);
  landingLightGroup.add(landingSpotLight.target);
  root.add(landingLightGroup);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#ef4444' })
  );
  beacon.position.set(0, 2.08, 7.1);
  root.add(beacon);

  const rudder = makeDummy();
  const elevator = makeDummy();
  const leftAileron = makeDummy();
  const rightAileron = makeDummy();
  const leftFlap = makeDummy();
  const rightFlap = makeDummy();
  const leftSpoiler = makeDummy();
  const rightSpoiler = makeDummy();
  root.add(rudder, elevator, leftAileron, rightAileron, leftFlap, rightFlap, leftSpoiler, rightSpoiler);

  return {
    root,
    propeller: null,
    propellers: [],
    mainRotor,
    tailRotor,
    gearGroup,
    afterburner: null,
    leftAileron,
    rightAileron,
    leftFlap,
    rightFlap,
    leftSpoiler,
    rightSpoiler,
    elevator,
    rudder,
    beacon,
    navLights: [leftNav, rightNav],
    strobes: [leftStrobe, rightStrobe],
    landingLightGroup,
    landingSpotLight,
  };
}
