import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Plane, Play, RotateCcw, BookOpen, Users, MapPin, Save, Check, Briefcase, Layers, Award } from 'lucide-react';
import { FlightEngine3D, type HudSnapshot } from './game/scene3d';
import { FlightAudio } from './game/audio';
import { AIRCRAFT_LIST, AIRCRAFT_SPECS } from './game/aircraft';
import { fetchLiveWeather, WEATHER_PRESETS } from './game/weather';
import {
  BRIBE_CLEAR_WANTED_EUR,
  DEFAULT_AD_TARIFFS,
  DEFAULT_LANDING_FEE_EUR,
  ECONOMY_GOAL_EUR,
  STARTING_MONEY_EUR,
  computeAdIncomePerTick,
  computeGroundServiceCost,
  computeLandingPayout,
  computeStandings,
  formatEuro,
  sanitizeTariffInput,
} from './game/economy';
import { createInitialPoliceUnit } from './game/traffic';
import { AIRPORTS, AIRPORT_LIST } from './game/airports';
import { worldToLatLng } from './game/geo';
import { nearestWaterLocation } from './game/terrain';
import {
  SABOTAGE_CATALOG,
  type AdTariff,
  type AircraftId,
  type AirportId,
  type AutopilotMode,
  type CameraMode,
  type ClearanceKind,
  type ClearanceRequest,
  type EconomyStanding,
  type FlightMission,
  type GamePhase,
  type LandingReport,
  type MultiplayerChatMsg,
  type PlayerRole,
  type RemotePlayer,
  type SabotageAction,
  type SabotageEvent,
  type TimeOfDay,
  type WeatherPreset,
  type WeatherState,
} from './game/types';
import { MultiplayerClient } from './net/multiplayer';
import {
  auth,
  ensurePilotProfile,
  saveFlightResult,
  signInWithGoogle,
  signOutPilot,
  type PilotProfileData,
} from './lib/firebase';
import {
  computeFlightRunScore,
  getLocalBestScore,
  loadLocalFlightLogs,
  recordLocalFlightEntry,
} from './lib/highscore';
import {
  checkAndUnlockAchievements,
  getUnlockedAchievements,
  loadCareerStats,
  mergeProfileIntoStats,
  saveCareerStats,
  type PilotCareerStats,
} from './game/achievements';
import { FlightHud } from './components/FlightHud';
import { AtcChatDrawer } from './components/AtcChatDrawer';
import { LiveMapModal } from './components/LiveMapModal';
import { MultiplayerDrawer } from './components/MultiplayerDrawer';
import { TacticsDrawer } from './components/TacticsDrawer';
import { ManagerDrawer } from './components/ManagerDrawer';
import { LogbookModal } from './components/LogbookModal';
import { AchievementsModal } from './components/AchievementsModal';
import { FlightPlanModal } from './components/FlightPlanModal';
import { TouchFlightControls } from './components/TouchFlightControls';
import { TechnicalControlsDrawer } from './components/TechnicalControlsDrawer';
import { MissionsDrawer } from './components/MissionsDrawer';

