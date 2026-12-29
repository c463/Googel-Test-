import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  ActiveSabotageEffect,
  AdTariff,
  AircraftId,
  AircraftSpec,
  AirportDef,
  AirportId,
  AiTrafficAircraft,
  AutopilotMode,
  AutopilotTargets,
  CameraMode,
  ClearanceKind,
  ClearanceStatus,
  ControlProfile,
  ExteriorLightsState,
  FlightControls,
  FlightMission,
  FlightState,
  GamePhase,
  IlsGuidance,
  LandingReport,
  PoliceUnitState,
  RemotePlayer,
  SabotageAction,
  TechnicalFaultId,
  TimeOfDay,
  WeatherState,
  WildfireSite,
} from './types';
import { SABOTAGE_CATALOG, TECHNICAL_FAULTS_CATALOG, TECHNICAL_FAULTS_LIST } from './types';
import { AIRCRAFT_SPECS } from './aircraft';
import { AIRPORTS, AIRPORT_LIST, findNearestAirport, runwayLocalToWorld, worldToRunwayLocal } from './airports';
import { buildAircraftMesh, type AircraftRig } from './aircraftMesh';
import {
  PENALTY_COLLISION_EUR,
  PENALTY_POLICE_BUST_EUR,
  PENALTY_UNAUTH_LANDING_EUR,
  PENALTY_UNAUTH_TAKEOFF_EUR,
} from './economy';
import {
  DEFAULT_WILDFIRE_SITE,
  computeMissionReward,
  isInWaterScoopEnvelope,
  isOverWildfireZone,
} from './missions';
import {
  createCallsignSprite,
  createContactShadowTexture,
  createGrassBumpTexture,
  createRunwayDesignatorTexture,
  createRunwayTexture,
} from './textures';
import {
  buildLandingReport,
  canRefuelAndService,
  canRepairFaults,
  createInitialFlightState,
  stepFlightPhysics,
} from './physics';
import { getForestTrees } from './obstacles';
import {
  applyAiSabotage,
  computeAutopilotControls,
  computeIlsGuidance,
  createInitialAiTraffic,
  createInitialPoliceUnit,
  findNearestCollisionTarget,
  getAiSabotageState,
  stepPoliceUnit,
  stunPoliceUnit,
  updateAiTraffic,
  type CollisionCandidate,
} from './traffic';
import {
  groundHeightAt,
  nearestWaterLocation,
  WATER_LEVEL_Y,
  type WaterTargetInfo,
} from './terrain';
import type { FlightAudio } from './audio';

export interface HudSnapshot {
  iasKt: number;
  groundSpeedKt: number;
  altitudeFt: number;
  altitudeM: number;
  aglM: number;
  verticalSpeedFpm: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
  gForce: number;
  mach: number;
  throttle: number;
  flaps: number;
  gearDown: boolean;
  brakes: boolean;
  trimPitch: number;
  spoilers: boolean;
  reverseThrust: boolean;
  parkingBrake: boolean;
  engineMaster: boolean;
  engineRpm: number;
  extinguisherCharges: number;
  lights: ExteriorLightsState;
  apTargets: AutopilotTargets;
  controlProfile: ControlProfile;
  gamepadConnected: boolean;
  gamepadName: string | null;
  pitotHeat: boolean;
  randomFailures: boolean;
  faults: Record<TechnicalFaultId, boolean>;
  activeFaults: TechnicalFaultId[];
  onGround: boolean;
  stallWarning: boolean;
  stall: boolean;
  crashed: boolean;
  crashReason: string;
  landedSafely: boolean;
  landingGrade: FlightState['landingGrade'];
  flightTimeSec: number;
  maxAltitudeM: number;
  maxSpeedKt: number;
  distanceM: number;
  liftoffSpeedKt: number;
  score: number;
  autopilot: boolean;
  autopilotMode: AutopilotMode;
  timeOfDay: TimeOfDay;
  activeSabotage: ActiveSabotageEffect | null;
  flareCooldownSec: number;
  selectedTargetId: string;
  ramTarget: { id: string; callsign: string; distanceM: number } | null;
  startAirportId: AirportId;
  navAirportId: AirportId | null;
  nearestAirport: {
    id: AirportId;
    city: string;
    runwayLabel: string;
    distanceM: number;
    bearingDeg: number;
    towerFreq: string;
  };
  ils: IlsGuidance;
  aiTraffic: AiTrafficAircraft[];
  landingReport: LandingReport | null;
  onFire: boolean;
  fireCountdownSec: number;
  waterExtinguished: boolean;
  waterTarget: WaterTargetInfo;
  collisionShield: boolean;
  wantedLevel: number;
  takeoffClearance: ClearanceStatus;
  landingClearance: ClearanceStatus;
  policeUnit: PoliceUnitState;
  fuelPct: number;
  waterTankPct: number;
  activeMission: FlightMission | null;
  missionElapsedSec: number;
  wildfireExtinguished: boolean;
  wildfirePos: WildfireSite | null;
  canRefuelService: boolean;
  blockadeActive: boolean;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface FlightEngineCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onPhaseChange: (phase: GamePhase, snap: HudSnapshot) => void;
  onLandingReport: (report: LandingReport) => void;
  onMultiplayerPublish: (snap: HudSnapshot) => void;
  onViolation?: (
    kind: 'unauth_takeoff' | 'unauth_landing' | 'collision' | 'police_bust',
    fineEur: number,
    reason: string
  ) => void;
  onShieldCollisionRemote?: (targetId: string, shielded: boolean) => void;
  onCollisionFeedback?: (targetCallsign: string, shielded: boolean) => void;
  onWaterExtinguished?: (report: LandingReport) => void;
  onFaultAlert?: (faultId: TechnicalFaultId | 'repaired' | 'blocked', message: string) => void;
  onMissionComplete?: (
    mission: FlightMission,
    reward: { base: number; speedBonus: number; gradeBonus: number; total: number }
  ) => void;
  onFuelAlert?: (msg: string) => void;
}

export interface FlightEngineOptions {
  container: HTMLDivElement;
  audio: FlightAudio;
  callbacks: FlightEngineCallbacks;
  initialAircraft: AircraftId;
  initialAirport?: AirportId;
  initialWeather: WeatherState;
}

// Reusable scratch math objects (zero allocations in the render loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