const INITIAL_HUD: HudSnapshot = {
  iasKt: 0,
  groundSpeedKt: 0,
  altitudeFt: 1906,
  altitudeM: 0,
  aglM: 0,
  verticalSpeedFpm: 0,
  headingDeg: 90,
  pitchDeg: 0,
  rollDeg: 0,
  aoaDeg: 0,
  gForce: 1.0,
  mach: 0,
  throttle: 0.12,
  flaps: 0,
  gearDown: true,
  brakes: false,
  trimPitch: 0,
  spoilers: false,
  reverseThrust: false,
  parkingBrake: false,
  engineMaster: true,
  engineRpm: 0.12,
  extinguisherCharges: 2,
  lights: { nav: true, strobe: true, landing: false },
  apTargets: { headingDeg: 90, altitudeM: 320, speedKt: 88 },
  controlProfile: { sensitivity: 1.0, mouseYoke: false },
  gamepadConnected: false,
  gamepadName: null,
  pitotHeat: false,
  randomFailures: false,
  faults: {
    engine_failure: false,
    hydraulics: false,
    pitot_icing: false,
    electrical: false,
    rudder_jam: false,
    gear_jam: false,
    brake_damage: false,
  },
  activeFaults: [],
  onGround: true,
  stallWarning: false,
  stall: false,
  crashed: false,
  crashReason: '',
  landedSafely: false,
  landingGrade: null,
  flightTimeSec: 0,
  maxAltitudeM: 0,
  maxSpeedKt: 0,
  distanceM: 0,
  liftoffSpeedKt: 0,
  score: 0,
  autopilot: false,
  autopilotMode: 'off',
  timeOfDay: 'day',
  activeSabotage: null,
  flareCooldownSec: 0,
  selectedTargetId: 'ai-oe-kia',
  ramTarget: null,
  startAirportId: 'LOWI',
  navAirportId: null,
  nearestAirport: {
    id: 'LOWI',
    city: 'Innsbruck',
    runwayLabel: '08/26',
    distanceM: 820,
    bearingDeg: 90,
    towerFreq: '120.100 MHz',
  },
  ils: {
    airportId: 'LOWI',
    airportName: 'Innsbruck Kranebitten',
    activeRunway: '08',
    targetHeadingDeg: 90,
    runwayElevationY: 0,
    aimX: -780,
    aimZ: 0,
    bearingDeg: 90,
    distToThresholdM: 0,
    distToThresholdNm: 0,
    glideslopeDeg: 0,
    glideslopeDevDots: 0,
    localizerOffsetM: 0,
    localizerDevDots: 0,
    papi: ['red', 'red', 'white', 'white'],
  },
  aiTraffic: [],
  landingReport: null,
  onFire: false,
  fireCountdownSec: 0,
  waterExtinguished: false,
  waterTarget: nearestWaterLocation(-820, 0),
  collisionShield: false,
  wantedLevel: 0,
  takeoffClearance: 'none',
  landingClearance: 'none',
  policeUnit: createInitialPoliceUnit(),
  fuelPct: 100,
  waterTankPct: 0,
  activeMission: null,
  missionElapsedSec: 0,
  wildfireExtinguished: false,
  wildfirePos: null,
  canRefuelService: true,
  blockadeActive: false,
  x: -820,
  y: 1.85,
  z: 0,
  qx: 0,
  qy: -Math.SQRT1_2,
  qz: 0,
  qw: Math.SQRT1_2,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<FlightEngine3D | null>(null);
  const audioRef = useRef<FlightAudio | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);

  const [phase, setPhase] = useState<GamePhase>('title');
  const [aircraft, setAircraft] = useState<AircraftId>('cessna172');
  const [startAirport, setStartAirport] = useState<AirportId>('LOWI');
  const [startMode, setStartMode] = useState<'runway' | 'airborne'>('runway');
  const [weatherPreset, setWeatherPreset] = useState<WeatherPreset>('clear');
  const [weather, setWeather] = useState<WeatherState>(WEATHER_PRESETS.clear);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isTouchDevice] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const qp = new URLSearchParams(window.location.search);
    if (qp.get('touch') === '1') return true;
    return (
      window.matchMedia?.('(pointer: coarse)').matches === true ||
      navigator.maxTouchPoints > 0
    );
  });
  const [touchControlsVisible, setTouchControlsVisible] = useState<boolean>(isTouchDevice);

  // Panels / modals
  const [mapOpen, setMapOpen] = useState(false);
  const [atcOpen, setAtcOpen] = useState(false);
  const [mpOpen, setMpOpen] = useState(false);
  const [tacticsOpen, setTacticsOpen] = useState(false);
  const [techOpen, setTechOpen] = useState(false);
  const [missionsOpen, setMissionsOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [logbookOpen, setLogbookOpen] = useState(false);
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const [flightPlanOpen, setFlightPlanOpen] = useState(false);
  const [logbookTab, setLogbookTab] = useState<'logs' | 'leaderboard'>('leaderboard');
  const [highscoreVersion, setHighscoreVersion] = useState(0);
  const [localBestScore, setLocalBestScore] = useState<number>(() => getLocalBestScore());
  const [careerStats, setCareerStats] = useState<PilotCareerStats>(() =>
    loadCareerStats(undefined, loadLocalFlightLogs())
  );
  const [unlockedAchievements, setUnlockedAchievements] = useState<string[]>(() =>
    getUnlockedAchievements()
  );
  const [debriefOpen, setDebriefOpen] = useState(false);
  const [lastReport, setLastReport] = useState<LandingReport | null>(null);

  // Role & Airport Economy state (Pilot / Verwalter / Beides)
  const [role, setRole] = useState<PlayerRole>('both');
  const [money, setMoney] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem('alpenflug_money_v1');
      if (raw !== null && raw.trim() !== '') {
        const saved = Number(raw);
        if (Number.isFinite(saved) && saved >= 0) return Math.round(saved);
      }
    } catch {
      // ignore storage errors
    }
    return STARTING_MONEY_EUR;
  });
  const [tariffs, setTariffs] = useState<AdTariff[]>(() => DEFAULT_AD_TARIFFS.map((t) => ({ ...t })));
  const [landingFee, setLandingFee] = useState<number>(DEFAULT_LANDING_FEE_EUR);
  const [standings, setStandings] = useState<EconomyStanding[]>([]);
  const [winnerId, setWinnerId] = useState<string | null>(null);
  const [goalEuro, setGoalEuro] = useState<number>(ECONOMY_GOAL_EUR);
  const [selfId, setSelfId] = useState<string | null>(null);

  // Sabotage, clearance & countermeasure state
  const [sabotageEvents, setSabotageEvents] = useState<SabotageEvent[]>([]);
  const [sabotageCooldownUntilMs, setSabotageCooldownUntilMs] = useState(0);
  const [cooldownNowMs, setCooldownNowMs] = useState(() => Date.now());
  const [clearanceQueue, setClearanceQueue] = useState<ClearanceRequest[]>([]);

  // Multiplayer state
  const [mpStatus, setMpStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [room, setRoom] = useState('ALPEN-1');
  const [callsign, setCallsign] = useState(() => `OE-${100 + Math.floor(Math.random() * 899)}`);
  const [remotePlayers, setRemotePlayers] = useState<RemotePlayer[]>([]);
  const [mpChat, setMpChat] = useState<MultiplayerChatMsg[]>([]);

  // Firebase Auth & Profile state
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PilotProfileData | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savingLog, setSavingLog] = useState(false);
  const [logSaved, setLogSaved] = useState(false);

  // Google Maps Demo Key Quota Banner State (Case A)
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  const callsignRef = useRef(callsign);
  const aircraftRef = useRef(aircraft);
  const startAirportRef = useRef(startAirport);
  const roleRef = useRef(role);
  const moneyRef = useRef(money);
  const landingFeeRef = useRef(landingFee);
  const userRef = useRef(user);
  const phaseRef = useRef(phase);
  const careerStatsRef = useRef(careerStats);
  const lastFlightTimeRef = useRef(0);
  const lastStatsSaveMsRef = useRef(0);
  callsignRef.current = callsign;
  aircraftRef.current = aircraft;
  startAirportRef.current = startAirport;
  roleRef.current = role;
  moneyRef.current = money;
  landingFeeRef.current = landingFee;
  userRef.current = user;
  phaseRef.current = phase;
  careerStatsRef.current = careerStats;

  const commitCareerStats = (next: PilotCareerStats, forceSave = true) => {
    careerStatsRef.current = next;
    const now = Date.now();
    const newlyUnlocked = checkAndUnlockAchievements(next);
    if (newlyUnlocked.length > 0) {
      setUnlockedAchievements(getUnlockedAchievements());
      for (const ach of newlyUnlocked) {
        const sent = mpRef.current?.sendMissionReward(ach.rewardEur, `Auszeichnung: ${ach.title}`);
        if (!sent) {
          setMoney((prev) => prev + ach.rewardEur);
        }
        showToast(`${ach.icon} Auszeichnung: ${ach.title} (+${formatEuro(ach.rewardEur)})`);
      }
    }
    if (forceSave || newlyUnlocked.length > 0 || now - lastStatsSaveMsRef.current >= 2500) {
      saveCareerStats(next);
      setCareerStats(next);
      lastStatsSaveMsRef.current = now;
    }
  };
  const commitCareerStatsRef = useRef(commitCareerStats);
  commitCareerStatsRef.current = commitCareerStats;

  const openLogbook = (tab: 'logs' | 'leaderboard' = 'leaderboard') => {
    setLogbookTab(tab);
    setLogbookOpen(true);
  };

  const recordRunToHighscore = (params: {
    landingScore: number;
    landingGrade: string;
    origin: string;
    crashed: boolean;
    missionRewardEur?: number;
  }): number => {
    const snap = engineRef.current?.getSnapshot();
    const durationSec = snap?.flightTimeSec ?? 0;
    const distanceM = snap?.distanceM ?? 0;
    const maxAltitudeM = snap?.maxAltitudeM ?? 0;
    const maxSpeedKt = snap?.maxSpeedKt ?? 0;
    const score = computeFlightRunScore({
      landingScore: params.landingScore,
      distanceM,
      maxAltitudeM,
      durationSec,
      crashed: params.crashed,
      missionRewardEur: params.missionRewardEur,
    });
    if (score <= 0 && params.crashed) {
      return 0;
    }
    recordLocalFlightEntry({
      ownerId: userRef.current?.uid || 'local',
      callsign: callsignRef.current,
      aircraft: aircraftRef.current,
      origin: params.origin,
      durationSec,
      maxAltitudeM,
      maxSpeedKt,
      landingGrade: params.landingGrade,
      score,
    });
    setLocalBestScore(getLocalBestScore());
    setHighscoreVersion((v) => v + 1);
    setLogSaved(true);
    if (score > careerStatsRef.current.bestScore) {
      commitCareerStatsRef.current({ ...careerStatsRef.current, bestScore: score }, true);
    }

    const activeUser = userRef.current;
    if (activeUser && activeUser.emailVerified) {
      void saveFlightResult({
        uid: activeUser.uid,
        callsign: callsignRef.current,
        aircraft: aircraftRef.current,
        origin: params.origin,
        durationSec,
        maxAltitudeM,
        maxSpeedKt,
        landingGrade: params.landingGrade,
        score,
      }).catch((err) => {
        console.warn('Cloud highscore sync skipped:', err);
      });
    }
    return score;
  };
  const recordRunRef = useRef(recordRunToHighscore);
  recordRunRef.current = recordRunToHighscore;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  // Listen for Google Maps Platform quota events
  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        try {
          const p = await ensurePilotProfile(u.uid, u.email || '', u.displayName || 'PILOT');
          setProfile(p);
          setCallsign(p.callsign);
          setAuthError(null);
        } catch (err) {
          console.error('Profil konnte nicht geladen werden:', err);
        }
      } else {
        setProfile(null);
      }
    });
    return unsub;
  }, []);

  // Mount WebSocket multiplayer client
  useEffect(() => {
    const client = new MultiplayerClient({
      onStatus: (status) => setMpStatus(status),
      onPlayersChange: (players) => {
        setRemotePlayers(players);
        engineRef.current?.syncRemotePlayers(players);
      },
      onChat: (msg) => {
        setMpChat((prev) => [...prev.slice(-49), msg]);
      },
      onSabotage: (evt) => {
        setSabotageEvents((prev) => [evt, ...prev].slice(0, 20));
        const meta = SABOTAGE_CATALOG[evt.action];
        const selfId = client.getSelfId();
        if (evt.isAi) {
          engineRef.current?.sabotageAiAircraft(evt.targetId, evt.action, evt.durationSec);
          showToast(`${evt.fromCallsign} → ${evt.targetCallsign}: ${meta.shortLabel}`);
        } else if (selfId && evt.targetId === selfId) {
          engineRef.current?.applyLocalSabotage(evt.action, evt.fromCallsign, evt.durationSec);
          showToast(`SABOTAGE durch ${evt.fromCallsign}: ${meta.label}! [X] Flares`);
        } else {
          engineRef.current?.markRemoteSabotaged(evt.targetId, evt.action, evt.durationSec);
          showToast(`${evt.fromCallsign} sabotiert ${evt.targetCallsign} (${meta.shortLabel})`);
        }
      },
      onSabotageRejected: (reason, retryAfterMs) => {
        const until = Date.now() + Math.max(0, retryAfterMs);
        setSabotageCooldownUntilMs(until);
        setCooldownNowMs(Date.now());
        showToast(reason);
      },
      onFlare: (playerId, x, y, z) => {
        if (playerId !== client.getSelfId()) {
          engineRef.current?.spawnFlareBurst(x, y, z, '#fef08a', 14);
        }
      },
      onEconomySync: (payload) => {
        setTariffs(payload.tariffs);
        setLandingFee(payload.landingFee);
        setStandings(payload.standings);
        setWinnerId(payload.winnerId);
        setGoalEuro(payload.goalEuro);
        const myId = client.getSelfId();
        setSelfId(myId);
        if (myId) {
          const me = payload.standings.find((s) => s.id === myId);
          if (me) setMoney(me.money);
        }
      },
      onEconomyToast: (text) => {
        showToast(text);
      },
      onClearanceStatus: (kind, status, by) => {
        engineRef.current?.setClearanceStatus(kind, status);
        const kindWord = kind === 'takeoff' ? 'Startfreigabe' : 'Landefreigabe';
        if (status === 'granted') {
          showToast(`${kindWord} erteilt (${by})`);
        } else if (status === 'denied') {
          showToast(`${kindWord} abgelehnt (${by})!`);
        } else if (status === 'pending') {
          showToast(`${kindWord} beim Tower angefragt…`);
        }
      },
      onClearanceQueue: (requests) => {
        setClearanceQueue(requests);
      },
    });
    mpRef.current = client;
    client.connect(room, callsignRef.current, aircraftRef.current, roleRef.current, moneyRef.current);
    return () => {
      client.disconnect();
      mpRef.current = null;
    };
    // Connect once on mount; room switches go through switchRoom
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mount Three.js FlightEngine3D once inside isolated empty container
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const audio = new FlightAudio();
    audioRef.current = audio;

    const engine = new FlightEngine3D({
      container,
      audio,
      initialAircraft: aircraftRef.current,
      initialAirport: startAirportRef.current,
      initialWeather: WEATHER_PRESETS.clear,
      callbacks: {
        onHudUpdate: (snap) => {
          setHud(snap);
          setCameraMode(engine.getCameraMode());
          setMuted(audio.isMuted());

          if (phaseRef.current === 'playing' && roleRef.current !== 'manager') {
            const cur = careerStatsRef.current;
            let dt = 0;
            if (snap.flightTimeSec < lastFlightTimeRef.current) {
              lastFlightTimeRef.current = snap.flightTimeSec;
            } else {
              dt = Math.min(5, snap.flightTimeSec - lastFlightTimeRef.current);
              lastFlightTimeRef.current = snap.flightTimeSec;
            }
            const altMslM = Math.max(0, snap.altitudeFt * 0.3048);
            const nextAlt = Math.max(cur.maxAltitudeM, Math.round(altMslM));
            const nextSpd = Math.max(cur.maxSpeedKt, Math.round(snap.iasKt));
            const nextTime = Number((cur.totalFlightSeconds + dt).toFixed(1));
            const recordBroken = nextAlt > cur.maxAltitudeM || nextSpd > cur.maxSpeedKt;
            const crossedVeteran = cur.totalFlightSeconds < 1800 && nextTime >= 1800;
            if (dt > 0 || recordBroken) {
              commitCareerStatsRef.current(
                {
                  ...cur,
                  maxAltitudeM: nextAlt,
                  maxSpeedKt: nextSpd,
                  totalFlightSeconds: nextTime,
                },
                recordBroken || crossedVeteran
              );
            }
          }
        },
        onPhaseChange: (nextPhase, snap) => {
          phaseRef.current = nextPhase;
          setPhase(nextPhase);
          setHud(snap);
          if (nextPhase === 'playing') {
            lastFlightTimeRef.current = snap.flightTimeSec;
            setLogSaved(false);
            setDebriefOpen(false);
            setLastReport(null);
          }
        },
        onLandingReport: (report) => {
          const totalScore = recordRunRef.current({
            landingScore: report.score,
            landingGrade: report.grade,
            origin: report.airportId,
            crashed: report.grade === 'Bruchlandung',
          });
          setLastReport({ ...report, score: Math.max(report.score, totalScore) });
          if (report.grade !== 'Bruchlandung') {
            const cur = careerStatsRef.current;
            commitCareerStatsRef.current(
              {
                ...cur,
                totalLandings: cur.totalLandings + 1,
                perfectLandings: cur.perfectLandings + (report.grade === 'Perfekt' ? 1 : 0),
                bestScore: Math.max(cur.bestScore, totalScore),
              },
              true
            );
          }
          const sent = mpRef.current?.sendLandingResult(report.grade, report.onRunway);
          if (!sent) {
            const payout = computeLandingPayout({
              grade: report.grade,
              onRunway: report.onRunway,
              role: roleRef.current,
              landingFee: landingFeeRef.current,
            });
            setMoney((prev) => Math.max(0, prev + payout.net));
            showToast(
              report.grade === 'Bruchlandung'
                ? `Bruchlandung · Reparatur -€ 1.200${totalScore > 0 ? ` · ${totalScore} Pkt` : ''}`
                : `Landung: ${report.gradeLabel} (${report.vsFpm} fpm) · ${payout.net >= 0 ? '+' : ''}${formatEuro(payout.net)} · ${totalScore} Pkt`
            );
          }
          if (report.grade === 'Bruchlandung') {
            setDebriefOpen(true);
          }
        },
        onMultiplayerPublish: (snap) => {
          if (roleRef.current === 'manager') return;
          mpRef.current?.sendState({
            callsign: callsignRef.current,
            aircraft: aircraftRef.current,
            x: snap.x,
            y: snap.y,
            z: snap.z,
            qx: snap.qx,
            qy: snap.qy,
            qz: snap.qz,
            qw: snap.qw,
            headingDeg: snap.headingDeg,
            altitudeM: snap.altitudeM,
            iasKt: snap.iasKt,
            throttle: snap.throttle,
            gearDown: snap.gearDown,
          });
        },
        onViolation: (_kind, fineEur, reason) => {
          const sent = mpRef.current?.sendFine(fineEur, reason);
          if (!sent) {
            setMoney((prev) => Math.max(0, prev - fineEur));
          }
          showToast(`STRAFE -${formatEuro(fineEur)}: ${reason} · POLIZEI-1 alarmiert!`);
        },
        onShieldCollisionRemote: (targetId, shielded) => {
          mpRef.current?.sendCollisionHit(targetId, shielded);
        },
        onCollisionFeedback: (targetCallsign, shielded) => {
          if (shielded) {
            showToast(`Kollisions-Schutz aktiv: Nur ${targetCallsign} getroffen!`);
          } else {
            showToast(`Kollision mit ${targetCallsign} – Triebwerksbrand! Auf Wasser notlanden!`);
          }
        },
        onWaterExtinguished: (report) => {
          const totalScore = recordRunRef.current({
            landingScore: Math.max(report.score, 900),
            landingGrade: report.grade,
            origin: report.airportId,
            crashed: false,
            missionRewardEur: 1500,
          });
          setLastReport({ ...report, score: Math.max(report.score, totalScore) });
          const cur = careerStatsRef.current;
          commitCareerStatsRef.current(
            {
              ...cur,
              totalLandings: cur.totalLandings + 1,
              perfectLandings: cur.perfectLandings + (report.grade === 'Perfekt' ? 1 : 0),
              rescueCount: cur.rescueCount + 1,
              bestScore: Math.max(cur.bestScore, totalScore),
            },
            true
          );
          const sent = mpRef.current?.sendMissionReward(1500, 'Notwasserung');
          if (!sent) {
            setMoney((prev) => prev + 1500);
          }
          showToast(`Notwasserung erfolgreich! +€ 1.500 · ${totalScore} Pkt`);
        },
        onFaultAlert: (_faultId, message) => {
          showToast(message);
        },
        onMissionComplete: (mission, reward) => {
          const totalScore = recordRunRef.current({
            landingScore: 800,
            landingGrade: 'Perfekt',
            origin: mission.toAirport || startAirportRef.current,
            crashed: false,
            missionRewardEur: reward.total,
          });
          const isRescue =
            mission.type === 'medical' ||
            mission.type === 'firefighting' ||
            aircraftRef.current === 'helicopter';
          const cur = careerStatsRef.current;
          commitCareerStatsRef.current(
            {
              ...cur,
              rescueCount: cur.rescueCount + (isRescue ? 1 : 0),
              bestScore: Math.max(cur.bestScore, totalScore),
            },
            true
          );
          const sent = mpRef.current?.sendMissionReward(reward.total, mission.title);
          if (!sent) {
            setMoney((prev) => prev + reward.total);
          }
          showToast(`Auftrag erfüllt (${mission.title}): +${formatEuro(reward.total)} · ${totalScore} Pkt`);
        },
        onFuelAlert: (msg) => {
          showToast(msg);
        },
      },
    });
    engineRef.current = engine;

    // Support ?autostart=1 (&mode=airborne&airport=LOIK) for instant launch without pre-gesture AudioContext warning
    const params = new URLSearchParams(window.location.search);
    const rawAirportParam = params.get('airport')?.toUpperCase() as AirportId | undefined;
    const validAirportParam =
      rawAirportParam && rawAirportParam in AIRPORTS ? rawAirportParam : undefined;
    if (validAirportParam) {
      setStartAirport(validAirportParam);
      engine.setStartAirport(validAirportParam);
    }
    if (params.get('autostart') === '1') {
      const m = params.get('mode') === 'airborne' ? 'airborne' : 'runway';
      setStartMode(m);
      engine.startFlight(m, true, validAirportParam);
    }

    const onFirstGesture = () => {
      audio.unlock();
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    window.addEventListener('keydown', onFirstGesture, { once: true });

    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      engine.dispose();
      engineRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  const handleStart = (mode: 'runway' | 'airborne' = startMode) => {
    setMapOpen(false);
    setAtcOpen(false);
    setMpOpen(false);
    setTacticsOpen(false);
    setTechOpen(false);
    setMissionsOpen(false);
    setLogbookOpen(false);
    setDebriefOpen(false);
    setStartMode(mode);
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.startFlight(mode, false, startAirport);
    if (role === 'manager') {
      engineRef.current?.setManagerMode(true);
      setCameraMode('tower');
      setManagerOpen(true);
    } else {
      engineRef.current?.setManagerMode(false);
      setManagerOpen(false);
    }
  };

  // Persist wallet locally and sync live active Werbetarife onto 3D airport billboards
  useEffect(() => {
    try {
      window.localStorage.setItem('alpenflug_money_v1', String(Math.round(money)));
    } catch {
      // ignore storage errors
    }
  }, [money]);

  // Merge cloud profile into career stats & unlock any earned achievements on load
  useEffect(() => {
    const merged = mergeProfileIntoStats(careerStatsRef.current, profile);
    commitCareerStatsRef.current(merged, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  useEffect(() => {
    engineRef.current?.setAdTariffs(tariffs);
  }, [tariffs, phase]);

  // Keep engine strictly in Verwalter (no-pilot) mode whenever role is 'manager'
  useEffect(() => {
    const isManager = role === 'manager';
    engineRef.current?.setManagerMode(isManager);
    if (isManager) {
      setCameraMode('tower');
    }
  }, [role]);

  // Offline fallback economy tick when playing disconnected as Verwalter or Beides
  useEffect(() => {
    if (mpStatus === 'connected' || phase !== 'playing') return;
    if (role !== 'manager' && role !== 'both') return;
    const id = window.setInterval(() => {
      const earned = computeAdIncomePerTick(tariffs, 4, 5);
      if (earned > 0) {
        setMoney((prev) => prev + earned);
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [mpStatus, phase, role, tariffs]);

  const handleSelectAircraft = (id: AircraftId) => {
    setAircraft(id);
    engineRef.current?.setAircraft(id);
    mpRef.current?.switchRoom(room, callsign, id, role);
  };

  const handleSelectStartAirport = (id: AirportId) => {
    setStartAirport(id);
    engineRef.current?.setStartAirport(id);
  };

  const handleSelectNavAirport = (id: AirportId | null) => {
    engineRef.current?.setNavAirport(id);
    if (id === null) {
      showToast('Nav/ILS: Auto (nächster Platz)');
    } else {
      const ap = AIRPORTS[id];
      showToast(`Nav/ILS: ${id} · ${ap.city} (Piste ${ap.runwayLabel})`);
    }
  };

  const handleSelectWeather = async (preset: WeatherPreset) => {
    setWeatherPreset(preset);
    setWeatherError(null);
    if (preset === 'live') {
      await handleRefreshLiveWeather();
      return;
    }
    const w = WEATHER_PRESETS[preset];
    setWeather(w);
    engineRef.current?.setWeather(w);
  };

  const handleRefreshLiveWeather = async () => {
    setWeatherLoading(true);
    setWeatherError(null);
    const ap = AIRPORTS[startAirportRef.current];
    const coords = worldToLatLng(ap.x, ap.z);
    const res = await fetchLiveWeather(coords.lat, coords.lng);
    setWeatherLoading(false);
    if (res.weather) {
      setWeather(res.weather);
      setWeatherPreset('live');
      engineRef.current?.setWeather(res.weather);
      showToast(`Live-Wetter aktualisiert: ${res.weather.conditionLabel}`);
    } else if (res.error) {
      setWeatherError(res.error);
    }
  };

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    }
  };

  const handleSignOut = async () => {
    await signOutPilot();
  };

  const handleSaveCurrentFlight = async () => {
    if (savingLog || logSaved) return;
    setSavingLog(true);
    try {
      const snap = engineRef.current?.getSnapshot() ?? hud;
      const grade = lastReport?.grade || hud.landingGrade || (hud.crashed ? 'Bruchlandung' : 'Sanft');
      const score = computeFlightRunScore({
        landingScore: lastReport?.score ?? hud.score,
        distanceM: snap.distanceM,
        maxAltitudeM: snap.maxAltitudeM,
        durationSec: snap.flightTimeSec,
        crashed: hud.crashed,
      });
      const origin = lastReport?.airportId || hud.startAirportId;

      recordLocalFlightEntry({
        ownerId: user?.uid || 'local',
        callsign,
        aircraft,
        origin,
        durationSec: snap.flightTimeSec,
        maxAltitudeM: snap.maxAltitudeM,
        maxSpeedKt: snap.maxSpeedKt,
        landingGrade: grade,
        score,
      });
      setLocalBestScore(getLocalBestScore());
      setHighscoreVersion((v) => v + 1);

      if (user && user.emailVerified) {
        await saveFlightResult({
          uid: user.uid,
          callsign,
          aircraft,
          durationSec: snap.flightTimeSec,
          maxAltitudeM: snap.maxAltitudeM,
          maxSpeedKt: snap.maxSpeedKt,
          landingGrade: grade,
          score,
          origin,
        });
      }
      setLogSaved(true);
      showToast(`Flug (${score} Pkt) im Hiscore gespeichert.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingLog(false);
    }
  };

  const handleSwitchRoom = (newRoom: string, newCallsign: string) => {
    const cleanRoom = newRoom.trim().toUpperCase().slice(0, 16) || 'ALPEN-1';
    const cleanCall = newCallsign.trim().slice(0, 18) || 'PILOT';
    setRoom(cleanRoom);
    setCallsign(cleanCall);
    mpRef.current?.switchRoom(cleanRoom, cleanCall, aircraft, role);
    showToast(`Raum ${cleanRoom} aktiv`);
  };

  // Smooth countdown timer only while sabotage cooldown is active
  useEffect(() => {
    if (sabotageCooldownUntilMs <= Date.now()) return;
    setCooldownNowMs(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setCooldownNowMs(now);
      if (now >= sabotageCooldownUntilMs) {
        window.clearInterval(id);
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [sabotageCooldownUntilMs]);

  const sabotageCooldownSec = Math.max(0, (sabotageCooldownUntilMs - cooldownNowMs) / 1000);

  const handleSabotage = (
    action: SabotageAction,
    targetId: string,
    targetCallsign: string,
    isAi: boolean
  ) => {
    const now = Date.now();
    if (now < sabotageCooldownUntilMs) {
      const waitSec = ((sabotageCooldownUntilMs - now) / 1000).toFixed(1);
      showToast(`Störsystem lädt noch (${waitSec}s)`);
      return;
    }

    const meta = SABOTAGE_CATALOG[action];
    if (targetId === 'police-1') {
      engineRef.current?.sabotagePolice(action, meta.durationSec);
      const evt: SabotageEvent = {
        id: `local-${now}-${Math.random().toString(36).slice(2, 6)}`,
        fromId: 'self',
        fromCallsign: callsign,
        targetId,
        targetCallsign,
        isAi: true,
        action,
        durationSec: meta.durationSec,
        timestamp: now,
      };
      setSabotageEvents((prev) => [evt, ...prev].slice(0, 20));
      setSabotageCooldownUntilMs(now + 5500);
      setCooldownNowMs(now);
      showToast(`${meta.shortLabel} auf POLIZEI-1 ausgelöst`);
      return;
    }

    const sentToServer = mpStatus === 'connected' && mpRef.current?.sendSabotage(action, targetId, targetCallsign, isAi);
    if (sentToServer) {
      setSabotageCooldownUntilMs(now + 5600);
      setCooldownNowMs(now);
      return;
    }

    // Offline solo fallback for AI traffic only (never fakes real multiplayer pilots)
    if (isAi) {
      const ok = engineRef.current?.sabotageAiAircraft(targetId, action, meta.durationSec);
      if (ok) {
        const evt: SabotageEvent = {
          id: `local-${now}-${Math.random().toString(36).slice(2, 6)}`,
          fromId: 'self',
          fromCallsign: callsign,
          targetId,
          targetCallsign,
          isAi: true,
          action,
          durationSec: meta.durationSec,
          timestamp: now,
        };
        setSabotageEvents((prev) => [evt, ...prev].slice(0, 20));
        setSabotageCooldownUntilMs(now + 5500);
        setCooldownNowMs(now);
        showToast(`${meta.shortLabel} auf ${targetCallsign} ausgelöst`);
      }
    } else {
      showToast('Keine Multiplayer-Verbindung aktiv.');
    }
  };

  const handleDeployFlares = () => {
    const fired = engineRef.current?.deployFlares();
    if (!fired) return;
    mpRef.current?.sendFlare();
    showToast('Flares gezündet – Störung abgewehrt!');
  };

  const handleSetAutopilotMode = (mode: AutopilotMode) => {
    engineRef.current?.setAutopilotMode(mode);
    const label =
      mode === 'off'
        ? 'KI-Autopilot aus'
        : mode === 'ils'
          ? 'KI-Autopilot: ILS-Anflug'
          : mode === 'hold'
            ? 'KI-Autopilot: Hold (300 m)'
            : mode === 'ram'
              ? 'Kollider-Autopilot aktiv: Ziel auf Rammkurs!'
              : 'KI-Autopilot: Ziel verfolgen';
    showToast(label);
  };

  const handleRequestClearance = (kind: ClearanceKind) => {
    engineRef.current?.setClearanceStatus(kind, 'pending');
    const sent = mpStatus === 'connected' && mpRef.current?.sendClearanceRequest(kind);
    if (!sent) {
      const kindWord = kind === 'takeoff' ? 'Startfreigabe' : 'Landefreigabe';
      const apId = kind === 'takeoff' ? hud.nearestAirport.id : hud.ils.airportId;
      showToast(`${kindWord} bei Tower ${apId} angefragt…`);
      window.setTimeout(() => {
        engineRef.current?.setClearanceStatus(kind, 'granted');
        showToast(`${kindWord} erteilt (Tower ${apId})`);
      }, 900);
    }
  };

  const handleDecideClearance = (playerId: string, kind: ClearanceKind, approved: boolean) => {
    mpRef.current?.sendClearanceDecision(playerId, kind, approved);
    setClearanceQueue((prev) => prev.filter((q) => !(q.playerId === playerId && q.kind === kind)));
    showToast(
      `${kind === 'takeoff' ? 'Startfreigabe' : 'Landefreigabe'} ${approved ? 'erteilt' : 'abgelehnt'}`
    );
  };

  const handleToggleCollisionShield = () => {
    const next = !hud.collisionShield;
    engineRef.current?.setCollisionShield(next);
    showToast(
      next
        ? 'Kollisions-Schutz AKTIV – Nur der Gegner nimmt Schaden!'
        : 'Kollisions-Schutz deaktiviert'
    );
  };

  const handleClearWanted = () => {
    if (hud.wantedLevel <= 0) return;
    if (moneyRef.current < BRIBE_CLEAR_WANTED_EUR) {
      showToast(`Nicht genug Geld für Bußgeld (${formatEuro(BRIBE_CLEAR_WANTED_EUR)})`);
      return;
    }
    const sent = mpRef.current?.sendFine(BRIBE_CLEAR_WANTED_EUR, 'Polizei-Bußgeld beglichen');
    if (!sent) {
      setMoney((prev) => Math.max(0, prev - BRIBE_CLEAR_WANTED_EUR));
    }
    engineRef.current?.clearWanted();
    showToast('Bußgeld bezahlt · Polizei-Fahndung beendet');
  };

  const handleIgniteTestFire = () => {
    engineRef.current?.igniteFire(45);
    showToast('Triebwerksbrand! Sofort auf dem See notwassern!');
  };

  const handleSetTimeOfDay = (tod: TimeOfDay) => {
    engineRef.current?.setTimeOfDay(tod);
    const label = tod === 'day' ? 'Tageslicht' : tod === 'dusk' ? 'Abenddämmerung' : 'Nachtflug';
    showToast(`Beleuchtung: ${label}`);
  };

  const handleSelectTarget = (id: string) => {
    engineRef.current?.setSelectedTargetId(id);
  };

  const handleQuickSabotageFromMp = (targetId: string, _targetCallsign: string) => {
    engineRef.current?.setSelectedTargetId(targetId);
    setMpOpen(false);
    setAtcOpen(false);
    setManagerOpen(false);
    setTacticsOpen(true);
  };

  const handleChangeRole = (nextRole: PlayerRole) => {
    setRole(nextRole);
    mpRef.current?.sendRole(nextRole);
    if (phase === 'playing') {
      if (nextRole === 'manager') {
        engineRef.current?.setManagerMode(true);
        setCameraMode('tower');
        showToast('Verwalter-Modus: Nur verwalten, kein Steuern');
      } else {
        engineRef.current?.setManagerMode(false);
        if (cameraMode === 'tower') {
          setCameraMode('chase');
        }
        showToast(nextRole === 'both' ? 'Rolle: Pilot & Verwalter' : 'Rolle: Pilot');
      }
    }
  };

  const handleUpsertTariff = (raw: Partial<AdTariff>) => {
    const sent = mpRef.current?.upsertTariff(raw);
    if (!sent) {
      const clean = sanitizeTariffInput(raw, `local-${Date.now().toString(36)}`);
      setTariffs((prev) => {
        const idx = prev.findIndex((t) => t.id === clean.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = clean;
          return copy;
        }
        return prev.length < 8 ? [...prev, clean] : prev;
      });
    }
  };

  const handleDeleteTariff = (tariffId: string) => {
    const sent = mpRef.current?.deleteTariff(tariffId);
    if (!sent) {
      setTariffs((prev) => prev.filter((t) => t.id !== tariffId));
    }
  };

  const handleChangeLandingFee = (fee: number) => {
    const clamped = Math.max(0, Math.min(1500, Math.round(fee)));
    setLandingFee(clamped);
    mpRef.current?.setLandingFee(clamped);
  };

  const handleToggleTowerView = () => {
    const nextCam: CameraMode = cameraMode === 'tower' ? 'chase' : 'tower';
    engineRef.current?.setCameraMode(nextCam);
    setCameraMode(nextCam);
  };

  const handleAcceptMission = (mission: FlightMission) => {
    engineRef.current?.acceptMission(mission);
    setMissionsOpen(false);
    showToast(`Auftrag angenommen: ${mission.title}`);
  };

  const handleRefuelService = () => {
    if (!hud.canRefuelService) {
      showToast('Tanken & Wartung nur am Boden im Stillstand (< 12 kt)');
      return;
    }
    const { totalCost } = computeGroundServiceCost(hud.fuelPct, hud.activeFaults.length);
    if (totalCost > moneyRef.current) {
      showToast(`Nicht genug Geld für Bodenservice (${formatEuro(totalCost)})`);
      return;
    }
    const ok = engineRef.current?.refuelAndRepair(true);
    if (ok) {
      const sent = mpRef.current?.sendGroundService(totalCost, 'Tanken & Bodenwartung');
      if (!sent) {
        setMoney((prev) => Math.max(0, prev - totalCost));
      }
      showToast(`Bodenservice abgeschlossen (-${formatEuro(totalCost)})`);
    }
  };

  const effectiveStandings: EconomyStanding[] =
    standings.length > 0
      ? standings
      : computeStandings([
          {
            id: selfId || 'self',
            callsign,
            role,
            money,
            color: '#f59e0b',
            activeTariffCount: tariffs.filter((t) => t.active).length,
          },
        ]).standings;
  const effectiveWinnerId = winnerId ?? effectiveStandings[0]?.id ?? null;
  const isSelfWinner = Boolean(
    effectiveWinnerId && ((selfId && effectiveWinnerId === selfId) || effectiveWinnerId === 'self')
  );

  const currentSpec = AIRCRAFT_SPECS[aircraft];

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b1622]">
      {/* Isolated WebGL canvas mount container (never re-rendered by React HUD updates) */}
      <div
        ref={canvasMountRef}
        data-testid="flight-canvas-mount"
        className="fixed inset-0 w-full h-full z-0"
      />

      {/* Demo Key Quota Banner (Google Maps Platform Case A) */}
      {gmpQuotaExceeded && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm text-center shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Ephemeral HUD toast (placed cleanly above bottom bar so PAPI 08 stays unobstructed) */}
      {toast && phase === 'playing' && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-md border border-amber-400/50 text-xs font-semibold text-amber-200 shadow-lg whitespace-nowrap"
             style={{ backgroundColor: 'rgba(9, 17, 28, 0.9)' }}>
          {toast}
        </div>
      )}

      {/* TITLE SCREEN OVERLAY */}
      {phase === 'title' && (
        <div
          className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10"
          style={{
            paddingTop: 'max(1.5rem, env(safe-area-inset-top))',
            paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
            paddingLeft: 'max(1.5rem, env(safe-area-inset-left))',
            paddingRight: 'max(1.5rem, env(safe-area-inset-right))',
          }}
        >
          {/* Top-left lockup over calm Alpine sky negative space */}
          <div className="flex items-start justify-between gap-6">
            <div className="pointer-events-auto max-w-md space-y-5">
              {/* Bespoke inline SVG Title Emblem */}
              <div className="space-y-2">
                <svg
                  viewBox="0 0 436 90"
                  className="w-[310px] sm:w-[400px] h-auto drop-shadow-[0_4px_16px_rgba(7,16,28,0.55)]"
                  aria-label="ALPENFLUG"
                >
                  <path
                    d="M6 52 L28 18 L46 44 L58 28 L76 52 Z"
                    fill="#f8fafc"
                    fillOpacity="0.95"
                  />
                  <path
                    d="M16 58 L70 40 L63 49 L76 54 L20 62 Z"
                    fill="#f59e0b"
                  />
                  <text
                    x="92"
                    y="54"
                    fill="#f8fafc"
                    fontFamily="Barlow Condensed, sans-serif"
                    fontWeight="700"
                    fontSize="56"
                    letterSpacing="4"
                  >
                    ALPENFLUG
                  </text>
                  <line x1="92" y1="64" x2="418" y2="64" stroke="#f59e0b" strokeWidth="2.5" />
                  <text
                    x="92"
                    y="82"
                    fill="#e2e8f0"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                    fontWeight="500"
                    fontSize="11.5"
                    letterSpacing="2.4"
                  >
                    4 ALPEN-FLUGHÄFEN · 3D-FLUGSIMULATOR
                  </text>
                </svg>
              </div>

              {/* Compact setup controls (no cards-inside-cards, solid dark translucent panel) */}
              <div
                className="p-4 rounded-lg border border-white/15 space-y-3"
                style={{ backgroundColor: 'rgba(9, 18, 30, 0.78)' }}
              >
                {/* Role choice: Pilot / Verwalter / Beides */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-300">Rolle wählen</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      ['pilot', 'Pilot', <Plane key="p" className="w-3.5 h-3.5" />],
                      ['manager', 'Verwalter', <Briefcase key="m" className="w-3.5 h-3.5" />],
                      ['both', 'Beides', <Layers key="b" className="w-3.5 h-3.5" />],
                    ] as const).map(([id, label, icon]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleChangeRole(id)}
                        className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                          role === id
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        {icon}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-300 leading-snug pt-0.5">
                    {role === 'pilot'
                      ? 'Fliegen & sicher landen für Prämien. Wer am meisten € hat, gewinnt.'
                      : role === 'manager'
                        ? 'Werbetarife & Landegebühren verwalten, Tower-Blick & Geld verdienen.'
                        : 'Fliegen, landen und gleichzeitig Werbetarife als Verwalter steuern.'}
                  </p>
                </div>

                {/* Aircraft & Mission pickers (hidden for pure Verwalter) */}
                {role !== 'manager' && (
                  <>
                    <div className="space-y-1.5 pt-1 border-t border-white/10">
                      <div className="text-[11px] font-medium text-slate-300">Luftfahrzeug wählen</div>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                        {AIRCRAFT_LIST.map((ac) => (
                          <button
                            key={ac.id}
                            type="button"
                            onClick={() => handleSelectAircraft(ac.id)}
                            className={`px-1.5 py-1.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                              aircraft === ac.id
                                ? 'bg-amber-500 text-slate-950 font-semibold'
                                : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            {ac.shortName}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-slate-300 leading-snug pt-0.5">
                        {currentSpec.name} · {currentSpec.description}
                      </p>
                    </div>

                    <div className="space-y-1.5 pt-1 border-t border-white/10">
                      <div className="text-[11px] font-medium text-slate-300">Startflughafen</div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {AIRPORT_LIST.map((ap) => (
                          <button
                            key={ap.id}
                            type="button"
                            onClick={() => handleSelectStartAirport(ap.id)}
                            className={`px-1.5 py-1.5 rounded text-left transition-colors ${
                              startAirport === ap.id
                                ? 'bg-sky-500 text-slate-950 font-semibold'
                                : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <div className="text-[11px] font-bold leading-tight hud-num">{ap.id}</div>
                            <div className="text-[9.5px] opacity-85 truncate">{ap.city}</div>
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-slate-300 leading-snug">
                        {AIRPORTS[startAirport].name} · Piste {AIRPORTS[startAirport].runwayLabel} · {AIRPORTS[startAirport].elevationMsl} m
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10">
                      <div>
                        <div className="text-[11px] text-slate-400 mb-1">Mission</div>
                        <div className="flex rounded bg-slate-900/90 p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setStartMode('runway')}
                            className={`flex-1 py-1 rounded transition-colors whitespace-nowrap ${
                              startMode === 'runway' ? 'bg-sky-600 text-white' : 'text-slate-300'
                            }`}
                          >
                            Piste {AIRPORTS[startAirport].runwayPrimary}
                          </button>
                          <button
                            type="button"
                            onClick={() => setStartMode('airborne')}
                            className={`flex-1 py-1 rounded transition-colors whitespace-nowrap ${
                              startMode === 'airborne' ? 'bg-sky-600 text-white' : 'text-slate-300'
                            }`}
                          >
                            Endanflug
                          </button>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="weather-sel" className="block text-[11px] text-slate-400 mb-1">
                          Wetter
                        </label>
                        <select
                          id="weather-sel"
                          value={weatherPreset}
                          onChange={(e) => void handleSelectWeather(e.target.value as WeatherPreset)}
                          className="w-full bg-slate-900/90 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-amber-400"
                        >
                          <option value="clear">Klar (Schwachwind)</option>
                          <option value="alpine_breeze">Alpenbrise & Thermik</option>
                          <option value="crosswind">Starker Seitenwind</option>
                          <option value="storm_rain">Gewitter & Starkregen</option>
                          <option value="snow_fog">Schnee & CAT-III Nebel</option>
                          <option value="live">Live-Wetter (Google)</option>
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {role === 'manager' && (
                  <div className="pt-1 border-t border-white/10">
                    <label htmlFor="weather-sel-mgr" className="block text-[11px] text-slate-400 mb-1">
                      Flughafen-Wetter
                    </label>
                    <select
                      id="weather-sel-mgr"
                      value={weatherPreset}
                      onChange={(e) => void handleSelectWeather(e.target.value as WeatherPreset)}
                      className="w-full bg-slate-900/90 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                    >
                      <option value="clear">Klar (Schwachwind)</option>
                      <option value="alpine_breeze">Alpenbrise & Thermik</option>
                      <option value="crosswind">Starker Seitenwind</option>
                      <option value="storm_rain">Gewitter & Starkregen</option>
                      <option value="snow_fog">Schnee & CAT-III Nebel</option>
                      <option value="live">Live-Wetter (Google)</option>
                    </select>
                  </div>
                )}

                {/* Primary Start CTA */}
                <button
                  type="button"
                  data-start="true"
                  onClick={() => handleStart(startMode)}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold tracking-wide transition-colors shadow-lg cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>
                    {role === 'manager'
                      ? 'Verwaltung öffnen'
                      : role === 'both'
                        ? 'Als Pilot & Verwalter starten'
                        : 'Flug starten'}
                  </span>
                </button>
              </div>
            </div>

            {/* Subtle top-right quick triggers */}
            <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => openLogbook('leaderboard')}
                className="flex items-center gap-1.5 px-3 py-2 rounded-md border border-amber-400/40 text-xs font-semibold text-amber-200 hover:bg-slate-800/90 transition-colors whitespace-nowrap"
                style={{ backgroundColor: 'rgba(9, 18, 30, 0.78)' }}
              >
                <Award className="w-3.5 h-3.5 text-amber-400" />
                <span className="hud-num">
                  Bestenliste{localBestScore > 0 ? ` (${localBestScore})` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMpOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-md border border-white/15 text-xs font-medium text-slate-100 hover:bg-slate-800/90 transition-colors whitespace-nowrap"
                style={{ backgroundColor: 'rgba(9, 18, 30, 0.72)' }}
              >
                <Users className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hud-num">
                  Multiplayer ({mpStatus === 'connected' ? remotePlayers.length + 1 : '–'})
                </span>
              </button>
              <button
                type="button"
                onClick={() => openLogbook('logs')}
                className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-md border border-white/15 text-xs font-medium text-slate-100 hover:bg-slate-800/90 transition-colors whitespace-nowrap"
                style={{ backgroundColor: 'rgba(9, 18, 30, 0.72)' }}
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                <span>{user ? profile?.callsign || 'Flugbuch' : 'Flugbuch'}</span>
              </button>
            </div>
          </div>

          {/* Flat borderless bottom control-hint line */}
          <div className="text-center text-xs text-slate-100/90 hud-stroke tracking-wide">
            {role === 'manager'
              ? 'Verwalter-Modus: Werbetarife & Landegebühren steuern · Rangliste im Blick · Kein Fliegen'
              : isTouchDevice
                ? 'iPad-Steuerung: Steuerknüppel rechts · Schub, Ruder & Bremse links · Taktik/KI & AP oben rechts'
                : 'W/S Steigen & Sinken · A/D Rollen · Q/E Ruder · Umschalt/Strg Schub · F Klappen · G Fahrwerk · B Bremse · Z KI-Autopilot · X Flares · C Kamera'}
          </div>
        </div>
      )}

      {/* PLAYING HUD */}
      {phase === 'playing' && (
        <>
          <FlightHud
            hud={hud}
            aircraftShortName={currentSpec.shortName}
            cameraMode={cameraMode}
            weather={weather}
            muted={muted}
            remoteCount={remotePlayers.length}
            mpStatus={mpStatus}
            onOpenMap={() => setMapOpen(true)}
            onToggleAtc={() => {
              setMpOpen(false);
              setTacticsOpen(false);
              setTechOpen(false);
              setMissionsOpen(false);
              setManagerOpen(false);
              setAtcOpen((v) => !v);
            }}
            onToggleMp={() => {
              setAtcOpen(false);
              setTacticsOpen(false);
              setTechOpen(false);
              setMissionsOpen(false);
              setManagerOpen(false);
              setMpOpen((v) => !v);
            }}
            onToggleMissions={() => {
              setAtcOpen(false);
              setMpOpen(false);
              setTacticsOpen(false);
              setTechOpen(false);
              setManagerOpen(false);
              setMissionsOpen((v) => !v);
            }}
            missionsOpen={missionsOpen}
            onToggleTactics={() => {
              setAtcOpen(false);
              setMpOpen(false);
              setTechOpen(false);
              setMissionsOpen(false);
              setManagerOpen(false);
              setTacticsOpen((v) => !v);
            }}
            onToggleTech={() => {
              setAtcOpen(false);
              setMpOpen(false);
              setTacticsOpen(false);
              setMissionsOpen(false);
              setManagerOpen(false);
              setTechOpen((v) => !v);
            }}
            techOpen={techOpen}
            onToggleManager={() => {
              setAtcOpen(false);
              setMpOpen(false);
              setTacticsOpen(false);
              setTechOpen(false);
              setMissionsOpen(false);
              setManagerOpen((v) => !v);
            }}
            onDeployFlares={handleDeployFlares}
            onTriggerExtinguisher={() => {
              if (engineRef.current?.triggerFireExtinguisher()) {
                showToast('Feuerlöscher ausgelöst – Brand gelöscht!');
              }
            }}
            onDropWater={() => {
              engineRef.current?.dropWater();
            }}
            onRefuelService={handleRefuelService}
            onRequestClearance={handleRequestClearance}
            onToggleCollisionShield={handleToggleCollisionShield}
            onClearWanted={handleClearWanted}
            money={money}
            role={role}
            isWinner={isSelfWinner}
            onOpenLogbook={(tab) => openLogbook(tab || 'leaderboard')}
            onOpenAchievements={() => setAchievementsOpen(true)}
            onOpenFlightPlan={() => setFlightPlanOpen(true)}
            onCycleCamera={() => {
              engineRef.current?.cycleCamera();
              setCameraMode(engineRef.current?.getCameraMode() || 'chase');
            }}
            onToggleMute={() => {
              const next = audioRef.current?.toggleMute() ?? false;
              setMuted(next);
            }}
            onPause={() => engineRef.current?.setPhase('paused')}
            onToggleGear={() => engineRef.current?.toggleGear()}
            onCycleFlaps={() => engineRef.current?.cycleFlaps()}
            onThrottleChange={(val) => engineRef.current?.setThrottle(val)}
            onToggleAutopilot={() => {
              const on = engineRef.current?.toggleAutopilot() ?? false;
              showToast(on ? 'KI-Autopilot aktiviert (ILS-Führung)' : 'KI-Autopilot aus (Manuell)');
            }}
            onOpenDebrief={() => setDebriefOpen(true)}
            onRepairAllFaults={() => engineRef.current?.repairAllFaults()}
            onTogglePitotHeat={() => engineRef.current?.togglePitotHeat()}
            onSelectNavAirport={handleSelectNavAirport}
            touchControlsVisible={touchControlsVisible}
            onToggleTouchControls={() => setTouchControlsVisible((v) => !v)}
          />
          <TouchFlightControls
            visible={touchControlsVisible && role !== 'manager'}
            throttle={hud.throttle}
            onThrottleChange={(val) => engineRef.current?.setThrottle(val)}
            onTouchInput={(partial) => engineRef.current?.setTouchInput(partial)}
          />
        </>
      )}

      {/* PAUSED MODAL */}
      {phase === 'paused' && (
        <div
          role="dialog"
          aria-label={role === 'manager' ? 'Verwaltung pausiert' : 'Flug pausiert'}
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65"
        >
          <div className="w-full max-w-sm rounded-lg border border-slate-700 bg-slate-900 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-2.5">
              {role === 'manager' ? (
                <Briefcase className="w-5 h-5 text-amber-400" />
              ) : (
                <Plane className="w-5 h-5 text-amber-400" />
              )}
              <h2 className="text-xl font-bold text-white" style={{ fontFamily: 'var(--font-display)' }}>
                {role === 'manager' ? 'VERWALTUNG PAUSIERT' : 'FLUG PAUSIERT'}
              </h2>
            </div>

            {role === 'manager' ? (
              <div className="grid grid-cols-3 gap-2 text-center py-2 border-y border-slate-800">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">Kasse</div>
                  <div className="hud-num text-sm font-bold text-amber-300">{formatEuro(money)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">Verkehr</div>
                  <div className="hud-num text-sm font-bold text-white">
                    {hud.aiTraffic.length + remotePlayers.length}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">Landegeb.</div>
                  <div className="hud-num text-sm font-bold text-emerald-300">{formatEuro(landingFee)}</div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 text-center py-2 border-y border-slate-800">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">Höhe</div>
                  <div className="hud-num text-sm font-bold text-white">{Math.round(hud.altitudeFt)} ft</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">IAS</div>
                  <div className="hud-num text-sm font-bold text-white">{Math.round(hud.iasKt)} kt</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase">Piste {hud.ils.activeRunway}</div>
                  <div className="hud-num text-sm font-bold text-sky-300">
                    {hud.onGround ? 'Boden' : `${hud.ils.distToThresholdNm.toFixed(1)} NM`}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => engineRef.current?.setPhase('playing')}
                className="w-full py-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold transition-colors"
              >
                {role === 'manager' ? 'Weiter verwalten' : 'Weiterfliegen'}
              </button>
              {role !== 'manager' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleStart('runway')}
                    className="py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors"
                  >
                    Start Piste {AIRPORTS[startAirport].runwayPrimary}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStart('airborne')}
                    className="py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors"
                  >
                    Endanflug {AIRPORTS[startAirport].runwayPrimary}
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setMapOpen(true)}
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 text-sky-400" />
                <span>Live-Karte</span>
              </button>
              {role !== 'manager' && (
                <button
                  type="button"
                  onClick={() => void handleSaveCurrentFlight()}
                  disabled={savingLog || logSaved}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-md border border-slate-700 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-60"
                >
                  {logSaved ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{logSaved ? 'Im Flugbuch gespeichert' : savingLog ? 'Speichert…' : 'Flug speichern'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => engineRef.current?.setPhase('title')}
                className="w-full py-1.5 text-xs text-slate-400 hover:text-white transition-colors"
              >
                Zurück zum Hauptmenü
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LANDING DEBRIEF / CRASH REPORT MODAL */}
      {(phase === 'gameover' || (debriefOpen && lastReport)) && (
        <div
          role="dialog"
          aria-label="Anflug- und Landebericht"
          className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/75"
        >
          {(() => {
            const report = lastReport || hud.landingReport;
            const isCrash = phase === 'gameover' || report?.grade === 'Bruchlandung';
            return (
              <div
                className={`w-full max-w-md rounded-lg border bg-slate-900 p-6 space-y-5 shadow-2xl ${
                  isCrash ? 'border-red-800/70' : 'border-emerald-700/70'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-[10px] tracking-[0.18em] text-slate-400 uppercase hud-num">
                      Anflug- & Landebericht · {report?.airportId || hud.ils.airportId}
                    </div>
                    <h2
                      className={`text-2xl font-bold ${isCrash ? 'text-red-400' : 'text-emerald-300'}`}
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {report ? report.gradeLabel.toUpperCase() : 'BRUCHLANDUNG'}
                    </h2>
                    <p className="text-xs text-slate-300">
                      {isCrash
                        ? report?.reason || hud.crashReason || 'Flugzeug beschädigt.'
                        : report?.onRunway
                          ? `Sichere Landung in ${report.airportName} (Piste ${report.runwayLabel}).`
                          : 'Landung außerhalb der befestigten Piste.'}
                    </p>
                  </div>
                  {!isCrash && report && (
                    <div className="text-right shrink-0">
                      <div className="text-[9px] text-slate-400 uppercase tracking-wider">Wertung</div>
                      <div className="hud-num text-xl font-bold text-amber-300">{report.score}</div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3 text-center py-3 border-y border-slate-800 hud-num">
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">Sinkrate</div>
                    <div className="text-sm font-bold text-white">{report ? `${report.vsFpm} fpm` : '–'}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">Aufsetz-IAS</div>
                    <div className="text-sm font-bold text-white">
                      {report && report.speedKt > 0 ? `${Math.round(report.speedKt)} kt` : '–'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">G-Last</div>
                    <div className="text-sm font-bold text-white">
                      {report ? `${report.gForce.toFixed(2)} G` : '–'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">Mitte</div>
                    <div className="text-sm font-bold text-sky-300">
                      {report ? `${Math.abs(report.centerlineOffsetM).toFixed(1)} m` : '–'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">Ab Schwelle</div>
                    <div className="text-sm font-bold text-sky-300">
                      {report ? `${Math.round(report.distFromThresholdM)} m` : '–'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase">Abheben</div>
                    <div className="text-sm font-bold text-slate-200">
                      {report && report.liftoffSpeedKt > 0 ? `${Math.round(report.liftoffSpeedKt)} kt` : '–'}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-start="true"
                      onClick={() => handleStart('runway')}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Start Piste {AIRPORTS[startAirport].runwayPrimary}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStart('airborne')}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-colors"
                    >
                      <Plane className="w-3.5 h-3.5" />
                      <span>Endanflug {AIRPORTS[startAirport].runwayPrimary}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveCurrentFlight()}
                      disabled={savingLog || logSaved}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-md border border-slate-700 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-60"
                    >
                      {logSaved ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5" />}
                      <span>{logSaved ? 'Im Hiscore gespeichert' : 'Im Flugbuch speichern'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openLogbook('leaderboard')}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-md border border-amber-400/40 bg-amber-950/35 text-xs font-medium text-amber-200 hover:bg-amber-900/50"
                    >
                      <Award className="w-3.5 h-3.5 text-amber-400" />
                      <span>Bestenliste</span>
                    </button>
                  </div>
                  {!isCrash && (
                    <button
                      type="button"
                      onClick={() => setDebriefOpen(false)}
                      className="w-full py-1.5 text-xs text-slate-300 hover:text-white transition-colors"
                    >
                      Weiterrollen auf Piste
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDebriefOpen(false);
                      engineRef.current?.setPhase('title');
                    }}
                    className="w-full py-1 text-xs text-slate-400 hover:text-white transition-colors"
                  >
                    Zurück zum Hauptmenü
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Drawers & Modals */}
      <AtcChatDrawer
        open={atcOpen}
        onClose={() => setAtcOpen(false)}
        hud={hud}
        aircraftName={currentSpec.name}
        windSpeedMs={weather.windSpeedMs}
        windDirDeg={weather.windDirDeg}
        callsign={callsign}
      />

      <MultiplayerDrawer
        open={mpOpen}
        onClose={() => setMpOpen(false)}
        status={mpStatus}
        room={room}
        callsign={callsign}
        remotePlayers={remotePlayers}
        chatMessages={mpChat}
        onSwitchRoom={handleSwitchRoom}
        onSendChat={(text) => mpRef.current?.sendChat(text)}
        onQuickSabotage={handleQuickSabotageFromMp}
      />

      <TacticsDrawer
        open={tacticsOpen}
        onClose={() => setTacticsOpen(false)}
        playerX={hud.x}
        playerZ={hud.z}
        remotePlayers={remotePlayers}
        aiTraffic={hud.aiTraffic}
        policeUnit={hud.policeUnit}
        selectedTargetId={hud.selectedTargetId}
        onSelectTarget={handleSelectTarget}
        onSabotage={handleSabotage}
        sabotageCooldownSec={sabotageCooldownSec}
        flareCooldownSec={hud.flareCooldownSec}
        onDeployFlares={handleDeployFlares}
        autopilotMode={hud.autopilotMode}
        onSetAutopilotMode={handleSetAutopilotMode}
        collisionShield={hud.collisionShield}
        onToggleCollisionShield={handleToggleCollisionShield}
        wantedLevel={hud.wantedLevel}
        onClearWanted={handleClearWanted}
        onFire={hud.onFire}
        onIgniteTestFire={handleIgniteTestFire}
        timeOfDay={hud.timeOfDay}
        onSetTimeOfDay={handleSetTimeOfDay}
        events={sabotageEvents}
        isManagerOnly={role === 'manager'}
      />

      <TechnicalControlsDrawer
        open={techOpen && role !== 'manager'}
        onClose={() => setTechOpen(false)}
        hud={hud}
        onSetAutopilotMode={handleSetAutopilotMode}
        onSetAutopilotTargets={(partial) => engineRef.current?.setAutopilotTargets(partial)}
        onSetTrimPitch={(val) => engineRef.current?.setTrimPitch(val)}
        onToggleSpoilers={() => engineRef.current?.toggleSpoilers()}
        onToggleReverseThrust={() => engineRef.current?.toggleReverseThrust()}
        onToggleParkingBrake={() => engineRef.current?.toggleParkingBrake()}
        onToggleGear={() => engineRef.current?.toggleGear()}
        onCycleFlaps={() => engineRef.current?.cycleFlaps()}
        onToggleEngineMaster={() => engineRef.current?.toggleEngineMaster()}
        onTriggerExtinguisher={() => {
          if (engineRef.current?.triggerFireExtinguisher()) {
            showToast('Feuerlöscher ausgelöst – Brand gelöscht!');
          }
        }}
        onSetLight={(key, enabled) => engineRef.current?.setLight(key, enabled)}
        onSetControlProfile={(partial) => engineRef.current?.setControlProfile(partial)}
        onToggleFault={(id) => engineRef.current?.toggleFault(id)}
        onRepairAllFaults={() => engineRef.current?.repairAllFaults()}
        onSetRandomFailures={(enabled) => {
          engineRef.current?.setRandomFailures(enabled);
          showToast(enabled ? 'Zufallsstörungen aktiviert' : 'Zufallsstörungen deaktiviert');
        }}
        onTogglePitotHeat={() => {
          const on = engineRef.current?.togglePitotHeat();
          showToast(on ? 'Pitot-Heizung AN' : 'Pitot-Heizung AUS');
        }}
        onRefuelService={handleRefuelService}
      />

      <MissionsDrawer
        open={missionsOpen && role !== 'manager'}
        onClose={() => setMissionsOpen(false)}
        hud={hud}
        money={money}
        onAcceptMission={handleAcceptMission}
        onAbandonMission={() => engineRef.current?.abandonMission()}
        onDropWater={() => {
          engineRef.current?.dropWater();
        }}
        onRefuelService={handleRefuelService}
      />

      <ManagerDrawer
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        role={role}
        onChangeRole={handleChangeRole}
        money={money}
        tariffs={tariffs}
        landingFee={landingFee}
        onUpsertTariff={handleUpsertTariff}
        onDeleteTariff={handleDeleteTariff}
        onChangeLandingFee={handleChangeLandingFee}
        standings={effectiveStandings}
        winnerId={effectiveWinnerId}
        goalEuro={goalEuro}
        activeFlightCount={hud.aiTraffic.length + remotePlayers.length}
        onToggleTowerView={handleToggleTowerView}
        isTowerView={cameraMode === 'tower'}
        selfId={selfId}
        clearanceQueue={clearanceQueue}
        onDecideClearance={handleDecideClearance}
      />

      <LiveMapModal
        open={mapOpen}
        onClose={() => setMapOpen(false)}
        hud={hud}
        remotePlayers={remotePlayers}
        aiTraffic={hud.aiTraffic}
        weather={weather}
        onRefreshLiveWeather={() => void handleRefreshLiveWeather()}
        weatherLoading={weatherLoading}
        weatherError={weatherError}
        quotaExceeded={gmpQuotaExceeded}
        onSelectNavAirport={handleSelectNavAirport}
      />

      <LogbookModal
        open={logbookOpen}
        onClose={() => setLogbookOpen(false)}
        user={user}
        profile={profile}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        authError={authError}
        initialTab={logbookTab}
        localCallsign={callsign}
        refreshKey={highscoreVersion}
      />

      <AchievementsModal
        isOpen={achievementsOpen}
        onClose={() => setAchievementsOpen(false)}
        stats={careerStats}
        unlockedIds={unlockedAchievements}
      />

      <FlightPlanModal
        isOpen={flightPlanOpen}
        onClose={() => setFlightPlanOpen(false)}
        currentX={hud.x || 0}
        currentZ={hud.z || 0}
      />
    </div>
  );
}