export class FlightEngine3D {
  private container: HTMLDivElement;
  private audio: FlightAudio;
  private callbacks: FlightEngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private skyMat!: THREE.ShaderMaterial;
  private cloudMat!: THREE.MeshStandardMaterial;
  private playerRig: AircraftRig;
  private contactShadow: THREE.Mesh;
  private clouds: THREE.Group;
  private airportPapiArrays: Array<{
    airport: AirportDef;
    primaryMats: THREE.MeshBasicMaterial[];
    secondaryMats: THREE.MeshBasicMaterial[];
  }> = [];
  private alsFlashMats: THREE.MeshBasicMaterial[] = [];
  private remoteRigs = new Map<string, { rig: AircraftRig; callsign: string; aircraft: AircraftId; label: THREE.Sprite; targetPos: THREE.Vector3; targetQuat: THREE.Quaternion; iasKt: number; headingDeg: number; vx: number; vy: number; vz: number }>();
  private aiRigs = new Map<string, { rig: AircraftRig; label: THREE.Sprite }>();
  private aiTraffic: AiTrafficAircraft[] = [];
  private policeUnit: PoliceUnitState = createInitialPoliceUnit();
  private policeRig!: AircraftRig;
  private policeLabel!: THREE.Sprite;
  private policeRedStrobe!: THREE.Mesh;
  private policeBlueStrobe!: THREE.Mesh;
  private shieldMesh!: THREE.Mesh;
  private remoteSabotageExpiry = new Map<string, { action: SabotageAction; expiresAtMs: number }>();
  private particles: Array<{ mesh: THREE.Mesh; vx: number; vy: number; vz: number; age: number; maxAge: number; grow: number }> = [];
  private particleCursor = 0;
  private smokeEmitTimer = 0;
  private fireEmitTimer = 0;
  private adBillboards: Array<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture }> = [];
  private windsocks: THREE.Mesh[] = [];
  private airportLabels: Array<{ sprite: THREE.Sprite; airport: AirportDef }> = [];
  private resizeObserver: ResizeObserver;

  private spec: AircraftSpec;
  private startAirportId: AirportId = 'LOWI';
  private navAirportId: AirportId | null = null;
  private state: FlightState;
  private controls: FlightControls;
  private weather: WeatherState;
  private phase: GamePhase = 'title';
  private cameraMode: CameraMode = 'chase';
  private heldKeys = new Set<string>();
  private touchInput = { pitch: 0, roll: 0, yaw: 0, brakes: false };
  private autopilotMode: AutopilotMode = 'off';
  private apTargets: AutopilotTargets = { headingDeg: 90, altitudeM: 320, speedKt: 110 };
  private lights: ExteriorLightsState = { nav: true, strobe: true, landing: false };
  private controlProfile: ControlProfile = { sensitivity: 1.0, mouseYoke: false };
  private mouseYokeNorm = { x: 0, y: 0 };
  private gamepadConnected = false;
  private gamepadName: string | null = null;
  private extinguisherCharges = 2;
  private pitotHeat = false;
  private randomFailures = false;
  private nextRandomFaultAtSec = 45;
  private faults: Record<TechnicalFaultId, boolean> = {
    engine_failure: false,
    hydraulics: false,
    pitot_icing: false,
    electrical: false,
    rudder_jam: false,
    gear_jam: false,
    brake_damage: false,
  };
  private managerMode = false;
  private timeOfDay: TimeOfDay = 'day';
  private activeSabotage: ActiveSabotageEffect | null = null;
  private flareCooldownUntilMs = 0;
  private selectedTargetId = 'ai-oe-kia';
  private collisionShield = false;
  private wantedLevel = 0;
  private takeoffClearance: ClearanceStatus = 'none';
  private landingClearance: ClearanceStatus = 'none';
  private takeoffViolationIssued = false;
  private collisionCooldownMap = new Map<string, number>();
  private policeBustCooldownUntilSec = 0;
  private prevWaterExtinguished = false;
  private simTimeSec = 0;
  private landingReport: LandingReport | null = null;

  private precipGroup!: THREE.Group;
  private precipItems: Array<{ mesh: THREE.Mesh; speed: number; dx: number; dz: number }> = [];
  private precipMode: 'none' | 'rain' | 'snow' = 'none';
  private wildfireGroup!: THREE.Group;
  private wildfireFlames: THREE.Mesh[] = [];
  private policeBlockadeGroup!: THREE.Group;
  private blockadeCones: THREE.Mesh[] = [];
  private blockadeFlashTimer = 0;
  private activeMission: FlightMission | null = null;
  private missionStartTimeSec = 0;
  private wildfireExtinguished = false;
  private lowFuelWarned = false;
  private fuelEmptyWarned = false;
  private prevAglM = 0;
  private wildfireSmokeTimer = 0;

  private frameId = 0;
  private lastTime = 0;
  private disposed = false;
  private hudTimer = 0;
  private mpTimer = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private trauma = 0;
  private prevOnGround = true;
  private startBannerTime = 0;
  private orbitAngle = 0.72;
  private orbitAngleOffset = 0;
  private lastHudLandingGrade: string | null = null;

  constructor(opts: FlightEngineOptions) {
    this.container = opts.container;
    this.audio = opts.audio;
    this.callbacks = opts.callbacks;
    this.spec = AIRCRAFT_SPECS[opts.initialAircraft];
    this.startAirportId =
      opts.initialAirport && AIRPORTS[opts.initialAirport] ? opts.initialAirport : 'LOWI';
    const initAp = AIRPORTS[this.startAirportId];
    this.weather = { ...opts.initialWeather };
    this.aiTraffic = createInitialAiTraffic();
    this.state = createInitialFlightState(this.spec, 'runway', this.startAirportId);
    this.apTargets = {
      headingDeg: initAp.headingDeg,
      altitudeM: initAp.elevationY + 320,
      speedKt:
        this.spec.id === 'alpenjet'
          ? 210
          : this.spec.id === 'airliner'
            ? 145
            : this.spec.id === 'extra330'
              ? 105
              : 88,
    };
    this.controls = {
      pitch: 0,
      roll: 0,
      yaw: 0,
      throttle: 0.12,
      flaps: 0,
      gearDown: true,
      brakes: false,
      trimPitch: 0,
      spoilers: false,
      reverseThrust: false,
      parkingBrake: false,
      engineMaster: true,
      pitotHeat: false,
      faults: { ...this.faults },
    };

    // Detect software WebGL via GPU renderer string
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    // WebGL context loss guard
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color('#7eb3e0');
    this.scene.background = skyColor;
    this.scene.fog = new THREE.FogExp2('#b8d4ec', 0.000095);

    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.5, 26000);

    // Mandatory Studio PMREM Environment Map on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Balanced warm/cool outdoor Alpine lighting rig
    this.hemiLight = new THREE.HemisphereLight('#a8d2ff', '#3a4a34', 0.58);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff0cf', 1.9);
    this.sunLight.position.set(1600, 1450, 900);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 200;
    this.sunLight.shadow.camera.far = 4200;
    const sd = 85;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim fill from northern valley
    this.rimLight = new THREE.DirectionalLight('#7bb9f5', 0.36);
    this.rimLight.position.set(-800, 400, -1200);
    this.scene.add(this.rimLight);

    // Build expanded 4-airport Alpine world
    this.buildSkyDome();
    this.buildTerrain();
    this.buildWater();
    this.buildAllAirports();
    this.buildForests();
    this.clouds = this.buildClouds();
    this.scene.add(this.clouds);
    this.initAiTrafficRigs();
    this.initPoliceUnitVisual();
    this.initPoliceBlockade();
    this.initWildfireSite();
    this.initPrecipitationPool();
    this.initParticlePool();
    this.applyEnvironmentFog();

    // Player aircraft rig & collision protection energy dome
    this.playerRig = buildAircraftMesh(this.spec);
    this.attachPlayerShieldMesh();
    this.scene.add(this.playerRig.root);

    // Grounded contact shadow disc
    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    this.contactShadow = new THREE.Mesh(new THREE.CircleGeometry(7.2, 24), shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.contactShadow);

    // Initial camera position on title screen
    this.camPos.set(-842, 7.2, 16);
    this.camLook.set(-818, 2.5, -2);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind input & resize observers
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.lastTime = performance.now();
    this.syncAircraftVisual(0);
    this.tick();
  }

  private buildSkyDome(): void {
    const skyGeo = new THREE.SphereGeometry(24000, 24, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#255c99') },
        midColor: { value: new THREE.Color('#7eb3e0') },
        horizonColor: { value: new THREE.Color('#d9e9f5') },
        sunDir: { value: new THREE.Vector3(1600, 1450, 900).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 d = normalize(vWorldPos);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
          col = mix(col, topColor, smoothstep(0.22, 0.85, h));
          float sunDot = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.94, 0.78) * pow(sunDot, 160.0) * 1.1;
          col += vec3(1.0, 0.88, 0.65) * pow(sunDot, 12.0) * 0.2;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));
  }

  private initParticlePool(): void {
    const geo = new THREE.SphereGeometry(1.1, 6, 6);
    for (let i = 0; i < 90; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#f97316',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({ mesh, vx: 0, vy: 0, vz: 0, age: 99, maxAge: 1, grow: 1 });
    }
  }

  private spawnParticle(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    colorHex: string,
    maxAge: number,
    startScale: number,
    growRate: number
  ): void {
    if (this.particles.length === 0) return;
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.setScalar(startScale);
    p.mesh.visible = true;
    const mat = p.mesh.material as THREE.MeshBasicMaterial;
    mat.color.set(colorHex);
    mat.opacity = 0.9;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.maxAge = maxAge;
    p.grow = growRate;
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy += 1.2 * dt;
      const sc = Math.min(3.6, p.mesh.scale.x + p.grow * dt);
      p.mesh.scale.setScalar(sc);
      const t = p.age / p.maxAge;
      const camDist = p.mesh.position.distanceTo(this.camera.position);
      const distFade = camDist < 5.5 ? Math.max(0, (camDist - 2.5) / 3.0) : 1;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.75 * distFade);
    }
  }

  private buildTerrain(): void {
    const size = 28000;
    const segs = 160;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = groundHeightAt(x, z);
      pos.setY(i, y);

      // Biome vertex coloring by elevation in SRGBColorSpace (converted to linear by Three.js)
      if (y < -2.0) {
        // Lake bed / shore gravel
        _color.set('#3d4c48');
      } else if (y < 6) {
        // Rich Alpine valley meadow & airport grass
        const tint = Math.sin(x * 0.006) * Math.cos(z * 0.006) * 0.05;
        _color.setRGB(0.24 + tint * 0.5, 0.41 + tint, 0.19 + tint * 0.3, THREE.SRGBColorSpace);
      } else if (y < 195) {
        // Lower spruce & pine mountain slopes (including high plateau airports LOIJ & LOIR)
        const t = (y - 6) / 189;
        _color.setRGB(0.19 - t * 0.03, 0.33 - t * 0.06, 0.16 - t * 0.02, THREE.SRGBColorSpace);
      } else if (y < 420) {
        // Rugged Alpine limestone / granite cliffs
        const t = (y - 195) / 225;
        const streak = Math.sin(x * 0.012 + z * 0.012) * 0.04;
        _color.setRGB(0.34 + t * 0.16 + streak, 0.35 + t * 0.15 + streak, 0.37 + t * 0.16 + streak, THREE.SRGBColorSpace);
      } else {
        // Crisp snow-capped summits
        const t = Math.min(1, (y - 420) / 140);
        _color.setRGB(0.62 + t * 0.32, 0.66 + t * 0.30, 0.72 + t * 0.25, THREE.SRGBColorSpace);
      }

      colors[i * 3] = _color.r;
      colors[i * 3 + 1] = _color.g;
      colors[i * 3 + 2] = _color.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const bump = createGrassBumpTexture();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02,
      bumpMap: bump,
      bumpScale: 1.4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private buildWater(): void {
    const waterGeo = new THREE.PlaneGeometry(28000, 28000);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: '#1f6a8a',
      roughness: 0.16,
      metalness: 0.25,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = WATER_LEVEL_Y;
    water.receiveShadow = true;
    this.scene.add(water);
  }

  private buildAllAirports(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const rwyTex = createRunwayTexture(maxAniso);
    const rwyMat = new THREE.MeshStandardMaterial({
      map: rwyTex,
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const markMat = new THREE.MeshBasicMaterial({
      color: '#e5e9f0',
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.88,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const taxiLineMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const lightGeo = new THREE.SphereGeometry(0.42, 6, 6);
    const lightMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
    const greenMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });
    const redMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const wallMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.72, metalness: 0.12 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.55, metalness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0f2942', roughness: 0.12, metalness: 0.8 });
    const hangarDoorMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 });
    const sockPoleMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.5 });
    const sockMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.65, side: THREE.DoubleSide });
    const housingGeo = new THREE.BoxGeometry(2.6, 1.35, 2.2);
    const housingMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7 });
    const lensGeo = new THREE.SphereGeometry(0.68, 10, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.8 });
    const barLampGeo = new THREE.SphereGeometry(0.65, 6, 6);
    const steadyWhite = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
    const barGeo = new THREE.CylinderGeometry(0.14, 0.14, 1.2, 6);

    for (const ap of AIRPORT_LIST) {
      const len = ap.lengthM;
      const wid = ap.widthM;
      const halfLen = len / 2;
      const halfWid = wid / 2;

      const apGroup = new THREE.Group();
      apGroup.position.set(ap.x, ap.elevationY, ap.z);
      apGroup.rotation.y = ((90 - ap.headingDeg) * Math.PI) / 180;
      this.scene.add(apGroup);

      // Raised runway slab (+0.08m to avoid Z-fighting)
      const runway = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), rwyMat);
      runway.rotation.x = -Math.PI / 2;
      runway.position.y = 0.08;
      runway.receiveShadow = true;
      apGroup.add(runway);

      // Threshold piano keys, aiming points & primary/secondary runway designators
      const keyGeo = new THREE.PlaneGeometry(24, 2.2);
      const keyScale = wid / 46;
      const keyPositionsZ = [-16, -11.5, -7, 7, 11.5, 16].map((z) => z * keyScale);
      for (const endX of [-halfLen + 22, halfLen - 22]) {
        for (const kz of keyPositionsZ) {
          const k = new THREE.Mesh(keyGeo, markMat);
          k.rotation.x = -Math.PI / 2;
          k.position.set(endX, 0.11, kz);
          apGroup.add(k);
        }
      }

      const aimOffset = Math.min(220, len * 0.14);
      const aimGeo = new THREE.PlaneGeometry(34, 4.6);
      for (const ax of [-halfLen + aimOffset, halfLen - aimOffset]) {
        for (const az of [-9 * keyScale, 9 * keyScale]) {
          const a = new THREE.Mesh(aimGeo, markMat);
          a.rotation.x = -Math.PI / 2;
          a.position.set(ax, 0.11, az);
          apGroup.add(a);
        }
      }

      const decalSize = Math.max(16, wid * 0.48);
      const texPrimary = createRunwayDesignatorTexture(ap.runwayPrimary, maxAniso);
      const decalPrimary = new THREE.Mesh(
        new THREE.PlaneGeometry(decalSize, decalSize),
        new THREE.MeshBasicMaterial({ map: texPrimary, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 })
      );
      decalPrimary.rotation.x = -Math.PI / 2;
      decalPrimary.rotation.z = -Math.PI / 2;
      decalPrimary.position.set(-halfLen + 62, 0.12, 0);
      apGroup.add(decalPrimary);

      const texSecondary = createRunwayDesignatorTexture(ap.runwaySecondary, maxAniso);
      const decalSecondary = new THREE.Mesh(
        new THREE.PlaneGeometry(decalSize, decalSize),
        new THREE.MeshBasicMaterial({ map: texSecondary, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 })
      );
      decalSecondary.rotation.x = -Math.PI / 2;
      decalSecondary.rotation.z = Math.PI / 2;
      decalSecondary.position.set(halfLen - 62, 0.12, 0);
      apGroup.add(decalSecondary);

      // Parallel taxiway, connectors & apron north/left of runway
      const taxiZ = -(halfWid + 68);
      const taxiway = new THREE.Mesh(new THREE.PlaneGeometry(len - 160, 20), concreteMat);
      taxiway.rotation.x = -Math.PI / 2;
      taxiway.position.set(0, 0.06, taxiZ);
      apGroup.add(taxiway);

      const mainTaxiLine = new THREE.Mesh(new THREE.PlaneGeometry(len - 200, 0.6), taxiLineMat);
      mainTaxiLine.rotation.x = -Math.PI / 2;
      mainTaxiLine.position.set(0, 0.09, taxiZ);
      apGroup.add(mainTaxiLine);

      const connOffsets = [-len * 0.39, -len * 0.105, len * 0.39];
      const connLen = Math.abs(taxiZ) - halfWid + 8;
      const connCenterZ = -(halfWid + connLen / 2 - 4);
      for (const cx of connOffsets) {
        const conn = new THREE.Mesh(new THREE.PlaneGeometry(18, connLen), concreteMat);
        conn.rotation.x = -Math.PI / 2;
        conn.position.set(cx, 0.055, connCenterZ);
        apGroup.add(conn);

        const connLine = new THREE.Mesh(new THREE.PlaneGeometry(0.55, connLen - 2), taxiLineMat);
        connLine.rotation.x = -Math.PI / 2;
        connLine.position.set(cx, 0.09, connCenterZ);
        apGroup.add(connLine);

        const holdBar = new THREE.Mesh(new THREE.PlaneGeometry(16, 1.3), taxiLineMat);
        holdBar.rotation.x = -Math.PI / 2;
        holdBar.position.set(cx, 0.1, -(halfWid + 11));
        apGroup.add(holdBar);
      }

      const apronW = ap.id === 'LOWI' ? 380 : 250;
      const apronD = ap.id === 'LOWI' ? 126 : 98;
      const apronX = ap.id === 'LOWI' ? -220 : -len * 0.11;
      const apronZ = taxiZ - apronD * 0.52;
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(apronW, apronD), concreteMat);
      apron.rotation.x = -Math.PI / 2;
      apron.position.set(apronX, 0.065, apronZ);
      apGroup.add(apron);

      const standOffsets = ap.id === 'LOWI' ? [-350, -280, -160, -90] : [apronX - 65, apronX, apronX + 65];
      for (const sx of standOffsets) {
        const standLine = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 32), taxiLineMat);
        standLine.rotation.x = -Math.PI / 2;
        standLine.position.set(sx, 0.09, apronZ + 5);
        apGroup.add(standLine);
        const stopBar = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.65), taxiLineMat);
        stopBar.rotation.x = -Math.PI / 2;
        stopBar.position.set(sx, 0.09, apronZ - 11);
        apGroup.add(stopBar);
      }

      // Runway edge lights
      const lightStep = 95;
      const maxSteps = Math.floor((len - 40) / lightStep) + 1;
      const edgeLights = new THREE.InstancedMesh(lightGeo, lightMat, maxSteps * 2 + 4);
      let idx = 0;
      for (let x = -halfLen + 20; x <= halfLen - 20; x += lightStep) {
        _mat4.makeTranslation(x, 0.48, halfWid + 2.2);
        edgeLights.setMatrixAt(idx++, _mat4);
        _mat4.makeTranslation(x, 0.48, -halfWid - 2.2);
        edgeLights.setMatrixAt(idx++, _mat4);
      }
      edgeLights.count = idx;
      edgeLights.computeBoundingSphere();
      apGroup.add(edgeLights);

      // Threshold green & red lights
      const threshLimit = Math.max(12, halfWid - 5);
      for (let z = -threshLimit; z <= threshLimit; z += 6) {
        const gLamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 6, 6), greenMat);
        gLamp.position.set(-halfLen - 2, 0.55, z);
        apGroup.add(gLamp);

        const rLamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 6, 6), redMat);
        rLamp.position.set(halfLen + 2, 0.55, z);
        apGroup.add(rLamp);
      }

      // Terminal with airport accent fascia
      const termW = ap.id === 'LOWI' ? 116 : 74;
      const termZ = apronZ - apronD * 0.5 - 22;
      const terminal = new THREE.Group();
      const termBase = new THREE.Mesh(new THREE.BoxGeometry(termW, 11, 30), wallMat);
      termBase.position.y = 5.5;
      termBase.castShadow = true;
      terminal.add(termBase);

      const termGlass = new THREE.Mesh(new THREE.BoxGeometry(termW - 4, 7.2, 0.9), glassMat);
      termGlass.position.set(0, 6.0, 15.2);
      terminal.add(termGlass);

      const termRoof = new THREE.Mesh(new THREE.BoxGeometry(termW + 10, 1.8, 38), roofMat);
      termRoof.position.y = 11.8;
      terminal.add(termRoof);

      const accentStripe = new THREE.Mesh(
        new THREE.BoxGeometry(termW + 10.4, 0.65, 0.6),
        new THREE.MeshBasicMaterial({ color: ap.accentColor })
      );
      accentStripe.position.set(0, 11.8, 19.1);
      terminal.add(accentStripe);

      for (const gx of ap.id === 'LOWI' ? [-32, 32] : [-18, 18]) {
        const gate = new THREE.Mesh(new THREE.BoxGeometry(5.5, 4.2, 16), wallMat);
        gate.position.set(gx, 2.4, 22);
        terminal.add(gate);
      }
      terminal.position.set(apronX, 0, termZ);
      apGroup.add(terminal);

      if (ap.id === 'LOWI') {
        this.buildAdBillboards(apGroup);
      }

      // Airport Hangars
      const hangarPositions =
        ap.id === 'LOWI' ? [-370, -70, 35] : [apronX - 95, apronX + 95];
      for (const hx of hangarPositions) {
        const hGroup = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(58, 15, 40), wallMat);
        body.position.y = 7.5;
        body.castShadow = true;
        hGroup.add(body);

        const roof = new THREE.Mesh(new THREE.BoxGeometry(61, 2.2, 43), roofMat);
        roof.position.y = 16;
        hGroup.add(roof);

        const door = new THREE.Mesh(new THREE.BoxGeometry(40, 10.5, 0.8), hangarDoorMat);
        door.position.set(0, 5.25, 20.1);
        hGroup.add(door);

        hGroup.position.set(hx, 0, termZ - 4);
        apGroup.add(hGroup);
      }

      // Control Tower
      const tower = new THREE.Group();
      const towerH = ap.id === 'LOWI' ? 34 : 26;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 5.8, towerH, 12), wallMat);
      shaft.position.y = towerH / 2;
      shaft.castShadow = true;
      tower.add(shaft);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 4.8, 3.8, 12), roofMat);
      collar.position.y = towerH + 1;
      tower.add(collar);

      const cab = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 7.2, 7.2, 12), glassMat);
      cab.position.y = towerH + 6.3;
      tower.add(cab);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 9.2, 2.0, 12), roofMat);
      cap.position.y = towerH + 10.8;
      tower.add(cap);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 11, 8), roofMat);
      mast.position.y = towerH + 17;
      tower.add(mast);

      const topBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 8), redMat);
      topBeacon.position.y = towerH + 22.8;
      tower.add(topBeacon);

      const towerX = ap.id === 'LOWI' ? -225 : apronX + 42;
      const towerZ = apronZ - 36;
      tower.position.set(towerX, 0, towerZ);
      apGroup.add(tower);

      // Sky-tag callout above each airport tower for cross-country VFR orientation
      const towerWorld = runwayLocalToWorld(towerX, towerZ, ap);
      const apSprite = createCallsignSprite(`${ap.id} · ${ap.city.toUpperCase()} (${ap.runwayLabel})`, ap.accentColor);
      apSprite.position.set(towerWorld.x, ap.elevationY + towerH + 42, towerWorld.z);
      this.scene.add(apSprite);
      this.airportLabels.push({ sprite: apSprite, airport: ap });

      // Airport windsock (positioned in world space so windToRad rotation is exact)
      const sockWorld = runwayLocalToWorld(-len * 0.35, -(halfWid + 29), ap);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 9, 8), sockPoleMat);
      pole.position.set(sockWorld.x, ap.elevationY + 4.5, sockWorld.z);
      this.scene.add(pole);

      const coneGeo = new THREE.ConeGeometry(1.15, 5.2, 10, 1, true);
      coneGeo.translate(0, 2.6, 0);
      coneGeo.rotateX(Math.PI / 2);
      const sock = new THREE.Mesh(coneGeo, sockMat);
      sock.position.set(sockWorld.x, ap.elevationY + 8.6, sockWorld.z);
      this.scene.add(sock);
      this.windsocks.push(sock);

      // PAPI arrays on left side of both runway ends
      const primaryMats: THREE.MeshBasicMaterial[] = [];
      const secondaryMats: THREE.MeshBasicMaterial[] = [];
      const papiX = halfLen - Math.min(195, len * 0.14);
      for (let i = 0; i < 4; i++) {
        const zOff = halfWid + 8 + i * 6;
        const boxP = new THREE.Mesh(housingGeo, housingMat);
        boxP.position.set(-papiX, 0.85, -zOff);
        apGroup.add(boxP);
        const matP = new THREE.MeshBasicMaterial({ color: i < 2 ? '#ef4444' : '#f8fafc' });
        const lensP = new THREE.Mesh(lensGeo, matP);
        lensP.position.set(-papiX - 1.5, 0.9, -zOff);
        apGroup.add(lensP);
        primaryMats.push(matP);

        const boxS = new THREE.Mesh(housingGeo, housingMat);
        boxS.position.set(papiX, 0.85, zOff);
        apGroup.add(boxS);
        const matS = new THREE.MeshBasicMaterial({ color: i < 2 ? '#ef4444' : '#f8fafc' });
        const lensS = new THREE.Mesh(lensGeo, matS);
        lensS.position.set(papiX + 1.5, 0.9, zOff);
        apGroup.add(lensS);
        secondaryMats.push(matS);
      }
      this.airportPapiArrays.push({ airport: ap, primaryMats, secondaryMats });

      // Approach Lighting System (ALS) extending from both thresholds
      for (const dir of [-1, 1] as const) {
        for (let d = 55; d <= 455; d += 50) {
          const lx = dir * (halfLen + d);
          const isCrossbar = d === 305;
          const zOffsets = isCrossbar ? [-18, -12, -6, 0, 6, 12, 18] : [-4.5, 0, 4.5];
          const flashMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
          this.alsFlashMats.push(flashMat);

          for (const lz of zOffsets) {
            const worldP = runwayLocalToWorld(lx, lz, ap);
            const yRel = groundHeightAt(worldP.x, worldP.z) - ap.elevationY;
            const post = new THREE.Mesh(barGeo, poleMat);
            post.position.set(lx, yRel + 0.6, lz);
            apGroup.add(post);

            const lamp = new THREE.Mesh(barLampGeo, lz === 0 ? flashMat : steadyWhite);
            lamp.position.set(lx, yRel + 1.35, lz);
            apGroup.add(lamp);
          }
        }
      }
    }
  }

  private buildForests(): void {
    const trees = getForestTrees();
    const treeCount = trees.length;
    const crownLowerGeo = new THREE.ConeGeometry(7.2, 18, 7);
    crownLowerGeo.translate(0, 12, 0);
    const crownUpperGeo = new THREE.ConeGeometry(4.8, 15, 7);
    crownUpperGeo.translate(0, 21.5, 0);

    const trunkGeo = new THREE.CylinderGeometry(0.9, 1.35, 7, 5);
    trunkGeo.translate(0, 3.5, 0);

    const foliageMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.94,
      metalness: 0.0,
    });
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#3f2e22',
      roughness: 0.96,
      metalness: 0.0,
    });

    const lowerInst = new THREE.InstancedMesh(crownLowerGeo, foliageMat, treeCount);
    const upperInst = new THREE.InstancedMesh(crownUpperGeo, foliageMat, treeCount);
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);

    let placed = 0;
    for (const t of trees) {
      _mat4.makeScale(t.scaleXZ, t.scaleY, t.scaleXZ);
      _mat4.setPosition(t.x, t.y - 0.6, t.z);
      lowerInst.setMatrixAt(placed, _mat4);
      upperInst.setMatrixAt(placed, _mat4);
      trunkInst.setMatrixAt(placed, _mat4);

      _color.setRGB(t.colorR1, t.colorG1, t.colorB1, THREE.SRGBColorSpace);
      lowerInst.setColorAt(placed, _color);
      _color.setRGB(t.colorR2, t.colorG2, t.colorB2, THREE.SRGBColorSpace);
      upperInst.setColorAt(placed, _color);
      placed++;
    }

    lowerInst.count = placed;
    upperInst.count = placed;
    trunkInst.count = placed;
    lowerInst.computeBoundingSphere();
    upperInst.computeBoundingSphere();
    trunkInst.computeBoundingSphere();
    if (lowerInst.instanceColor) lowerInst.instanceColor.needsUpdate = true;
    if (upperInst.instanceColor) upperInst.instanceColor.needsUpdate = true;
    this.scene.add(trunkInst);
    this.scene.add(lowerInst);
    this.scene.add(upperInst);
  }

  private buildClouds(): THREE.Group {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.98,
      metalness: 0,
      transparent: true,
      opacity: 0.88,
    });
    this.cloudMat = mat;
    const puffGeo = new THREE.SphereGeometry(1, 10, 8);

    let seed = 109;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };

    for (let i = 0; i < 48; i++) {
      const c = new THREE.Group();
      const puffs = 4 + Math.floor(rand() * 3);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, mat);
        const rx = 85 + rand() * 120;
        const ry = 26 + rand() * 32;
        const rz = 65 + rand() * 90;
        m.scale.set(rx, ry, rz);
        m.position.set((p - puffs * 0.5) * 90, rand() * 18, (rand() - 0.5) * 45);
        c.add(m);
      }
      c.position.set((rand() - 0.5) * 21000, 960 + rand() * 780, (rand() - 0.5) * 16500);
      group.add(c);
    }
    return group;
  }

  /** Initialize 3 live AI air traffic aircraft flying authentic LOWI traffic patterns. */
  private initAiTrafficRigs(): void {
    for (const ai of this.aiTraffic) {
      const rig = buildAircraftMesh(AIRCRAFT_SPECS[ai.aircraft], ai.color);
      const label = createCallsignSprite(`KI · ${ai.callsign}`, ai.color);
      this.scene.add(rig.root);
      this.scene.add(label);
      this.aiRigs.set(ai.id, { rig, label });
    }
  }

  /** Initialize LOWI Polizei-1 interceptor jet with flashing red/blue rooftop beacons. */
  private initPoliceUnitVisual(): void {
    this.policeRig = buildAircraftMesh(AIRCRAFT_SPECS.alpenjet, '#38bdf8');
    // Dark navy fuselage paint on main hull meshes where appropriate while keeping canopy/stabs readable
    const beaconGeo = new THREE.SphereGeometry(0.45, 8, 8);
    this.policeRedStrobe = new THREE.Mesh(beaconGeo, new THREE.MeshBasicMaterial({ color: '#ef4444' }));
    this.policeRedStrobe.position.set(-0.55, 1.35, -0.35);
    this.policeRig.root.add(this.policeRedStrobe);

    this.policeBlueStrobe = new THREE.Mesh(beaconGeo, new THREE.MeshBasicMaterial({ color: '#3b82f6' }));
    this.policeBlueStrobe.position.set(0.55, 1.35, -0.35);
    this.policeRig.root.add(this.policeBlueStrobe);

    this.policeLabel = createCallsignSprite('POLIZEI-1', '#38bdf8');
    this.scene.add(this.policeRig.root);
    this.scene.add(this.policeLabel);
  }

  private attachPlayerShieldMesh(): void {
    const geo = new THREE.SphereGeometry(Math.max(5.8, this.spec.wingSpanM * 0.58), 16, 12);
    const mat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.11,
      wireframe: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.24,
      wireframe: true,
      depthWrite: false,
    });
    this.shieldMesh = new THREE.Mesh(geo, mat);
    const innerWire = new THREE.Mesh(geo, ringMat);
    innerWire.scale.setScalar(1.015);
    this.shieldMesh.add(innerWire);
    this.shieldMesh.visible = false;
    this.playerRig.root.add(this.shieldMesh);
  }

  private updatePapiVisuals(ils: IlsGuidance): void {
    for (const entry of this.airportPapiArrays) {
      const isTarget = entry.airport.id === ils.airportId;
      for (let i = 0; i < 4; i++) {
        const colorPrimary =
          isTarget && ils.activeRunway === entry.airport.runwayPrimary
            ? ils.papi[i] === 'white'
              ? '#f8fafc'
              : '#ef4444'
            : i < 2
              ? '#f8fafc'
              : '#ef4444';
        const colorSecondary =
          isTarget && ils.activeRunway === entry.airport.runwaySecondary
            ? ils.papi[i] === 'white'
              ? '#f8fafc'
              : '#ef4444'
            : i < 2
              ? '#f8fafc'
              : '#ef4444';
        if (entry.primaryMats[i]) entry.primaryMats[i].color.set(colorPrimary);
        if (entry.secondaryMats[i]) entry.secondaryMats[i].color.set(colorSecondary);
      }
    }

    // Sequenced rabbit strobe wave along ALS approach bars toward threshold
    if (this.alsFlashMats.length > 0) {
      const activeIdx = Math.floor(this.simTimeSec * 8) % 9;
      for (let i = 0; i < this.alsFlashMats.length; i++) {
        const step = 8 - (i % 9);
        this.alsFlashMats[i].color.set(step === activeIdx ? '#38bdf8' : '#fef08a');
      }
    }
  }

  private updateAiTrafficVisuals(dt: number): void {
    this.aiTraffic = updateAiTraffic(this.simTimeSec);
    for (const ai of this.aiTraffic) {
      const entry = this.aiRigs.get(ai.id);
      if (!entry) continue;
      entry.rig.root.position.set(ai.x, ai.y, ai.z);
      entry.rig.root.quaternion.set(ai.qx, ai.qy, ai.qz, ai.qw);
      entry.rig.gearGroup.visible = ai.aircraft === 'helicopter' || ai.gearDown;
      for (const p of entry.rig.propellers) {
        p.rotation.z += 42 * dt;
      }
      if (entry.rig.mainRotor) {
        entry.rig.mainRotor.rotation.y += 28 * dt;
      }
      if (entry.rig.tailRotor) {
        entry.rig.tailRotor.rotation.x += 42 * dt;
      }
      if (entry.rig.afterburner) {
        entry.rig.afterburner.visible = true;
        entry.rig.afterburner.scale.set(0.85, 0.85, 0.9);
      }
      entry.rig.beacon.visible = Math.floor((this.simTimeSec * 1000) / 500 + ai.x * 0.01) % 2 === 0;

      const distToCam = this.camera.position.distanceTo(entry.rig.root.position);
      const showLabel = this.phase !== 'title' && distToCam >= 28 && distToCam <= 4200;
      entry.label.visible = showLabel;
      if (showLabel) {
        const w = Math.max(2.8, Math.min(24, distToCam * 0.062));
        entry.label.scale.set(w, w * 0.25, 1);
        entry.label.position.set(ai.x, ai.y + 4.8 + distToCam * 0.014, ai.z);
      }
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')
    ) {
      return;
    }

    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startFlight('runway');
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing') {
        this.setPhase('paused');
      } else if (this.phase === 'paused') {
        this.setPhase('playing');
      }
      return;
    }

    if (this.phase !== 'playing') {
      if (this.phase === 'gameover' && (code === 'Enter' || code === 'KeyR')) {
        this.startFlight('runway');
      }
      return;
    }

    // Verwalter mode: only allow Pause & Mute (zero aircraft controls)
    if (this.managerMode) {
      if (!e.repeat && code === 'KeyM') {
        this.audio.toggleMute();
      }
      return;
    }

    // One-shot edge actions (ignore repeat)
    if (!e.repeat) {
      if (code === 'KeyG') {
        this.toggleGear();
      } else if (code === 'KeyF') {
        this.cycleFlaps();
      } else if (code === 'KeyC') {
        this.cycleCamera();
      } else if (code === 'KeyR') {
        this.startFlight('runway');
      } else if (code === 'KeyM') {
        this.audio.toggleMute();
      } else if (code === 'KeyZ') {
        this.toggleAutopilot();
      } else if (code === 'KeyX') {
        this.deployFlares();
      } else if (code === 'KeyK') {
        this.toggleSpoilers();
      } else if (code === 'KeyU') {
        this.toggleReverseThrust();
      } else if (code === 'KeyH') {
        this.toggleParkingBrake();
      } else if (code === 'KeyN') {
        this.toggleEngineMaster();
      } else if (code === 'KeyL') {
        this.setLight('landing', !this.lights.landing);
      } else if (code === 'KeyJ') {
        this.triggerFireExtinguisher();
      } else if (code === 'KeyI') {
        this.togglePitotHeat();
      } else if (code === 'KeyY') {
        this.setControlProfile({ mouseYoke: !this.controlProfile.mouseYoke });
      } else if (code === 'BracketRight' || code === 'KeyT') {
        this.adjustTrimPitch(0.1);
      } else if (code === 'BracketLeft' || code === 'KeyV') {
        this.adjustTrimPitch(-0.1);
      } else if (code === 'KeyO') {
        this.dropWater();
      }
    }

    this.heldKeys.add(code);
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.controlProfile.mouseYoke || this.phase !== 'playing' || this.managerMode) {
      return;
    }
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const nx = ((e.clientX / w) - 0.5) * 2;
    const ny = ((e.clientY / h) - 0.5) * 2;
    const applyDeadzone = (v: number) => {
      const av = Math.abs(v);
      if (av < 0.06) return 0;
      return Math.sign(v) * Math.min(1, (av - 0.06) / 0.84);
    };
    this.mouseYokeNorm.x = applyDeadzone(nx);
    this.mouseYokeNorm.y = applyDeadzone(ny);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private onWindowBlur = (): void => {
    this.heldKeys.clear();
    this.mouseYokeNorm.x = 0;
    this.mouseYokeNorm.y = 0;
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.heldKeys.clear();
    }
  };

  public handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public setStartAirport(airportId: AirportId): void {
    if (!AIRPORTS[airportId]) return;
    this.startAirportId = airportId;
    const ap = AIRPORTS[airportId];
    this.apTargets.headingDeg = ap.headingDeg;
    if (this.phase === 'title') {
      this.state = createInitialFlightState(this.spec, 'runway', airportId);
      this.apTargets.altitudeM = ap.elevationY + 320;
      this.syncAircraftVisual(0);
      this.updateCamera(0);
      this.renderer.render(this.scene, this.camera);
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public getStartAirport(): AirportId {
    return this.startAirportId;
  }

  public setNavAirport(airportId: AirportId | null): void {
    this.navAirportId = airportId && AIRPORTS[airportId] ? airportId : null;
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public getNavAirport(): AirportId | null {
    return this.navAirportId;
  }

  public startFlight(
    mode: 'runway' | 'airborne' = 'runway',
    skipAudioUnlock = false,
    airportId?: AirportId
  ): void {
    if (!skipAudioUnlock) {
      this.audio.unlock();
    }
    if (airportId && AIRPORTS[airportId]) {
      this.startAirportId = airportId;
    }
    const ap = AIRPORTS[this.startAirportId];
    this.heldKeys.clear();
    this.state = createInitialFlightState(this.spec, mode, this.startAirportId);
    this.autopilotMode = 'off';
    this.activeSabotage = null;
    this.landingReport = null;
    this.controls = {
      pitch: 0,
      roll: 0,
      yaw: 0,
      throttle: mode === 'airborne' ? (this.spec.isHelicopter ? 0.58 : 0.42) : 0.14,
      flaps: mode === 'airborne' ? 0.5 : 0,
      gearDown: true,
      brakes: false,
      trimPitch: 0,
      spoilers: false,
      reverseThrust: false,
      parkingBrake: false,
      engineMaster: true,
      pitotHeat: this.pitotHeat,
      faults: {
        engine_failure: false,
        hydraulics: false,
        pitot_icing: false,
        electrical: false,
        rudder_jam: false,
        gear_jam: false,
        brake_damage: false,
      },
    };
    this.faults = {
      engine_failure: false,
      hydraulics: false,
      pitot_icing: false,
      electrical: false,
      rudder_jam: false,
      gear_jam: false,
      brake_damage: false,
    };
    this.nextRandomFaultAtSec = this.simTimeSec + 32 + Math.random() * 35;
    this.extinguisherCharges = 2;
    this.lowFuelWarned = false;
    this.fuelEmptyWarned = false;
    this.prevAglM = this.state.aglM;
    this.wildfireExtinguished = false;
    this.missionStartTimeSec = this.simTimeSec;
    this.apTargets = {
      headingDeg: ap.headingDeg,
      altitudeM:
        mode === 'airborne'
          ? Math.max(ap.elevationY + 120, Math.round(this.state.altitudeM))
          : ap.elevationY + 320,
      speedKt:
        this.spec.id === 'alpenjet'
          ? 210
          : this.spec.id === 'airliner'
            ? 145
            : this.spec.id === 'extra330'
              ? 105
              : this.spec.isHelicopter
                ? 85
                : 88,
    };
    this.mouseYokeNorm = { x: 0, y: 0 };
    this.prevOnGround = this.state.onGround;
    this.prevWaterExtinguished = false;
    this.lastHudLandingGrade = null;
    this.wantedLevel = 0;
    this.takeoffClearance = mode === 'airborne' ? 'granted' : 'none';
    this.landingClearance = 'none';
    this.takeoffViolationIssued = mode === 'airborne';
    this.collisionCooldownMap.clear();
    this.policeBustCooldownUntilSec = 0;
    this.policeUnit = createInitialPoliceUnit();
    this.trauma = 0;
    this.startBannerTime = performance.now();

    if (this.managerMode) {
      this.cameraMode = 'tower';
      this.playerRig.root.visible = false;
      this.contactShadow.visible = false;
    } else {
      // Place chase camera directly behind aircraft for seamless transition
      _quatA.set(this.state.qx, this.state.qy, this.state.qz, this.state.qw);
      _vec3A.set(0, 4.2, 16).applyQuaternion(_quatA).add(_vec3B.set(this.state.x, this.state.y, this.state.z));
      this.camPos.copy(_vec3A);
      this.camLook.set(this.state.x, this.state.y + 1.0, this.state.z);
    }

    this.setPhase('playing');
    this.syncAircraftVisual(0);
    this.updateCamera(0);
    this.renderer.render(this.scene, this.camera);
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public setPhase(next: GamePhase): void {
    this.phase = next;
    document.body.dataset.state = next;
    if (next !== 'playing') {
      this.heldKeys.clear();
      this.audio.updateContinuous(0, 0, false, !this.spec.propellerDriven, false, 0);
    }
    this.callbacks.onPhaseChange(next, this.buildSnapshot());
  }

  public setAircraft(id: AircraftId): void {
    if (this.spec.id === id) return;
    this.spec = AIRCRAFT_SPECS[id];
    this.scene.remove(this.playerRig.root);
    this.playerRig = buildAircraftMesh(this.spec);
    this.attachPlayerShieldMesh();
    this.scene.add(this.playerRig.root);

    if (this.phase === 'title') {
      this.state = createInitialFlightState(this.spec, 'runway', this.startAirportId);
      this.syncAircraftVisual(0);
      this.updateCamera(0);
      this.renderer.render(this.scene, this.camera);
    } else {
      this.startFlight(this.state.onGround ? 'runway' : 'airborne');
    }
  }

  public setWeather(weather: WeatherState): void {
    this.weather = { ...weather };
    this.applyEnvironmentFog();
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  private applyEnvironmentFog(): void {
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (!fog) return;
    const baseDensity =
      this.timeOfDay === 'day' ? 0.000095 : this.timeOfDay === 'dusk' ? 0.00014 : 0.00016;
    const weatherFog = this.weather.fogDensity ?? 0;
    fog.density = Math.max(baseDensity, weatherFog);

    const precip = this.weather.precipitation ?? 'none';
    if (this.timeOfDay === 'day') {
      if (precip === 'snow') {
        fog.color.set('#cbd5e1');
        (this.scene.background as THREE.Color).set('#94a3b8');
      } else if (precip === 'rain') {
        fog.color.set('#64748b');
        (this.scene.background as THREE.Color).set('#475569');
      } else {
        fog.color.set('#b8d4ec');
        (this.scene.background as THREE.Color).set('#7eb3e0');
      }
    }
  }

  private initPrecipitationPool(): void {
    this.precipGroup = new THREE.Group();
    this.precipGroup.visible = false;
    const geo = new THREE.BoxGeometry(0.14, 1.3, 0.14);
    const mat = new THREE.MeshBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    for (let i = 0; i < 140; i++) {
      const m = new THREE.Mesh(geo, mat);
      const dx = (Math.random() - 0.5) * 85;
      const dy = (Math.random() - 0.5) * 48;
      const dz = (Math.random() - 0.5) * 85;
      m.position.set(dx, dy, dz);
      this.precipGroup.add(m);
      this.precipItems.push({
        mesh: m,
        speed: 18 + Math.random() * 14,
        dx,
        dz,
      });
    }
    this.scene.add(this.precipGroup);
  }

  private updatePrecipitationVisuals(dt: number): void {
    if (!this.precipGroup) return;
    const mode = this.weather.precipitation ?? 'none';
    if (mode === 'none') {
      this.precipGroup.visible = false;
      this.precipMode = 'none';
      return;
    }
    this.precipGroup.visible = true;
    if (this.precipMode !== mode) {
      this.precipMode = mode;
      const isSnow = mode === 'snow';
      for (const item of this.precipItems) {
        const mat = item.mesh.material as THREE.MeshBasicMaterial;
        mat.color.set(isSnow ? '#f8fafc' : '#bae6fd');
        mat.opacity = isSnow ? 0.8 : 0.48;
        item.mesh.scale.set(isSnow ? 1.8 : 0.8, isSnow ? 0.25 : 1.35, isSnow ? 1.8 : 0.8);
      }
    }
    this.precipGroup.position.copy(this.camera.position);
    const fallMult = mode === 'snow' ? 0.26 : 1.45;
    const windRad = (this.weather.windDirDeg * Math.PI) / 180;
    const windVx = -Math.sin(windRad) * this.weather.windSpeedMs * 0.4;
    const windVz = Math.cos(windRad) * this.weather.windSpeedMs * 0.4;
    for (let i = 0; i < this.precipItems.length; i++) {
      const it = this.precipItems[i];
      it.mesh.position.y -= it.speed * fallMult * dt;
      it.mesh.position.x += (windVx + (mode === 'snow' ? Math.sin(this.simTimeSec * 2 + i) * 1.4 : 0)) * dt;
      it.mesh.position.z += windVz * dt;
      if (it.mesh.position.y < -22) {
        it.mesh.position.set((Math.random() - 0.5) * 85, 24, (Math.random() - 0.5) * 85);
      }
    }
  }

  private initWildfireSite(): void {
    this.wildfireGroup = new THREE.Group();
    const gy = groundHeightAt(DEFAULT_WILDFIRE_SITE.x, DEFAULT_WILDFIRE_SITE.z);
    this.wildfireGroup.position.set(DEFAULT_WILDFIRE_SITE.x, gy, DEFAULT_WILDFIRE_SITE.z);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(42, 48, 32),
      new THREE.MeshBasicMaterial({ color: '#f97316', side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.2;
    this.wildfireGroup.add(ring);

    const flameGeo = new THREE.ConeGeometry(8, 26, 7);
    flameGeo.translate(0, 13, 0);
    for (let i = 0; i < 9; i++) {
      const ang = (Math.PI * 2 * i) / 9;
      const r = 10 + (i % 3) * 14;
      const fMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#f97316' : '#ef4444',
        transparent: true,
        opacity: 0.9,
      });
      const cone = new THREE.Mesh(flameGeo, fMat);
      cone.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
      this.wildfireGroup.add(cone);
      this.wildfireFlames.push(cone);
    }

    const label = createCallsignSprite('WALDBRAND · ABWURFZONE', '#fb923c');
    label.position.set(0, 58, 0);
    label.scale.set(78, 19.5, 1);
    this.wildfireGroup.add(label);

    this.wildfireGroup.visible = false;
    this.scene.add(this.wildfireGroup);
  }

  private initPoliceBlockade(): void {
    this.policeBlockadeGroup = new THREE.Group();
    const coneGeo = new THREE.ConeGeometry(1.4, 3.6, 8);
    coneGeo.translate(0, 1.8, 0);
    const barMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const beaconGeo = new THREE.SphereGeometry(0.75, 8, 8);

    for (let i = 0; i < 4; i++) {
      const cone = new THREE.Mesh(coneGeo, i % 2 === 0 ? barMat : new THREE.MeshBasicMaterial({ color: '#3b82f6' }));
      cone.position.set(-14 + i * 9.5, 0, 0);
      this.policeBlockadeGroup.add(cone);

      const beacon = new THREE.Mesh(
        beaconGeo,
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? '#ef4444' : '#38bdf8' })
      );
      beacon.position.set(-14 + i * 9.5, 4.1, 0);
      this.policeBlockadeGroup.add(beacon);
      this.blockadeCones.push(beacon);
    }
    this.policeBlockadeGroup.visible = false;
    this.scene.add(this.policeBlockadeGroup);
  }

  public acceptMission(mission: FlightMission): void {
    if (this.managerMode) return;
    this.activeMission = { ...mission };
    this.missionStartTimeSec = this.simTimeSec;
    this.wildfireExtinguished = false;
    this.state.waterTankPct = 0;
    if (mission.type === 'firefighting') {
      this.navAirportId = null;
      this.audio.speakCallout('Löschflug aktiv! Wasser am Inn-See aufnehmen.', 'mission_fire', 4);
    } else {
      this.navAirportId = mission.toAirport;
      this.audio.speakCallout(`Auftrag angenommen: Ziel ${mission.toAirport}`, 'mission_route', 4);
    }
    this.audio.playClearanceChime();
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public abandonMission(): void {
    this.activeMission = null;
    this.wildfireExtinguished = false;
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public dropWater(): boolean {
    if (this.managerMode) return false;
    if (this.state.onGround || this.state.waterTankPct < 20) {
      this.audio.playViolationAlert();
      return false;
    }
    this.state.waterTankPct = 0;
    this.spawnFlareBurst(this.state.x, this.state.y - 2, this.state.z, '#bae6fd', 26);
    this.audio.playTone(320, 0.25, 'sine', 0.16, 150);

    if (
      this.activeMission?.type === 'firefighting' &&
      this.activeMission.wildfire &&
      !this.wildfireExtinguished &&
      isOverWildfireZone(this.state.x, this.state.z, this.state.aglM, this.activeMission.wildfire)
    ) {
      this.wildfireExtinguished = true;
      const elapsed = Math.max(1, this.simTimeSec - this.missionStartTimeSec);
      const reward = computeMissionReward(this.activeMission, elapsed, 'Perfekt');
      const finished = this.activeMission;
      this.activeMission = null;
      this.audio.playClearanceChime();
      this.audio.speakCallout('Waldbrand gelöscht! Hervorragender Abwurf!', 'fire_out', 4, true);
      this.callbacks.onMissionComplete?.(finished, reward);
    } else {
      this.callbacks.onFuelAlert?.('Wasser abgeworfen – über dem Waldbrand direkt abwerfen!');
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return true;
  }

  public refuelAndRepair(chargeOk = true): boolean {
    if (this.managerMode || !chargeOk) return false;
    if (!canRefuelAndService(this.state.onGround, this.state.groundSpeedKt)) {
      this.audio.playViolationAlert();
      this.callbacks.onFaultAlert?.('blocked', 'Tanken & Wartung nur am Boden im Stillstand (< 12 kt)!');
      return false;
    }
    this.state.fuelPct = 100;
    this.lowFuelWarned = false;
    this.fuelEmptyWarned = false;
    this.extinguisherCharges = 2;
    this.state.onFire = false;
    this.state.fireCountdownSec = 0;
    this.faults = {
      engine_failure: false,
      hydraulics: false,
      pitot_icing: false,
      electrical: false,
      rudder_jam: false,
      gear_jam: false,
      brake_damage: false,
    };
    this.controls.faults = { ...this.faults };
    this.audio.playClearanceChime();
    this.audio.speakCallout('Tanken und Wartung abgeschlossen!', 'service_ok', 4);
    this.callbacks.onFaultAlert?.('repaired', 'Vollgetankt (100%) & alle Systeme gewartet');
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return true;
  }

  public setThrottle(value: number): void {
    if (this.managerMode) return;
    this.controls.throttle = Math.max(0, Math.min(1, value));
  }

  public toggleGear(): void {
    if (this.managerMode) return;
    if (this.spec.isHelicopter) {
      this.controls.gearDown = true;
      return;
    }
    if (this.faults.gear_jam || this.faults.hydraulics) {
      this.audio.playViolationAlert();
      this.callbacks.onFaultAlert?.('blocked', 'Störung: Fahrwerk klemmt!');
      return;
    }
    this.controls.gearDown = !this.controls.gearDown;
    this.audio.playGearToggle(this.controls.gearDown);
  }

  public cycleFlaps(): void {
    if (this.managerMode) return;
    if (this.faults.hydraulics) {
      this.audio.playViolationAlert();
      this.callbacks.onFaultAlert?.('blocked', 'Störung: Hydraulik-Leck – Klappen blockiert!');
      return;
    }
    this.controls.flaps = this.controls.flaps >= 0.99 ? 0 : this.controls.flaps >= 0.49 ? 1 : 0.5;
    this.audio.playFlap();
  }

  public setTrimPitch(value: number): void {
    if (this.managerMode) return;
    this.controls.trimPitch = Math.max(-1, Math.min(1, Math.round(value * 100) / 100));
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public adjustTrimPitch(delta: number): void {
    if (this.managerMode) return;
    this.setTrimPitch((this.controls.trimPitch ?? 0) + delta);
  }

  public toggleSpoilers(): boolean {
    if (this.managerMode) return false;
    const next = !Boolean(this.controls.spoilers);
    this.controls.spoilers = next;
    this.audio.playFlap();
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return next;
  }

  public toggleReverseThrust(): boolean {
    if (this.managerMode) return false;
    const next = !Boolean(this.controls.reverseThrust);
    this.controls.reverseThrust = next;
    this.audio.playGearToggle(!next);
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return next;
  }

  public toggleParkingBrake(): boolean {
    if (this.managerMode) return false;
    const next = !Boolean(this.controls.parkingBrake);
    this.controls.parkingBrake = next;
    this.audio.playTone(next ? 240 : 180, 0.08, 'triangle', 0.14);
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return next;
  }

  public toggleEngineMaster(): boolean {
    if (this.managerMode) return false;
    const next = !(this.controls.engineMaster ?? true);
    this.controls.engineMaster = next;
    this.audio.playTone(next ? 420 : 140, 0.18, 'sawtooth', 0.14, next ? 620 : 70);
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return next;
  }

  public triggerFireExtinguisher(): boolean {
    if (this.managerMode) return false;
    if (!this.state.onFire || this.extinguisherCharges <= 0) return false;
    this.extinguisherCharges -= 1;
    this.state.onFire = false;
    this.state.fireCountdownSec = 0;
    this.audio.playClearanceChime();
    this.spawnFlareBurst(this.state.x, this.state.y, this.state.z, '#e2e8f0', 22);
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return true;
  }

  public setLight(key: keyof ExteriorLightsState, enabled: boolean): void {
    this.lights = { ...this.lights, [key]: enabled };
    this.audio.playTone(enabled ? 740 : 520, 0.06, 'sine', 0.1);
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public setAutopilotTargets(partial: Partial<AutopilotTargets>): void {
    if (this.managerMode) return;
    this.apTargets = {
      headingDeg:
        partial.headingDeg !== undefined
          ? ((Math.round(partial.headingDeg) % 360) + 360) % 360
          : this.apTargets.headingDeg,
      altitudeM:
        partial.altitudeM !== undefined
          ? Math.max(60, Math.min(2500, Math.round(partial.altitudeM)))
          : this.apTargets.altitudeM,
      speedKt:
        partial.speedKt !== undefined
          ? Math.max(55, Math.min(320, Math.round(partial.speedKt)))
          : this.apTargets.speedKt,
    };
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public setControlProfile(partial: Partial<ControlProfile>): void {
    if (this.managerMode) return;
    this.controlProfile = {
      sensitivity:
        partial.sensitivity !== undefined
          ? Math.max(0.4, Math.min(1.6, Math.round(partial.sensitivity * 20) / 20))
          : this.controlProfile.sensitivity,
      mouseYoke: partial.mouseYoke ?? this.controlProfile.mouseYoke,
    };
    if (!this.controlProfile.mouseYoke) {
      this.mouseYokeNorm = { x: 0, y: 0 };
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public triggerFault(id: TechnicalFaultId): void {
    if (this.managerMode) return;
    if (id === 'pitot_icing' && this.pitotHeat) {
      this.pitotHeat = false;
      this.controls.pitotHeat = false;
    }
    this.faults = { ...this.faults, [id]: true };
    this.controls.faults = { ...this.faults };
    if (id === 'electrical') {
      this.autopilotMode = 'off';
      this.controls.brakes = false;
    }
    this.trauma = Math.min(1, this.trauma + 0.38);
    this.audio.playViolationAlert();
    const meta = TECHNICAL_FAULTS_CATALOG[id];
    this.callbacks.onFaultAlert?.(id, `STÖRUNG: ${meta.label} — ${meta.description}`);
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public clearFault(id: TechnicalFaultId): void {
    if (!this.faults[id]) return;
    if (!canRepairFaults(this.state.onGround)) {
      this.audio.playViolationAlert();
      this.callbacks.onFaultAlert?.('blocked', 'Reparatur im Flug nicht möglich – erst landen!');
      return;
    }
    this.faults = { ...this.faults, [id]: false };
    this.controls.faults = { ...this.faults };
    this.audio.playClearanceChime();
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public toggleFault(id: TechnicalFaultId): boolean {
    if (this.faults[id]) {
      this.clearFault(id);
      return Boolean(this.faults[id]);
    }
    this.triggerFault(id);
    return true;
  }

  public repairAllFaults(): void {
    if (!canRepairFaults(this.state.onGround)) {
      this.audio.playViolationAlert();
      this.callbacks.onFaultAlert?.('blocked', 'Reparatur im Flug nicht möglich – erst landen!');
      return;
    }
    this.faults = {
      engine_failure: false,
      hydraulics: false,
      pitot_icing: false,
      electrical: false,
      rudder_jam: false,
      gear_jam: false,
      brake_damage: false,
    };
    this.controls.faults = { ...this.faults };
    this.audio.playClearanceChime();
    this.callbacks.onFaultAlert?.('repaired', 'Alle technischen Störungen behoben');
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public setRandomFailures(enabled: boolean): void {
    this.randomFailures = enabled;
    if (enabled) {
      this.nextRandomFaultAtSec = this.simTimeSec + 28 + Math.random() * 32;
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public togglePitotHeat(): boolean {
    if (this.managerMode) return false;
    this.pitotHeat = !this.pitotHeat;
    this.controls.pitotHeat = this.pitotHeat;
    this.audio.playTone(this.pitotHeat ? 680 : 440, 0.08, 'sine', 0.12);
    if (this.pitotHeat && this.faults.pitot_icing) {
      this.faults = { ...this.faults, pitot_icing: false };
      this.controls.faults = { ...this.faults };
      this.callbacks.onFaultAlert?.('repaired', 'Pitot-Heizung AN: Fahrtmesser wieder aktiv');
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return this.pitotHeat;
  }

  private buildAdBillboards(parent: THREE.Object3D = this.scene): void {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6, metalness: 0.5 });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.5, metalness: 0.4 });
    const positions: Array<{ x: number; z: number; rotY: number }> = [
      { x: -305, z: -148, rotY: 0.14 },
      { x: -125, z: -148, rotY: -0.14 },
    ];

    for (const pos of positions) {
      const group = new THREE.Group();
      for (const px of [-14, 14]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.55, 11, 8), poleMat);
        leg.position.set(px, 5.5, 0);
        group.add(leg);
      }
      const frame = new THREE.Mesh(new THREE.BoxGeometry(36, 11.5, 1.3), frameMat);
      frame.position.set(0, 14, 0);
      group.add(frame);

      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const faceMat = new THREE.MeshBasicMaterial({ map: tex });
        const front = new THREE.Mesh(new THREE.PlaneGeometry(34, 10), faceMat);
        front.position.set(0, 14, 0.72);
        group.add(front);
        const back = new THREE.Mesh(new THREE.PlaneGeometry(34, 10), faceMat);
        back.position.set(0, 14, -0.72);
        back.rotation.y = Math.PI;
        group.add(back);
        this.adBillboards.push({ canvas, ctx, tex });
      }
      group.position.set(pos.x, 0, pos.z);
      group.rotation.y = pos.rotY;
      parent.add(group);
    }
    this.setAdTariffs([]);
  }

  public setAdTariffs(tariffs: AdTariff[]): void {
    const active = tariffs.filter((t) => t.active);
    this.adBillboards.forEach((board, idx) => {
      const { canvas, ctx, tex } = board;
      const tariff = active[idx % Math.max(1, active.length)];
      ctx.fillStyle = '#091322';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const accent = tariff?.color || '#f59e0b';
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, canvas.width, 10);
      ctx.fillRect(0, canvas.height - 6, canvas.width, 6);

      if (tariff) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(tariff.name.toUpperCase(), canvas.width / 2, 46);

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 52px sans-serif';
        ctx.fillText(tariff.sponsor, canvas.width / 2, 104);

        ctx.fillStyle = accent;
        ctx.font = 'bold 22px monospace';
        ctx.fillText(`TARIF € ${tariff.ratePerMin} / MIN · LOWI`, canvas.width / 2, 138);
      } else {
        ctx.fillStyle = '#f59e0b';
        ctx.font = 'bold 28px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('WERBEFLÄCHE FREI', canvas.width / 2, 76);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '20px sans-serif';
        ctx.fillText('Innsbruck Airport LOWI', canvas.width / 2, 114);
      }
      tex.needsUpdate = true;
    });
  }

  public setManagerMode(enabled: boolean): void {
    this.managerMode = enabled;
    this.heldKeys.clear();
    if (enabled) {
      this.autopilotMode = 'off';
      this.cameraMode = 'tower';
      this.audio.updateContinuous(0, 0, false, false, false, 0);
      this.playerRig.root.visible = false;
      this.contactShadow.visible = false;
      this.updateCamera(0);
      this.renderer.render(this.scene, this.camera);
    } else {
      if (this.cameraMode === 'tower') {
        this.cameraMode = 'chase';
      }
      this.playerRig.root.visible = this.cameraMode !== 'cockpit';
      this.contactShadow.visible = true;
      this.updateCamera(0);
      this.renderer.render(this.scene, this.camera);
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public cycleCamera(): void {
    if (this.managerMode) return;
    this.cameraMode =
      this.cameraMode === 'chase'
        ? 'cockpit'
        : this.cameraMode === 'cockpit'
          ? 'orbit'
          : this.cameraMode === 'orbit'
            ? 'tower'
            : 'chase';
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = this.managerMode ? 'tower' : mode;
    this.updateCamera(0);
    this.renderer.render(this.scene, this.camera);
  }

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public toggleAutopilot(): boolean {
    if (this.managerMode) return false;
    if (this.faults.electrical) {
      this.autopilotMode = 'off';
      this.audio.playViolationAlert();
      this.callbacks.onFaultAlert?.('blocked', 'Autopilot ausgefallen (Elektrik-Störung)!');
      this.callbacks.onHudUpdate(this.buildSnapshot());
      return false;
    }
    this.autopilotMode = this.autopilotMode === 'off' ? 'ils' : 'off';
    if (this.autopilotMode === 'off') {
      this.controls.brakes = false;
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return this.autopilotMode !== 'off';
  }

  public setAutopilot(enabled: boolean): void {
    if (this.managerMode) return;
    if (enabled && this.faults.electrical) {
      this.autopilotMode = 'off';
      this.audio.playViolationAlert();
      this.callbacks.onFaultAlert?.('blocked', 'Autopilot ausgefallen (Elektrik-Störung)!');
      this.callbacks.onHudUpdate(this.buildSnapshot());
      return;
    }
    this.autopilotMode = enabled ? 'ils' : 'off';
    if (this.autopilotMode === 'off') {
      this.controls.brakes = false;
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public setAutopilotMode(mode: AutopilotMode): void {
    if (this.managerMode) return;
    if (mode !== 'off' && this.faults.electrical) {
      this.autopilotMode = 'off';
      this.audio.playViolationAlert();
      this.callbacks.onFaultAlert?.('blocked', 'Autopilot ausgefallen (Elektrik-Störung)!');
      this.callbacks.onHudUpdate(this.buildSnapshot());
      return;
    }
    this.autopilotMode = mode;
    if (this.autopilotMode === 'off') {
      this.controls.brakes = false;
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public isAutopilot(): boolean {
    return this.autopilotMode !== 'off';
  }

  public setSelectedTargetId(id: string): void {
    this.selectedTargetId = id;
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public setCollisionShield(enabled: boolean): void {
    this.collisionShield = enabled;
    if (this.shieldMesh) {
      this.shieldMesh.visible = enabled && !this.managerMode && this.cameraMode !== 'cockpit';
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public setClearanceStatus(kind: ClearanceKind, status: ClearanceStatus): void {
    if (kind === 'takeoff') {
      this.takeoffClearance = status;
    } else {
      this.landingClearance = status;
    }
    if (status === 'granted') {
      this.audio.playClearanceChime();
    } else if (status === 'denied') {
      this.audio.playViolationAlert();
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public igniteFire(durationSec = 45): void {
    this.state.onFire = true;
    this.state.fireCountdownSec = Math.max(25, durationSec);
    this.state.waterExtinguished = false;
    this.prevWaterExtinguished = false;
    this.audio.playSabotageHit();
    this.spawnFlareBurst(this.state.x, this.state.y, this.state.z, '#f97316', 16);
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public clearWanted(): void {
    this.wantedLevel = 0;
    this.policeUnit.wantedLevel = 0;
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public sabotagePolice(action: SabotageAction, durationSec = 9): void {
    stunPoliceUnit(this.policeUnit, this.simTimeSec, durationSec);
    this.audio.playSabotageLaunch();
    this.spawnFlareBurst(
      this.policeUnit.x,
      this.policeUnit.y,
      this.policeUnit.z,
      action === 'emp' ? '#a855f7' : '#f97316',
      12
    );
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    if (tod === 'day') {
      this.skyMat.uniforms.topColor.value.set('#255c99');
      this.skyMat.uniforms.midColor.value.set('#7eb3e0');
      this.skyMat.uniforms.horizonColor.value.set('#d9e9f5');
      this.skyMat.uniforms.sunDir.value.set(1600, 1450, 900).normalize();
      (this.scene.background as THREE.Color).set('#7eb3e0');
      (this.scene.fog as THREE.FogExp2).color.set('#b8d4ec');
      (this.scene.fog as THREE.FogExp2).density = 0.000095;
      this.hemiLight.color.set('#a8d2ff');
      this.hemiLight.groundColor.set('#3a4a34');
      this.hemiLight.intensity = 0.58;
      this.sunLight.color.set('#fff0cf');
      this.sunLight.intensity = 1.9;
      this.rimLight.intensity = 0.36;
      if (this.cloudMat) {
        this.cloudMat.color.set('#f8fafc');
        this.cloudMat.opacity = 0.88;
      }
      this.renderer.toneMappingExposure = 0.94;
      this.scene.environmentIntensity = 1.0;
    } else if (tod === 'dusk') {
      this.skyMat.uniforms.topColor.value.set('#1e2959');
      this.skyMat.uniforms.midColor.value.set('#8f4c63');
      this.skyMat.uniforms.horizonColor.value.set('#f59e6b');
      this.skyMat.uniforms.sunDir.value.set(-1800, 260, -250).normalize();
      (this.scene.background as THREE.Color).set('#6b3b5b');
      (this.scene.fog as THREE.FogExp2).color.set('#c47c64');
      (this.scene.fog as THREE.FogExp2).density = 0.00014;
      this.hemiLight.color.set('#f4a261');
      this.hemiLight.groundColor.set('#242938');
      this.hemiLight.intensity = 0.48;
      this.sunLight.color.set('#ff9e5e');
      this.sunLight.intensity = 1.45;
      this.rimLight.intensity = 0.42;
      if (this.cloudMat) {
        this.cloudMat.color.set('#f2b694');
        this.cloudMat.opacity = 0.82;
      }
      this.renderer.toneMappingExposure = 0.92;
      this.scene.environmentIntensity = 0.55;
    } else {
      this.skyMat.uniforms.topColor.value.set('#020617');
      this.skyMat.uniforms.midColor.value.set('#0b1730');
      this.skyMat.uniforms.horizonColor.value.set('#1e293b');
      this.skyMat.uniforms.sunDir.value.set(-1200, 900, -900).normalize();
      (this.scene.background as THREE.Color).set('#071022');
      (this.scene.fog as THREE.FogExp2).color.set('#0c172b');
      (this.scene.fog as THREE.FogExp2).density = 0.00016;
      this.hemiLight.color.set('#60a5fa');
      this.hemiLight.groundColor.set('#0b1220');
      this.hemiLight.intensity = 0.24;
      this.sunLight.color.set('#93c5fd');
      this.sunLight.intensity = 0.3;
      this.rimLight.intensity = 0.14;
      if (this.cloudMat) {
        this.cloudMat.color.set('#334155');
        this.cloudMat.opacity = 0.5;
      }
      this.renderer.toneMappingExposure = 0.95;
      this.scene.environmentIntensity = 0.16;
    }
    this.applyEnvironmentFog();
    this.skyMat.uniformsNeedUpdate = true;
    this.renderer.render(this.scene, this.camera);
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public sabotageAiAircraft(aiId: string, action: SabotageAction, durationSec = 9): boolean {
    const ok = applyAiSabotage(aiId, action, this.simTimeSec, durationSec);
    if (ok) {
      this.audio.playSabotageLaunch();
      const target = this.aiTraffic.find((a) => a.id === aiId);
      if (target) {
        this.spawnFlareBurst(target.x, target.y, target.z, action === 'emp' ? '#a855f7' : '#f97316', 10);
      }
    }
    return ok;
  }

  public markRemoteSabotaged(playerId: string, action: SabotageAction, durationSec: number): void {
    this.remoteSabotageExpiry.set(playerId, {
      action,
      expiresAtMs: Date.now() + durationSec * 1000,
    });
    const entry = this.remoteRigs.get(playerId);
    if (entry) {
      const p = entry.rig.root.position;
      this.spawnFlareBurst(p.x, p.y, p.z, action === 'emp' ? '#a855f7' : '#ef4444', 10);
    }
  }

  public applyLocalSabotage(action: SabotageAction, fromCallsign: string, durationSec: number): void {
    const meta = SABOTAGE_CATALOG[action];
    this.audio.playSabotageHit();
    this.trauma = Math.min(1.0, this.trauma + 0.55);
    if (meta.persistentFault) {
      this.triggerFault(meta.persistentFault);
      this.callbacks.onFaultAlert?.(
        meta.persistentFault,
        `SABOTAGE (${fromCallsign}): ${TECHNICAL_FAULTS_CATALOG[meta.persistentFault].label} – Reparatur erst am Boden!`
      );
    } else {
      this.activeSabotage = {
        action,
        fromCallsign,
        expiresAtMs: Date.now() + durationSec * 1000,
        durationSec,
      };
      if (action === 'emp') {
        this.autopilotMode = 'off';
      } else if (action === 'crosswind') {
        this.state.vz += (Math.random() > 0.5 ? 1 : -1) * 14;
        this.state.wz += (Math.random() > 0.5 ? 1 : -1) * 0.45;
      } else if (action === 'engine_cut') {
        this.controls.throttle = Math.min(this.controls.throttle, 0.08);
      } else if (action === 'fire') {
        this.state.onFire = true;
        this.state.fireCountdownSec = Math.max(25, durationSec);
        this.state.waterExtinguished = false;
        this.prevWaterExtinguished = false;
      }
    }
    this.spawnFlareBurst(this.state.x, this.state.y, this.state.z, action === 'emp' ? '#c084fc' : '#fb923c', 12);
    this.callbacks.onHudUpdate(this.buildSnapshot());
  }

  public deployFlares(): boolean {
    if (this.managerMode) return false;
    const now = Date.now();
    if (now < this.flareCooldownUntilMs) return false;
    this.flareCooldownUntilMs = now + 9000;
    this.audio.playFlareDeploy();
    this.spawnFlareBurst(this.state.x, this.state.y, this.state.z, '#fef08a', 18);
    if (this.activeSabotage) {
      this.activeSabotage = null;
    }
    this.callbacks.onHudUpdate(this.buildSnapshot());
    return true;
  }

  public spawnFlareBurst(x: number, y: number, z: number, colorHex = '#fef08a', count = 14): void {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 8 + Math.random() * 18;
      this.spawnParticle(
        x, y, z,
        Math.cos(ang) * spd,
        (Math.random() - 0.35) * 14,
        Math.sin(ang) * spd,
        colorHex,
        1.1 + Math.random() * 1.1,
        1.0 + Math.random() * 0.7,
        2.2
      );
    }
  }

  public setTouchInput(partial: Partial<{ pitch: number; roll: number; yaw: number; brakes: boolean }>): void {
    if (this.managerMode) return;
    if (partial.pitch !== undefined) this.touchInput.pitch = Math.max(-1, Math.min(1, partial.pitch));
    if (partial.roll !== undefined) this.touchInput.roll = Math.max(-1, Math.min(1, partial.roll));
    if (partial.yaw !== undefined) this.touchInput.yaw = Math.max(-1, Math.min(1, partial.yaw));
    if (partial.brakes !== undefined) this.touchInput.brakes = partial.brakes;
  }

  public syncRemotePlayers(list: RemotePlayer[]): void {
    const aliveIds = new Set<string>();
    for (const rp of list) {
      // Pure Verwalter players do not spawn a parked aircraft on the runway
      if (rp.role === 'manager') continue;
      aliveIds.add(rp.id);
      let entry = this.remoteRigs.get(rp.id);
      if (!entry || entry.aircraft !== rp.aircraft) {
        if (entry) {
          this.scene.remove(entry.rig.root);
          this.scene.remove(entry.label);
        }
        const rig = buildAircraftMesh(AIRCRAFT_SPECS[rp.aircraft], rp.color);
        const label = createCallsignSprite(rp.callsign, rp.color);
        this.scene.add(rig.root);
        this.scene.add(label);
        entry = {
          rig,
          callsign: rp.callsign,
          aircraft: rp.aircraft,
          label,
          targetPos: new THREE.Vector3(rp.x, rp.y, rp.z),
          targetQuat: new THREE.Quaternion(rp.qx, rp.qy, rp.qz, rp.qw),
          iasKt: rp.iasKt,
          headingDeg: rp.headingDeg,
          vx: Math.sin((rp.headingDeg * Math.PI) / 180) * (rp.iasKt / 1.943844),
          vy: 0,
          vz: -Math.cos((rp.headingDeg * Math.PI) / 180) * (rp.iasKt / 1.943844),
        };
        rig.root.position.set(rp.x, rp.y, rp.z);
        rig.root.quaternion.set(rp.qx, rp.qy, rp.qz, rp.qw);
        this.remoteRigs.set(rp.id, entry);
      }
      entry.callsign = rp.callsign;
      entry.iasKt = rp.iasKt;
      entry.headingDeg = rp.headingDeg;
      const spdMs = Math.max(0, rp.iasKt / 1.943844);
      const hdgRad = (rp.headingDeg * Math.PI) / 180;
      entry.vx = Math.sin(hdgRad) * spdMs;
      entry.vy = Math.max(-25, Math.min(25, (rp.y - entry.targetPos.y) * 4));
      entry.vz = -Math.cos(hdgRad) * spdMs;
      entry.targetPos.set(rp.x, rp.y, rp.z);
      entry.targetQuat.set(rp.qx, rp.qy, rp.qz, rp.qw);
      entry.rig.gearGroup.visible = rp.aircraft === 'helicopter' || rp.gearDown;
    }

    for (const [id, entry] of this.remoteRigs.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(entry.rig.root);
        this.scene.remove(entry.label);
        this.remoteRigs.delete(id);
      }
    }
  }

  private readControls(dt: number): void {
    const keys = this.heldKeys;
    const sens = this.controlProfile.sensitivity;

    // Pitch: W / ArrowDown = nose down, S / ArrowUp = nose up (classic flight stick pull-back)
    const kbPitch =
      (keys.has('KeyS') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyW') || keys.has('ArrowDown') ? 1 : 0);

    // Roll: A / ArrowLeft = left bank, D / ArrowRight = right bank
    const kbRoll =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);

    // Yaw: Q = left, E = right
    const kbYaw = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);

    // Optional Gamepad API (first connected controller with deadzone)
    let gpPitch = 0;
    let gpRoll = 0;
    let gpYaw = 0;
    let gpBrakes = false;
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : null;
    const pad = pads ? Array.from(pads).find((p) => p && p.connected) ?? null : null;
    if (pad) {
      this.gamepadConnected = true;
      this.gamepadName = pad.id.slice(0, 32);
      const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.12) / 0.88));
      gpRoll = dz(pad.axes[0] ?? 0);
      gpPitch = dz(pad.axes[1] ?? 0);
      gpYaw = dz(pad.axes[2] ?? 0);
      if (pad.axes.length > 3 && Math.abs(pad.axes[3] ?? 0) > 0.05) {
        const th = Math.max(0, Math.min(1, (1 - (pad.axes[3] ?? 0)) * 0.5));
        this.controls.throttle = th;
      }
      gpBrakes = Boolean(pad.buttons[0]?.pressed);
    } else {
      this.gamepadConnected = false;
      this.gamepadName = null;
    }

    const mousePitch = this.controlProfile.mouseYoke ? this.mouseYokeNorm.y : 0;
    const mouseRoll = this.controlProfile.mouseYoke ? this.mouseYokeNorm.x : 0;

    const rawPitch =
      kbPitch !== 0
        ? kbPitch
        : Math.abs(gpPitch) > 0.01
          ? gpPitch
          : Math.abs(this.touchInput.pitch) > 0.01
            ? this.touchInput.pitch
            : mousePitch;
    const rawRoll =
      kbRoll !== 0
        ? kbRoll
        : Math.abs(gpRoll) > 0.01
          ? gpRoll
          : Math.abs(this.touchInput.roll) > 0.01
            ? this.touchInput.roll
            : mouseRoll;
    const rawYaw =
      kbYaw !== 0
        ? kbYaw
        : Math.abs(gpYaw) > 0.01
          ? gpYaw
          : this.touchInput.yaw;

    const targetPitch = Math.max(-1, Math.min(1, rawPitch * sens));
    const targetRoll = Math.max(-1, Math.min(1, rawRoll * sens));
    const targetYaw = Math.max(-1, Math.min(1, rawYaw * sens));

    const smooth = 1 - Math.exp(-(this.faults.hydraulics ? 4.2 : 9) * dt);
    this.controls.pitch += (targetPitch - this.controls.pitch) * smooth;
    this.controls.roll += (targetRoll - this.controls.roll) * smooth;
    this.controls.yaw += (targetYaw - this.controls.yaw) * smooth;

    // Throttle: Shift / + = increase, Ctrl / - = decrease
    if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Equal')) {
      this.controls.throttle = Math.min(1, this.controls.throttle + 0.52 * dt);
    }
    if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('Minus')) {
      this.controls.throttle = Math.max(0, this.controls.throttle - 0.52 * dt);
    }

    this.controls.brakes = keys.has('KeyB') || keys.has('Space') || this.touchInput.brakes || gpBrakes;
  }

  private syncAircraftVisual(dt: number): void {
    const s = this.state;
    this.playerRig.root.position.set(s.x, s.y, s.z);
    this.playerRig.root.quaternion.set(s.qx, s.qy, s.qz, s.qw);

    // Hide aircraft mesh & shadow when in cockpit view or pure Verwalter mode
    this.playerRig.root.visible = !this.managerMode && this.cameraMode !== 'cockpit';
    this.contactShadow.visible = !this.managerMode;

    for (const prop of this.playerRig.propellers) {
      prop.rotation.z += (2 + s.engineRpm * 62) * Math.max(dt, 0.016);
    }
    if (this.playerRig.mainRotor) {
      const bladeRate = (this.controls.engineMaster ?? true) ? 3 + s.engineRpm * 32 : 1.5;
      this.playerRig.mainRotor.rotation.y += bladeRate * Math.max(dt, 0.016);
    }
    if (this.playerRig.tailRotor) {
      const tailRate = (this.controls.engineMaster ?? true) ? 4 + s.engineRpm * 46 : 2;
      this.playerRig.tailRotor.rotation.x += tailRate * Math.max(dt, 0.016);
    }
    if (this.playerRig.afterburner) {
      const show = (this.controls.engineMaster ?? true) && s.engineRpm > 0.35;
      this.playerRig.afterburner.visible = show;
      if (show) {
        const sc = 0.45 + s.engineRpm * 0.95;
        this.playerRig.afterburner.scale.set(0.75 + s.engineRpm * 0.3, 0.75 + s.engineRpm * 0.3, sc);
      }
    }
    this.playerRig.gearGroup.visible = this.spec.isHelicopter || this.controls.gearDown;
    this.playerRig.leftAileron.rotation.x = this.controls.roll * 0.35;
    this.playerRig.rightAileron.rotation.x = -this.controls.roll * 0.35;
    this.playerRig.leftFlap.rotation.x = this.controls.flaps * 0.48;
    this.playerRig.rightFlap.rotation.x = this.controls.flaps * 0.48;
    const spoilerAngle = this.controls.spoilers ? 0.72 : 0;
    this.playerRig.leftSpoiler.rotation.x = spoilerAngle;
    this.playerRig.rightSpoiler.rotation.x = spoilerAngle;
    this.playerRig.elevator.rotation.x = -(this.controls.pitch + (this.controls.trimPitch ?? 0) * 0.35) * 0.35;
    this.playerRig.rudder.rotation.y = this.controls.yaw * 0.35;

    // Ground contact shadow positioned directly below aircraft on terrain surface
    const groundY = groundHeightAt(s.x, s.z);
    const agl = Math.max(0, s.y - this.spec.gearHeightM - groundY);
    this.contactShadow.position.set(s.x, groundY + 0.14, s.z);
    const shadowScale = 1 + Math.min(2.2, agl * 0.04);
    this.contactShadow.scale.set(shadowScale, shadowScale, 1);
    const sMat = this.contactShadow.material as THREE.MeshBasicMaterial;
    sMat.opacity = Math.max(0, 0.55 - agl * 0.012);

    // Move tight directional shadow frustum with aircraft
    this.sunLight.position.set(s.x + 1200, s.y + 1100, s.z + 750);
    this.sunLight.target.position.set(s.x, s.y, s.z);

    // Orient all airport windsocks with live wind
    const windToRad = ((this.weather.windDirDeg + 180) * Math.PI) / 180;
    const sockPitch = Math.min(0.45, Math.max(0, 0.45 - this.weather.windSpeedMs * 0.04));
    for (const sock of this.windsocks) {
      sock.rotation.y = windToRad;
      sock.rotation.x = sockPitch;
    }

    // Exterior aviation lighting (nav, strobe double-flash, landing beam & beacon; blacked out on electrical failure)
    const elecOk = !this.faults.electrical;
    const nowMs = performance.now();
    this.playerRig.beacon.visible = elecOk && Math.floor(nowMs / 420) % 2 === 0;
    for (const nav of this.playerRig.navLights) {
      nav.visible = elecOk && this.lights.nav;
    }
    const strobeSlice = nowMs % 1200;
    const strobeFlash = elecOk && this.lights.strobe && (strobeSlice < 70 || (strobeSlice > 140 && strobeSlice < 210));
    for (const st of this.playerRig.strobes) {
      st.visible = strobeFlash;
    }
    this.playerRig.landingLightGroup.visible = elecOk && this.lights.landing;
    if (this.playerRig.landingSpotLight) {
      this.playerRig.landingSpotLight.visible = elecOk && this.lights.landing;
    }

    // Collision shield energy bubble visibility & pulse
    if (this.shieldMesh) {
      this.shieldMesh.visible = this.collisionShield && !this.managerMode && this.cameraMode !== 'cockpit';
      if (this.shieldMesh.visible) {
        const shieldMat = this.shieldMesh.material as THREE.MeshBasicMaterial;
        shieldMat.opacity = 0.1 + 0.03 * Math.sin(this.simTimeSec * 4.5);
      }
    }
  }

  private updateCamera(dt: number): void {
    const s = this.state;
    _quatA.set(s.qx, s.qy, s.qz, s.qw);

    if (this.phase === 'title' && !this.managerMode) {
      this.orbitAngle += dt * 0.16;
      const r = 24;
      const cx = s.x + Math.cos(this.orbitAngle) * r;
      const cz = s.z + Math.sin(this.orbitAngle) * r;
      const cy = s.y + 5.8 + Math.sin(this.orbitAngle * 0.7) * 1.4;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(s.x + 1.5, s.y + 1.4, s.z);
      return;
    }

    if (this.cameraMode === 'cockpit') {
      _vec3A.set(0, 0.65, -0.9).applyQuaternion(_quatA).add(_vec3B.set(s.x, s.y, s.z));
      _vec3C.set(0, 0.35, -35).applyQuaternion(_quatA).add(_vec3B.set(s.x, s.y, s.z));
      this.camera.position.copy(_vec3A);
      this.camera.lookAt(_vec3C);
      this.camera.up.set(0, 1, 0).applyQuaternion(_quatA);
    } else if (this.cameraMode === 'tower') {
      // Unobstructed Tower panorama overlooking the active airport apron, runway & Alps
      const towerAp = AIRPORTS[this.navAirportId ?? this.startAirportId] ?? AIRPORTS.LOWI;
      const camWorld = runwayLocalToWorld(-45, -235, towerAp);
      const lookWorld = runwayLocalToWorld(-210, -35, towerAp);
      this.camera.position.set(camWorld.x, towerAp.elevationY + 58, camWorld.z);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(lookWorld.x, towerAp.elevationY + 12, lookWorld.z);
    } else if (this.cameraMode === 'orbit') {
      this.orbitAngleOffset += dt * 0.25;
      const ox = s.x + Math.cos(this.orbitAngleOffset) * 26;
      const oz = s.z + Math.sin(this.orbitAngleOffset) * 26;
      const oy = Math.max(groundHeightAt(ox, oz) + 4, s.y + 6);
      this.camera.position.set(ox, oy, oz);
      this.camera.lookAt(s.x, s.y + 1, s.z);
      this.camera.up.set(0, 1, 0);
    } else {
      // Smooth damped chase camera behind & slightly above aircraft
      const speedFovBoost = Math.min(10, (s.iasKt / 180) * 8);
      const targetFov = 58 + speedFovBoost;
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-4 * dt));
        this.camera.updateProjectionMatrix();
      }

      const dist = this.spec.id === 'alpenjet' ? 19 : 16;
      _vec3A.set(0, 4.1, dist).applyQuaternion(_quatA).add(_vec3B.set(s.x, s.y, s.z));
      const minCamY = groundHeightAt(_vec3A.x, _vec3A.z) + 2.2;
      if (_vec3A.y < minCamY) _vec3A.y = minCamY;

      const k = 1 - Math.exp(-7.5 * dt);
      this.camPos.lerp(_vec3A, k);

      _vec3C.set(0, 1.0, -14).applyQuaternion(_quatA).add(_vec3B.set(s.x, s.y, s.z));
      this.camLook.lerp(_vec3C, 1 - Math.exp(-10 * dt));

      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camLook);
    }

    // Decaying trauma shake on hard landing or stall buffet
    if (this.trauma > 0.001) {
      const shake = this.trauma * this.trauma;
      this.camera.position.x += (Math.random() - 0.5) * shake * 1.4;
      this.camera.position.y += (Math.random() - 0.5) * shake * 1.4;
      this.trauma = Math.max(0, this.trauma - dt * 1.8);
    }
  }

  public getSnapshot(): HudSnapshot {
    return this.buildSnapshot();
  }

  private buildSnapshot(): HudSnapshot {
    const ils = computeIlsGuidance(
      this.state.x,
      this.state.altitudeM,
      this.state.z,
      this.state.headingDeg,
      this.navAirportId
    );
    const nearest = findNearestAirport(this.state.x, this.state.z);
    return {
      iasKt: this.state.iasKt,
      groundSpeedKt: this.state.groundSpeedKt,
      altitudeFt: this.state.altitudeFt,
      altitudeM: this.state.altitudeM,
      aglM: this.state.aglM,
      verticalSpeedFpm: this.state.verticalSpeedFpm,
      headingDeg: this.state.headingDeg,
      pitchDeg: this.state.pitchDeg,
      rollDeg: this.state.rollDeg,
      aoaDeg: this.state.aoaDeg,
      gForce: this.state.gForce,
      mach: this.state.mach,
      throttle: this.controls.throttle,
      flaps: this.controls.flaps,
      gearDown: this.controls.gearDown,
      brakes: this.controls.brakes,
      trimPitch: this.controls.trimPitch ?? 0,
      spoilers: Boolean(this.controls.spoilers),
      reverseThrust: Boolean(this.controls.reverseThrust),
      parkingBrake: Boolean(this.controls.parkingBrake),
      engineMaster: this.controls.engineMaster ?? true,
      engineRpm: this.state.engineRpm,
      extinguisherCharges: this.extinguisherCharges,
      lights: { ...this.lights },
      apTargets: { ...this.apTargets },
      controlProfile: { ...this.controlProfile },
      gamepadConnected: this.gamepadConnected,
      gamepadName: this.gamepadName,
      pitotHeat: this.pitotHeat,
      randomFailures: this.randomFailures,
      faults: { ...this.faults },
      activeFaults: TECHNICAL_FAULTS_LIST.filter((f) => this.faults[f.id]).map((f) => f.id),
      onGround: this.state.onGround,
      stallWarning: this.state.stallWarning,
      stall: this.state.stall,
      crashed: this.state.crashed,
      crashReason: this.state.crashReason,
      landedSafely: this.state.landedSafely,
      landingGrade: this.state.landingGrade,
      flightTimeSec: this.state.flightTimeSec,
      maxAltitudeM: this.state.maxAltitudeM,
      maxSpeedKt: this.state.maxSpeedKt,
      distanceM: this.state.distanceM,
      liftoffSpeedKt: this.state.liftoffSpeedKt,
      score: this.state.score,
      autopilot: this.autopilotMode !== 'off',
      autopilotMode: this.autopilotMode,
      timeOfDay: this.timeOfDay,
      activeSabotage:
        this.activeSabotage && Date.now() < this.activeSabotage.expiresAtMs
          ? this.activeSabotage
          : null,
      flareCooldownSec: Math.max(0, (this.flareCooldownUntilMs - Date.now()) / 1000),
      selectedTargetId: this.selectedTargetId,
      ramTarget: (() => {
        const tgt = this.resolveSelectedTarget();
        if (!tgt) return null;
        return {
          id: tgt.id,
          callsign: tgt.callsign,
          distanceM: Math.hypot(tgt.x - this.state.x, tgt.y - this.state.y, tgt.z - this.state.z),
        };
      })(),
      startAirportId: this.startAirportId,
      navAirportId: this.navAirportId,
      nearestAirport: {
        id: nearest.airport.id,
        city: nearest.airport.city,
        runwayLabel: nearest.airport.runwayLabel,
        distanceM: nearest.distanceM,
        bearingDeg: nearest.bearingDeg,
        towerFreq: nearest.airport.towerFreq,
      },
      ils,
      aiTraffic: this.aiTraffic,
      landingReport: this.landingReport,
      onFire: this.state.onFire,
      fireCountdownSec: this.state.fireCountdownSec,
      waterExtinguished: this.state.waterExtinguished,
      waterTarget: nearestWaterLocation(this.state.x, this.state.z),
      collisionShield: this.collisionShield,
      wantedLevel: this.wantedLevel,
      takeoffClearance: this.takeoffClearance,
      landingClearance: this.landingClearance,
      policeUnit: { ...this.policeUnit },
      fuelPct: this.state.fuelPct,
      waterTankPct: this.state.waterTankPct,
      activeMission: this.activeMission ? { ...this.activeMission } : null,
      missionElapsedSec: this.activeMission ? Math.max(0, this.simTimeSec - this.missionStartTimeSec) : 0,
      wildfireExtinguished: this.wildfireExtinguished,
      wildfirePos:
        this.activeMission?.type === 'firefighting' && this.activeMission.wildfire && !this.wildfireExtinguished
          ? this.activeMission.wildfire
          : null,
      canRefuelService: canRefuelAndService(this.state.onGround, this.state.groundSpeedKt),
      blockadeActive: this.wantedLevel >= 2 && !this.managerMode,
      x: this.state.x,
      y: this.state.y,
      z: this.state.z,
      qx: this.state.qx,
      qy: this.state.qy,
      qz: this.state.qz,
      qw: this.state.qw,
    };
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // Subtle cloud drift
    this.clouds.position.x = ((this.clouds.position.x + dt * (1.8 + this.weather.windSpeedMs * 0.45)) + 3000) % 6000 - 3000;

    // Smoothly interpolate remote multiplayer aircraft & distance-clamp callsign tags
    const mpLerp = 1 - Math.exp(-8 * dt);
    for (const entry of this.remoteRigs.values()) {
      entry.rig.root.position.lerp(entry.targetPos, mpLerp);
      entry.rig.root.quaternion.slerp(entry.targetQuat, mpLerp);
      const rpPos = entry.rig.root.position;
      const distToCam = this.camera.position.distanceTo(rpPos);
      const showLabel = this.phase !== 'title' && distToCam >= 26 && distToCam <= 4500;
      entry.label.visible = showLabel;
      if (showLabel) {
        const w = Math.max(2.6, Math.min(26, distToCam * 0.068));
        entry.label.scale.set(w, w * 0.25, 1);
        entry.label.position.set(rpPos.x, rpPos.y + 4.8 + distToCam * 0.015, rpPos.z);
      }
      for (const p of entry.rig.propellers) {
        p.rotation.z += 38 * dt;
      }
      if (entry.rig.mainRotor) {
        entry.rig.mainRotor.rotation.y += 28 * dt;
      }
      if (entry.rig.tailRotor) {
        entry.rig.tailRotor.rotation.x += 42 * dt;
      }
    }

    // Advance simulation clock for live AI air traffic, police unit, particles & approach strobes
    this.simTimeSec += dt;
    this.updateAiTrafficVisuals(dt);
    stepPoliceUnit(this.policeUnit, this.state, this.wantedLevel, this.simTimeSec, dt);
    if (this.policeRig) {
      this.policeRig.root.position.set(this.policeUnit.x, this.policeUnit.y, this.policeUnit.z);
      this.policeRig.root.quaternion.set(this.policeUnit.qx, this.policeUnit.qy, this.policeUnit.qz, this.policeUnit.qw);
      this.policeRig.gearGroup.visible = false;
      if (this.policeRig.afterburner) {
        this.policeRig.afterburner.visible = true;
        this.policeRig.afterburner.scale.set(0.9, 0.9, this.policeUnit.mode === 'pursuit' ? 1.25 : 0.8);
      }
      const strobeMs = this.wantedLevel > 0 ? 140 : 220;
      const strobePhase = Math.floor(performance.now() / strobeMs) % 2 === 0;
      this.policeRedStrobe.visible = strobePhase;
      this.policeBlueStrobe.visible = !strobePhase;
      const distPol = this.camera.position.distanceTo(this.policeRig.root.position);
      const showPol = this.phase !== 'title' && distPol >= 24 && distPol <= 5000;
      this.policeLabel.visible = showPol;
      if (showPol) {
        const w = Math.max(3.0, Math.min(26, distPol * 0.068));
        this.policeLabel.scale.set(w, w * 0.25, 1);
        this.policeLabel.position.set(this.policeUnit.x, this.policeUnit.y + 5.2 + distPol * 0.015, this.policeUnit.z);
      }
    }
    this.updateParticles(dt);

    // Emit glowing sabotage smoke trails on affected AI, remote, or player aircraft
    this.smokeEmitTimer += dt;
    if (this.smokeEmitTimer >= 0.14) {
      this.smokeEmitTimer = 0;
      const nowMs = Date.now();
      for (const ai of this.aiTraffic) {
        const sab = getAiSabotageState(ai.id, this.simTimeSec);
        if (sab) {
          const col = sab.action === 'emp' ? '#a855f7' : sab.action === 'engine_cut' ? '#334155' : sab.action === 'crosswind' ? '#38bdf8' : '#f97316';
          this.spawnParticle(ai.x, ai.y, ai.z, (Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3, col, 2.6, 2.4, 4.2);
        }
      }
      for (const [rid, exp] of this.remoteSabotageExpiry.entries()) {
        if (nowMs >= exp.expiresAtMs) {
          this.remoteSabotageExpiry.delete(rid);
          continue;
        }
        const entry = this.remoteRigs.get(rid);
        if (entry) {
          const p = entry.rig.root.position;
          const col = exp.action === 'emp' ? '#a855f7' : exp.action === 'engine_cut' ? '#334155' : '#f97316';
          this.spawnParticle(p.x, p.y, p.z, (Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3, col, 2.4, 2.2, 3.8);
        }
      }
      if (this.activeSabotage && nowMs < this.activeSabotage.expiresAtMs) {
        const col = this.activeSabotage.action === 'emp' ? '#c084fc' : this.activeSabotage.action === 'engine_cut' ? '#475569' : '#f97316';
        this.spawnParticle(this.state.x, this.state.y + 0.4, this.state.z, (Math.random() - 0.5) * 2.5, 1.8, (Math.random() - 0.5) * 2.5, col, 1.0, 0.55, 0.9);
      } else if (this.activeSabotage) {
        this.activeSabotage = null;
      }
    }

    // Scale and toggle airport VFR sky tags
    for (const item of this.airportLabels) {
      const distCam = this.camera.position.distanceTo(item.sprite.position);
      const showTag = this.phase !== 'title' && distCam >= 140 && distCam <= 11500;
      item.sprite.visible = showTag;
      if (showTag) {
        const w = Math.max(12, Math.min(85, distCam * 0.042));
        item.sprite.scale.set(w, w * 0.25, 1);
      }
    }

    const ilsNow = computeIlsGuidance(
      this.state.x,
      this.state.altitudeM,
      this.state.z,
      this.state.headingDeg,
      this.navAirportId
    );
    this.updatePapiVisuals(ilsNow);

    if (this.phase === 'playing') {
      if (this.managerMode) {
        // Verwalter only manages the airport — no flight physics, audio, or aircraft steering
        this.audio.updateContinuous(0, 0, false, false, false, 0);
        this.hudTimer += dt;
        if (this.hudTimer >= 0.25) {
          this.hudTimer = 0;
          this.callbacks.onHudUpdate(this.buildSnapshot());
        }
      } else {
        if (this.autopilotMode !== 'off') {
          const followTarget =
            this.autopilotMode === 'follow' || this.autopilotMode === 'ram'
              ? this.resolveSelectedTarget()
              : null;
          const ap = computeAutopilotControls(
            this.state,
            this.spec,
            ilsNow,
            this.autopilotMode,
            followTarget,
            this.autopilotMode === 'hold' ? this.apTargets : null
          );
          const apSmooth = 1 - Math.exp((this.autopilotMode === 'ram' ? -15 : -6) * dt);
          if (ap.pitch !== undefined) this.controls.pitch += (ap.pitch - this.controls.pitch) * apSmooth;
          if (ap.roll !== undefined) this.controls.roll += (ap.roll - this.controls.roll) * apSmooth;
          if (ap.yaw !== undefined) this.controls.yaw += (ap.yaw - this.controls.yaw) * apSmooth;
          if (ap.throttle !== undefined) this.controls.throttle += (ap.throttle - this.controls.throttle) * apSmooth;
          if (ap.flaps !== undefined) this.controls.flaps = ap.flaps;
          if (ap.gearDown !== undefined && ap.gearDown !== this.controls.gearDown) {
            this.controls.gearDown = ap.gearDown;
            this.audio.playGearToggle(this.controls.gearDown);
          }
          if (ap.brakes !== undefined) this.controls.brakes = ap.brakes;
        } else {
          this.readControls(dt);
        }

        // Apply active incoming sabotage perturbations to player physics/controls
        let effectiveWeather = this.weather;
        if (this.activeSabotage && Date.now() < this.activeSabotage.expiresAtMs) {
          if (this.activeSabotage.action === 'engine_cut') {
            this.controls.throttle = Math.min(this.controls.throttle, 0.08);
          } else if (this.activeSabotage.action === 'crosswind') {
            effectiveWeather = {
              ...this.weather,
              windSpeedMs: this.weather.windSpeedMs + 16,
              windDirDeg: (this.state.headingDeg + 90) % 360,
              turbulence: Math.max(this.weather.turbulence, 0.9),
            };
            this.trauma = Math.max(this.trauma, 0.25);
          }
        }

        const prevPlayerPos = { x: this.state.x, y: this.state.y, z: this.state.z };
        stepFlightPhysics(this.state, this.controls, this.spec, effectiveWeather, dt);

        // Apply progressive partial landing damage fault if triggered by hard landing
        if (this.state.lastDamageFault) {
          const dmgFault = this.state.lastDamageFault;
          this.state.lastDamageFault = null;
          this.triggerFault(dmgFault);
          this.audio.speakCallout('Achtung, Fahrwerk oder Bremsen beschädigt!', 'hard_dmg', 6, true);
        }

        // Low-fuel & starvation alerts
        if (this.state.fuelPct <= 15 && this.state.fuelPct > 0 && !this.lowFuelWarned) {
          this.lowFuelWarned = true;
          this.callbacks.onFuelAlert?.('Treibstoff unter 15% – bald am Flughafen tanken!');
          this.audio.speakCallout('Achtung, Treibstoff niedrig!', 'low_fuel', 12, true);
        }
        if (this.state.fuelPct <= 0 && !this.fuelEmptyWarned) {
          this.fuelEmptyWarned = true;
          this.callbacks.onFuelAlert?.('Treibstoff leer! Triebwerk ausgefallen!');
          this.audio.speakCallout('Treibstoff leer! Triebwerke aus!', 'empty_fuel', 10, true);
        }

        // Water scooping envelope during firefighting or amphibious ops
        const curGroundY = groundHeightAt(this.state.x, this.state.z);
        if (
          (this.activeMission?.type === 'firefighting' || this.spec.amphibious) &&
          this.state.waterTankPct < 100 &&
          isInWaterScoopEnvelope(curGroundY, this.state.aglM, this.state.groundSpeedKt)
        ) {
          this.state.waterTankPct = Math.min(100, this.state.waterTankPct + 28 * dt);
          if (Math.random() < 0.45) {
            this.spawnParticle(
              this.state.x,
              WATER_LEVEL_Y + 0.5,
              this.state.z,
              (Math.random() - 0.5) * 4,
              4.2,
              (Math.random() - 0.5) * 4,
              '#e0f2fe',
              0.7,
              1.1,
              1.8
            );
          }
          if (this.state.waterTankPct >= 99.5) {
            this.audio.speakCallout('Wassertank voll! Jetzt zum Waldbrand!', 'tank_full', 6);
          }
        }

        // GPWS & altitude callouts during descent
        if (!this.state.onGround && !this.state.crashed) {
          if (this.state.aglM < 34 && this.state.verticalSpeedFpm < -780) {
            this.audio.speakCallout('Hochziehen!', 'gpws_pull', 4.5, true);
          } else if (this.state.aglM < 92 && this.state.verticalSpeedFpm < -1200) {
            this.audio.speakCallout('Sinkrate!', 'gpws_sink', 5, true);
          } else if (this.prevAglM > 155 && this.state.aglM <= 155 && this.state.verticalSpeedFpm < -80) {
            this.audio.speakCallout('Fünfhundert', 'call_500', 8);
          } else if (this.prevAglM > 65 && this.state.aglM <= 65 && this.state.verticalSpeedFpm < -80) {
            this.audio.speakCallout('Minimum', 'call_min', 8);
          }
        }
        this.prevAglM = this.state.aglM;

        // Dense flame + black smoke particles while aircraft is on fire, or gray smoke on engine_failure
        if (this.state.onFire || (this.faults.engine_failure && this.state.iasKt > 18)) {
          this.fireEmitTimer += dt;
          if (this.fireEmitTimer >= (this.state.onFire ? 0.08 : 0.16)) {
            this.fireEmitTimer = 0;
            if (this.state.onFire) {
              this.spawnParticle(
                this.state.x + (Math.random() - 0.5) * 1.1,
                this.state.y + 0.25,
                this.state.z + (Math.random() - 0.5) * 1.1,
                (Math.random() - 0.5) * 1.5,
                1.6 + Math.random() * 1.2,
                (Math.random() - 0.5) * 1.5,
                Math.random() > 0.35 ? '#f97316' : '#f43f5e',
                0.62,
                0.58,
                0.85
              );
            }
            this.spawnParticle(
              this.state.x,
              this.state.y + 0.55,
              this.state.z,
              (Math.random() - 0.5) * 2.0,
              2.6,
              (Math.random() - 0.5) * 2.0,
              this.state.onFire ? '#1e293b' : '#475569',
              1.1,
              0.65,
              1.15
            );
          }
        }

        // Optional random technical malfunction generator while airborne
        if (
          this.randomFailures &&
          !this.state.crashed &&
          !this.state.onGround &&
          this.state.aglM > 35 &&
          this.simTimeSec >= this.nextRandomFaultAtSec
        ) {
          this.nextRandomFaultAtSec = this.simTimeSec + 36 + Math.random() * 44;
          const pool = TECHNICAL_FAULTS_LIST.filter(
            (f) => !this.faults[f.id] && !(f.id === 'pitot_icing' && this.pitotHeat)
          );
          if (pool.length > 0) {
            const pick = pool[Math.floor(Math.random() * pool.length)];
            this.triggerFault(pick.id);
          }
        }

        // Fire extinguished safely upon water ditching (Notwasserung)
        if (!this.prevWaterExtinguished && this.state.waterExtinguished) {
          this.prevWaterExtinguished = true;
          this.audio.playClearanceChime();
          this.spawnFlareBurst(this.state.x, WATER_LEVEL_Y + 0.8, this.state.z, '#bae6fd', 22);
          const report = buildLandingReport(this.state);
          this.landingReport = report;
          this.callbacks.onWaterExtinguished?.(report);
        }

        // Subtle stall buffet camera shake
        if (this.state.stall) {
          this.trauma = Math.max(this.trauma, 0.35);
        }

        // Unauthorized takeoff check (climbing above 3.5m AGL without Tower permission)
        if (!this.takeoffViolationIssued && !this.state.onGround && this.state.aglM > 3.5) {
          this.takeoffViolationIssued = true;
          if (this.takeoffClearance !== 'granted') {
            this.wantedLevel = Math.min(3, this.wantedLevel + 1);
            this.audio.playViolationAlert();
            this.callbacks.onViolation?.(
              'unauth_takeoff',
              PENALTY_UNAUTH_TAKEOFF_EUR,
              'Start ohne Turm-Genehmigung'
            );
          }
        }

        // Touchdown detection, unauthorized landing check, landing report & audio/shake
        if (!this.prevOnGround && this.state.onGround && !this.state.crashed) {
          this.audio.playTouchdown(this.state.touchdownVsMs);
          this.trauma = Math.min(0.85, 0.25 + this.state.touchdownVsMs * 0.08);

          const isWaterLanding = groundHeightAt(this.state.x, this.state.z) <= WATER_LEVEL_Y + 0.2;
          if (!isWaterLanding && !this.state.waterExtinguished && this.landingClearance !== 'granted') {
            this.wantedLevel = Math.min(3, this.wantedLevel + 1);
            this.audio.playViolationAlert();
            this.callbacks.onViolation?.(
              'unauth_landing',
              PENALTY_UNAUTH_LANDING_EUR,
              'Landung ohne Turm-Genehmigung'
            );
          }

          if (this.state.landingGrade && this.state.landingGrade !== this.lastHudLandingGrade) {
            this.lastHudLandingGrade = this.state.landingGrade;
            const report = buildLandingReport(this.state);
            this.landingReport = report;
            if (!this.state.waterExtinguished) {
              this.callbacks.onLandingReport(report);
            }

            // Police runway blockade penalty if landing with wantedLevel >= 2
            if (!isWaterLanding && this.wantedLevel >= 2 && !this.collisionShield) {
              this.audio.playPoliceSiren();
              this.audio.speakCallout('Polizei-Sperre auf der Piste!', 'police_blockade', 6, true);
              this.callbacks.onViolation?.(
                'police_bust',
                PENALTY_POLICE_BUST_EUR,
                'Polizei-Pistenblockade durchbrochen'
              );
            }

            // Route mission completion check upon touchdown at destination airport
            if (
              this.activeMission &&
              this.activeMission.type !== 'firefighting' &&
              report.airportId === this.activeMission.toAirport &&
              report.grade !== 'Bruchlandung'
            ) {
              const elapsed = Math.max(1, this.simTimeSec - this.missionStartTimeSec);
              const reward = computeMissionReward(this.activeMission, elapsed, report.grade);
              const doneMission = this.activeMission;
              this.activeMission = null;
              this.audio.playClearanceChime();
              this.audio.speakCallout('Flugauftrag abgeschlossen!', 'mission_done', 4);
              this.callbacks.onMissionComplete?.(doneMission, reward);
            }
          }
        }

        // Reset clearance/report guards cleanly for next flight leg / Touch-and-Go
        if (this.state.onGround && this.state.groundSpeedKt < 12) {
          this.takeoffViolationIssued = false;
        }
        if (!this.state.onGround && this.state.aglM > 3) {
          this.lastHudLandingGrade = null;
        }
        // Disengage ILS autoland once safely rolled out so pilot immediately regains normal controls
        if (
          this.autopilotMode === 'ils' &&
          this.state.onGround &&
          this.state.landedSafely &&
          this.state.groundSpeedKt < 15
        ) {
          this.autopilotMode = 'off';
          this.controls.brakes = false;
        }
        this.prevOnGround = this.state.onGround;

        // Midair / Traffic Collision detection (with Kollisions-Schutz shield or damage + fire)
        if (!this.state.crashed) {
          const candidates: CollisionCandidate[] = [
            ...this.aiTraffic.map((a) => ({
              id: a.id,
              callsign: a.callsign,
              x: a.x,
              y: a.y,
              z: a.z,
              isAi: true,
              isPolice: false,
            })),
            ...Array.from(this.remoteRigs.entries()).map(([rid, entry]) => ({
              id: rid,
              callsign: entry.callsign,
              x: entry.rig.root.position.x,
              y: entry.rig.root.position.y,
              z: entry.rig.root.position.z,
              isAi: false,
              isPolice: false,
            })),
            {
              id: this.policeUnit.id,
              callsign: this.policeUnit.callsign,
              x: this.policeUnit.x,
              y: this.policeUnit.y,
              z: this.policeUnit.z,
              isAi: false,
              isPolice: true,
            },
          ];

          const hit = findNearestCollisionTarget(this.state, candidates, 28, prevPlayerPos);
          if (hit && this.simTimeSec > (this.collisionCooldownMap.get(hit.id) ?? 0)) {
            this.collisionCooldownMap.set(hit.id, this.simTimeSec + 4.0);
            if (this.collisionShield) {
              // Shield protects player completely — ONLY the opponent is hit!
              this.audio.playShieldImpact();
              this.spawnFlareBurst(hit.x, hit.y, hit.z, '#38bdf8', 20);
              if (hit.isPolice) {
                stunPoliceUnit(this.policeUnit, this.simTimeSec, 10);
              } else if (hit.isAi) {
                applyAiSabotage(hit.id, 'crosswind', this.simTimeSec, 10);
              } else {
                this.callbacks.onShieldCollisionRemote?.(hit.id, true);
              }
              this.callbacks.onCollisionFeedback?.(hit.callsign, true);
            } else {
              // Unshielded collision -> violent knock, Triebwerksbrand, persistent fault, wanted level & fine!
              this.trauma = 0.94;
              this.state.vz += (Math.random() > 0.5 ? 1 : -1) * 11;
              this.state.wz += (Math.random() > 0.5 ? 1 : -1) * 0.55;
              this.igniteFire(45);
              this.triggerFault(Math.random() > 0.5 ? 'hydraulics' : 'rudder_jam');
              this.wantedLevel = Math.min(3, this.wantedLevel + 1);
              this.audio.speakCallout('Kollision! Triebwerksbrand, auf Wasser landen!', 'coll_fire', 6, true);
              if (hit.isPolice) {
                stunPoliceUnit(this.policeUnit, this.simTimeSec, 5);
              } else if (hit.isAi) {
                applyAiSabotage(hit.id, 'crosswind', this.simTimeSec, 6);
              } else {
                this.callbacks.onShieldCollisionRemote?.(hit.id, false);
              }
              this.callbacks.onViolation?.(
                'collision',
                PENALTY_COLLISION_EUR,
                `Kollision mit ${hit.callsign}`
              );
              this.callbacks.onCollisionFeedback?.(hit.callsign, false);
            }
          }

          // Police pursuit bust penalty if POLIZEI-1 catches unshielded wanted pilot
          if (
            this.wantedLevel > 0 &&
            this.policeUnit.mode === 'pursuit' &&
            this.policeUnit.distanceM < 46 &&
            this.simTimeSec > this.policeBustCooldownUntilSec
          ) {
            this.policeBustCooldownUntilSec = this.simTimeSec + 9.0;
            this.audio.playPoliceSiren();
            this.trauma = Math.max(this.trauma, 0.48);
            this.callbacks.onViolation?.(
              'police_bust',
              PENALTY_POLICE_BUST_EUR,
              'POLIZEI-1 Abfangbußgeld'
            );
          }
        }

        // Crash transition
        if (this.state.crashed) {
          this.audio.playCrash();
          this.trauma = 1.0;
          this.spawnFlareBurst(this.state.x, this.state.y + 1, this.state.z, '#f97316', 24);
          this.spawnFlareBurst(this.state.x, this.state.y + 2, this.state.z, '#475569', 16);
          const report = buildLandingReport(this.state);
          this.landingReport = report;
          this.callbacks.onLandingReport(report);
          this.setPhase('gameover');
        }

        this.audio.updateContinuous(
          this.state.engineRpm,
          this.state.iasMs,
          this.state.stallWarning,
          !this.spec.propellerDriven,
          this.phase === 'playing',
          dt
        );

        // Throttle React HUD updates (~10 Hz)
        this.hudTimer += dt;
        if (this.hudTimer >= 0.1) {
          this.hudTimer = 0;
          this.callbacks.onHudUpdate(this.buildSnapshot());
        }

        // Throttle multiplayer telemetry broadcast (~10 Hz)
        this.mpTimer += dt;
        if (this.mpTimer >= 0.1) {
          this.mpTimer = 0;
          this.callbacks.onMultiplayerPublish(this.buildSnapshot());
        }
      }
    }

    this.updatePrecipitationVisuals(dt);

    // Update 3D Wildfire animation & smoke column when firefighting mission is active
    if (this.wildfireGroup) {
      const showFire =
        this.activeMission?.type === 'firefighting' && !this.wildfireExtinguished;
      this.wildfireGroup.visible = showFire;
      if (showFire) {
        for (let i = 0; i < this.wildfireFlames.length; i++) {
          const s = 0.85 + Math.sin(this.simTimeSec * 9 + i * 1.4) * 0.28;
          this.wildfireFlames[i].scale.set(1, s, 1);
        }
        this.wildfireSmokeTimer += dt;
        if (this.wildfireSmokeTimer >= 0.22) {
          this.wildfireSmokeTimer = 0;
          const gyFire = groundHeightAt(DEFAULT_WILDFIRE_SITE.x, DEFAULT_WILDFIRE_SITE.z);
          this.spawnParticle(
            DEFAULT_WILDFIRE_SITE.x + (Math.random() - 0.5) * 30,
            gyFire + 18,
            DEFAULT_WILDFIRE_SITE.z + (Math.random() - 0.5) * 30,
            (Math.random() - 0.5) * 4,
            10 + Math.random() * 6,
            (Math.random() - 0.5) * 4,
            '#334155',
            3.2,
            5.5,
            5.0
          );
        }
      }
    }

    // Update 3D Police Runway Blockade when wantedLevel >= 2
    if (this.policeBlockadeGroup) {
      const showBlockade = this.wantedLevel >= 2 && !this.managerMode && this.phase === 'playing';
      this.policeBlockadeGroup.visible = showBlockade;
      if (showBlockade) {
        const blockAp = AIRPORTS[ilsNow.airportId] ?? AIRPORTS[this.startAirportId];
        const bWorld = runwayLocalToWorld(0, 0, blockAp);
        this.policeBlockadeGroup.position.set(bWorld.x, blockAp.elevationY + 0.1, bWorld.z);
        this.policeBlockadeGroup.rotation.y = ((90 - blockAp.headingDeg) * Math.PI) / 180;
        this.blockadeFlashTimer += dt;
        const fPhase = Math.floor(this.blockadeFlashTimer * 6) % 2 === 0;
        for (let i = 0; i < this.blockadeCones.length; i++) {
          this.blockadeCones[i].visible = i % 2 === 0 ? fPhase : !fPhase;
        }
      }
    }

    this.syncAircraftVisual(dt);
    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);

    void this.startBannerTime;
    void _quatB;

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private resolveSelectedTarget(): {
    id: string;
    callsign: string;
    x: number;
    y: number;
    z: number;
    iasKt: number;
    headingDeg?: number;
    vx?: number;
    vy?: number;
    vz?: number;
  } | null {
    if (this.selectedTargetId === 'police-1') {
      return {
        id: this.policeUnit.id,
        callsign: this.policeUnit.callsign,
        x: this.policeUnit.x,
        y: this.policeUnit.y,
        z: this.policeUnit.z,
        iasKt: this.policeUnit.iasKt,
        headingDeg: this.policeUnit.headingDeg,
        vx: this.policeUnit.vx,
        vy: this.policeUnit.vy,
        vz: this.policeUnit.vz,
      };
    }
    const remoteHit = this.remoteRigs.get(this.selectedTargetId);
    if (remoteHit) {
      const p = remoteHit.rig.root.position;
      return {
        id: this.selectedTargetId,
        callsign: remoteHit.callsign,
        x: p.x,
        y: p.y,
        z: p.z,
        iasKt: remoteHit.iasKt,
        headingDeg: remoteHit.headingDeg,
        vx: remoteHit.vx,
        vy: remoteHit.vy,
        vz: remoteHit.vz,
      };
    }
    const aiHit = this.aiTraffic.find((a) => a.id === this.selectedTargetId) ?? this.aiTraffic[0];
    if (aiHit) {
      return {
        id: aiHit.id,
        callsign: aiHit.callsign,
        x: aiHit.x,
        y: aiHit.y,
        z: aiHit.z,
        iasKt: aiHit.iasKt,
        headingDeg: aiHit.headingDeg,
        vx: aiHit.vx,
        vy: aiHit.vy,
        vz: aiHit.vz,
      };
    }
    return null;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose();
        }
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
