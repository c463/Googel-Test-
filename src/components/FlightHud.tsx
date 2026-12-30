import React from 'react';
import {
  MapPin,
  Radio,
  Users,
  BookOpen,
  Camera,
  Volume2,
  VolumeX,
  Pause,
  Gamepad2,
  Navigation,
  FileText,
  Crosshair,
  ShieldAlert,
  Trophy,
  Shield,
  Siren,
  Flame,
  Droplets,
  CheckCircle2,
  Sliders,
  AlertTriangle,
  Wrench,
  Briefcase,
  Fuel,
  Award,
  Route,
} from 'lucide-react';
import type { HudSnapshot } from '../game/scene3d';
import { AIRPORTS, AIRPORT_LIST } from '../game/airports';
import { formatEuro } from '../game/economy';
import {
  SABOTAGE_CATALOG,
  TECHNICAL_FAULTS_CATALOG,
  type AirportId,
  type CameraMode,
  type ClearanceKind,
  type PlayerRole,
  type WeatherState,
} from '../game/types';

interface FlightHudProps {
  hud: HudSnapshot;
  aircraftShortName: string;
  cameraMode: CameraMode;
  weather: WeatherState;
  muted: boolean;
  remoteCount: number;
  mpStatus: 'connecting' | 'connected' | 'disconnected';
  onOpenMap: () => void;
  onToggleAtc: () => void;
  onToggleMp: () => void;
  onOpenLogbook: (tab?: 'logs' | 'leaderboard') => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onToggleGear: () => void;
  onCycleFlaps: () => void;
  onThrottleChange: (val: number) => void;
  onToggleAutopilot: () => void;
  onToggleTactics: () => void;
  onToggleTech: () => void;
  techOpen?: boolean;
  onToggleManager: () => void;
  onDeployFlares: () => void;
  onOpenAchievements?: () => void;
  onOpenFlightPlan?: () => void;
  onTriggerExtinguisher?: () => void;
  onRequestClearance: (kind: ClearanceKind) => void;
  onToggleCollisionShield: () => void;
  onClearWanted: () => void;
  onOpenDebrief: () => void;
  onRepairAllFaults?: () => void;
  onTogglePitotHeat?: () => void;
  onSelectNavAirport?: (id: AirportId | null) => void;
  missionsOpen?: boolean;
  onToggleMissions?: () => void;
  onDropWater?: () => void;
  onRefuelService?: () => void;
  money: number;
  role: PlayerRole;
  isWinner: boolean;
  touchControlsVisible: boolean;
  onToggleTouchControls: () => void;
}

const CAM_LABELS: Record<CameraMode, string> = {
  chase: 'Außen',
  cockpit: 'Cockpit',
  orbit: 'Orbit',
  tower: 'Tower',
};

export const FlightHud: React.FC<FlightHudProps> = ({
  hud,
  aircraftShortName,
  cameraMode,
  weather,
  muted,
  remoteCount,
  mpStatus,
  onOpenMap,
  onToggleAtc,
  onToggleMp,
  onOpenLogbook,
  onCycleCamera,
  onToggleMute,
  onPause,
  onToggleGear,
  onCycleFlaps,
  onThrottleChange,
  onToggleAutopilot,
  onToggleTactics,
  onToggleTech,
  techOpen = false,
  onToggleManager,
  onDeployFlares,
  onTriggerExtinguisher,
  onRequestClearance,
  onToggleCollisionShield,
  onClearWanted,
  onOpenDebrief,
  onRepairAllFaults,
  onTogglePitotHeat,
  onSelectNavAirport,
  missionsOpen = false,
  onToggleMissions,
  onDropWater,
  onRefuelService,
  money,
  role,
  isWinner,
  touchControlsVisible,
  onToggleTouchControls,
  onOpenAchievements,
  onOpenFlightPlan,
}) => {
  const isManagerOnly = role === 'manager';
  const empActive = hud.activeSabotage?.action === 'emp';
  const elecFailed = Boolean(hud.faults.electrical);
  const pitotIced = Boolean(hud.faults.pitot_icing) && !hud.pitotHeat;
  const hasFaults = hud.activeFaults.length > 0;
  const sabRemainingSec = hud.activeSabotage
    ? Math.max(0, (hud.activeSabotage.expiresAtMs - Date.now()) / 1000)
    : 0;
  // Artificial horizon offsets
  const pitchOffsetPx = Math.max(-40, Math.min(40, hud.pitchDeg * 1.5));
  const rollDeg = Math.max(-65, Math.min(65, hud.rollDeg));

  // Show ILS Localizer & Glideslope deviation guidance when airborne within 6 NM
  const showIls = !hud.onGround && hud.ils.distToThresholdNm > 0.02 && hud.ils.distToThresholdNm <= 6.0;
  const locPx = Math.max(-44, Math.min(44, -hud.ils.localizerDevDots * 22));
  const gsPx = Math.max(-34, Math.min(34, hud.ils.glideslopeDevDots * 17));
  const onSameGroundAirport = hud.onGround && (!hud.navAirportId || hud.navAirportId === hud.nearestAirport.id);
  const distLabel = onSameGroundAirport
    ? `AM BODEN · ${hud.nearestAirport.id}`
    : `RWY ${hud.ils.activeRunway} · ${Math.round(hud.ils.bearingDeg).toString().padStart(3, '0')}° · ${hud.ils.distToThresholdNm.toFixed(1)} NM`;
  const activeTowerAp = AIRPORTS[hud.navAirportId ?? hud.startAirportId] ?? AIRPORTS.LOWI;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
      }}
    >
      {/* Top perimeter row */}
      <div className="relative z-20 flex items-start justify-between gap-2">
        {/* Top-left: Flight Telemetry (Pilot/Beides) OR Airport Management Header (Verwalter) */}
        {isManagerOnly ? (
          <div
            className="flex items-center gap-3 px-3.5 py-2 rounded-md border border-amber-400/35"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.82)' }}
          >
            <div>
              <div className="text-[9px] tracking-[0.14em] text-amber-300 uppercase">
                Tower {activeTowerAp.city} ({activeTowerAp.id}) · Verwalter
              </div>
              <div className="hud-num text-sm font-bold text-white leading-tight">
                {hud.aiTraffic.length} KI · {remoteCount + 1} im Raum
              </div>
            </div>
          </div>
        ) : (
        <div
          className="flex items-center gap-3 lg:gap-4 px-3 lg:px-3.5 py-2 rounded-md border border-slate-300/20"
          style={{ backgroundColor: 'rgba(8, 15, 25, 0.78)' }}
        >
          <div>
            <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase flex items-center gap-1">
              <span>IAS</span>
              {pitotIced && <span className="text-amber-400 font-bold">EIS!</span>}
            </div>
            <div className={`hud-num text-lg lg:text-xl font-bold leading-none hud-stroke ${pitotIced ? 'text-amber-300' : 'text-white'}`}>
              {Math.round(hud.iasKt)}
              <span className="text-[10px] font-normal text-slate-400 ml-0.5">kt</span>
            </div>
          </div>
          <div className="w-px h-7 bg-slate-500/25" />
          <div>
            <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase">ALT</div>
            <div className="hud-num text-lg lg:text-xl font-bold text-white leading-none hud-stroke">
              {Math.round(hud.altitudeFt)}
              <span className="text-[10px] font-normal text-slate-400 ml-0.5">ft</span>
            </div>
          </div>
          <div className="w-px h-7 bg-slate-500/25" />
          <div>
            <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase">HDG</div>
            <div className="hud-num text-lg lg:text-xl font-bold text-amber-300 leading-none hud-stroke">
              {Math.round(hud.headingDeg).toString().padStart(3, '0')}°
            </div>
          </div>
          <div className="hidden lg:block w-px h-7 bg-slate-500/25" />
          <div className="hidden lg:block">
            <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase">VS</div>
            <div
              className={`hud-num text-sm font-semibold leading-tight ${
                hud.verticalSpeedFpm < -750 ? 'text-rose-300' : 'text-slate-100'
              }`}
            >
              {hud.verticalSpeedFpm >= 0 ? '+' : ''}
              {Math.round(hud.verticalSpeedFpm)}
              <span className="text-[10px] font-normal text-slate-400 ml-0.5">fpm</span>
            </div>
          </div>
          <div className="hidden xl:block w-px h-7 bg-slate-500/25" />
          <div className="hidden xl:block">
            <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase">AGL</div>
            <div className="hud-num text-sm font-semibold text-sky-300 leading-tight">
              {Math.round(hud.aglM)}
              <span className="text-[10px] font-normal text-slate-400 ml-0.5">m</span>
            </div>
          </div>
          <div className="hidden sm:block w-px h-7 bg-slate-500/25" />
          <div className="hidden sm:block">
            <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase">FUEL</div>
            <div
              className={`hud-num text-sm font-semibold leading-tight ${
                hud.fuelPct <= 12
                  ? 'text-rose-400 animate-pulse'
                  : hud.fuelPct <= 25
                    ? 'text-amber-300'
                    : 'text-emerald-300'
              }`}
            >
              {Math.round(hud.fuelPct)}
              <span className="text-[10px] font-normal text-slate-400 ml-0.5">%</span>
            </div>
          </div>
        </div>
        )}

        {/* Top-right: Flight Deck Actions (fits single-row cleanly at 1024px/1280px+) */}
        <div className="pointer-events-auto flex items-center gap-1 flex-wrap justify-end max-w-full">
          {!isManagerOnly && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleAutopilot();
            }}
            aria-label={hud.autopilot ? 'KI-Autopilot deaktivieren' : 'KI-Autopilot aktivieren'}
            aria-pressed={hud.autopilot}
            title="KI-Autopilot / ILS-Anflug [Z]"
            className={`flex items-center gap-1 h-9 px-2.5 rounded-md border text-xs font-semibold transition-colors whitespace-nowrap ${
              hud.autopilot
                ? 'border-amber-400 text-slate-950 bg-amber-400 hover:bg-amber-300'
                : 'border-slate-300/20 text-slate-100 hover:bg-slate-800/90'
            }`}
            style={hud.autopilot ? undefined : { backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>
              {hud.autopilot
                ? hud.autopilotMode === 'ram'
                  ? 'RAM'
                  : hud.autopilotMode.toUpperCase()
                : 'AP'}
            </span>
          </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleManager();
            }}
            aria-label="Kasse, Werbetarife und Rangliste öffnen"
            title="Kasse, Werbetarife & Rangliste"
            className={`flex items-center gap-1.5 h-9 px-2.5 rounded-md border text-xs font-semibold transition-colors whitespace-nowrap hud-num ${
              isWinner
                ? 'border-amber-400/80 text-amber-200 hover:bg-amber-950/70'
                : 'border-slate-300/20 text-emerald-200 hover:bg-slate-800/90'
            }`}
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Trophy className={`w-4 h-4 ${isWinner ? 'text-amber-300' : 'text-emerald-400'}`} />
            <span className="hidden sm:inline">{formatEuro(money)}</span>
          </button>

          {!isManagerOnly && onToggleMissions && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMissions();
            }}
            aria-label="Flugaufträge öffnen"
            aria-pressed={missionsOpen}
            title="Flugaufträge, Löschflug & Tanken"
            className={`flex items-center gap-1.5 h-9 px-2.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
              missionsOpen || hud.activeMission
                ? 'border-amber-400 text-amber-200 bg-amber-950/85'
                : 'border-slate-300/20 text-slate-100 hover:bg-slate-800/90'
            }`}
            style={missionsOpen || hud.activeMission ? undefined : { backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Briefcase className="w-4 h-4 text-amber-400" />
            <span className="hidden 2xl:inline">Aufträge</span>
          </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleTactics();
            }}
            aria-label="Taktik und Sabotage öffnen"
            title="KI, Taktik & Sabotage"
            className={`flex items-center gap-1.5 h-9 px-2.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
              hud.activeSabotage
                ? 'border-rose-400 text-rose-200 bg-rose-950/85'
                : 'border-slate-300/20 text-slate-100 hover:bg-slate-800/90'
            }`}
            style={hud.activeSabotage ? undefined : { backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Crosshair className="w-4 h-4 text-rose-400" />
            <span className="hidden 2xl:inline">Taktik</span>
          </button>

          {!isManagerOnly && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleTech();
            }}
            aria-label="Technische Steuerungen öffnen"
            aria-pressed={techOpen}
            title="Technische Steuerungen & Störungen (Trim, Störklappen, Lichter, AP)"
            className={`flex items-center gap-1.5 h-9 px-2.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
              hasFaults
                ? 'border-rose-400 text-rose-200 bg-rose-950/90'
                : techOpen
                  ? 'border-sky-400 text-sky-200 bg-sky-950/90'
                  : 'border-slate-300/20 text-slate-100 hover:bg-slate-800/90'
            }`}
            style={hasFaults || techOpen ? undefined : { backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Sliders className={`w-4 h-4 ${hasFaults ? 'text-rose-400' : 'text-sky-400'}`} />
            <span className="hidden 2xl:inline">Technik</span>
            {hasFaults && (
              <span className="hud-num text-[10px] font-bold text-rose-300">{hud.activeFaults.length}</span>
            )}
          </button>
          )}

          {!isManagerOnly && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleTouchControls();
            }}
            aria-label={touchControlsVisible ? 'Touch-Steuerung ausblenden' : 'Touch-Steuerung einblenden'}
            title="Touch-Steuerung (iPad)"
            className={`flex items-center justify-center w-9 h-9 rounded-md border text-xs font-medium transition-colors ${
              touchControlsVisible
                ? 'border-sky-400/70 text-sky-300'
                : 'border-slate-300/20 text-slate-100 hover:bg-slate-800/90'
            }`}
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Gamepad2 className="w-4 h-4" />
          </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMap();
            }}
            aria-label="Live-Karte öffnen"
            title="Live-Karte"
            className="flex items-center gap-1.5 h-9 px-2.5 rounded-md border border-slate-300/20 text-xs font-medium text-slate-100 hover:bg-slate-800/90 transition-colors whitespace-nowrap"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <MapPin className="w-4 h-4 text-sky-400" />
            <span className="hidden 2xl:inline">Karte</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleAtc();
            }}
            aria-label="Flugsicherung Funkchat öffnen"
            title="Flugsicherung"
            className="flex items-center gap-1.5 h-9 px-2.5 rounded-md border border-slate-300/20 text-xs font-medium text-slate-100 hover:bg-slate-800/90 transition-colors whitespace-nowrap"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Radio className="w-4 h-4 text-amber-400" />
            <span className="hidden 2xl:inline">Funk</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMp();
            }}
            aria-label="Multiplayer-Luftraum öffnen"
            title="Multiplayer"
            className="flex items-center gap-1.5 h-9 px-2.5 rounded-md border border-slate-300/20 text-xs font-medium text-slate-100 hover:bg-slate-800/90 transition-colors whitespace-nowrap"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Users className="w-4 h-4 text-emerald-400" />
            <span className="hud-num">
              {mpStatus === 'connected' ? remoteCount + 1 : '–'}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenLogbook('leaderboard');
            }}
            aria-label="Bestenliste (Hiscore) öffnen"
            title="Bestenliste (Hiscore)"
            className="flex items-center justify-center w-9 h-9 rounded-md border border-amber-400/35 text-amber-300 hover:bg-slate-800/90 transition-colors"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Award className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenLogbook('logs');
            }}
            aria-label="Flugbuch öffnen"
            title="Flugbuch"
            className="hidden sm:flex items-center justify-center w-9 h-9 rounded-md border border-slate-300/20 text-slate-100 hover:bg-slate-800/90 transition-colors"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <BookOpen className="w-4 h-4 text-slate-200" />
          </button>

          {onOpenAchievements && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenAchievements();
              }}
              aria-label="Piloten-Auszeichnungen öffnen"
              title="Auszeichnungen & Trophäen"
              className="flex items-center justify-center w-9 h-9 rounded-md border border-amber-400/35 text-amber-300 hover:bg-slate-800/90 transition-colors"
              style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
            >
              <Trophy className="w-4 h-4 text-amber-400" />
            </button>
          )}

          {onOpenFlightPlan && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenFlightPlan();
              }}
              aria-label="VFR-Flugplan öffnen"
              title="VFR-Flugplan & Wegpunkte"
              className="flex items-center justify-center w-9 h-9 rounded-md border border-sky-400/35 text-sky-300 hover:bg-slate-800/90 transition-colors"
              style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
            >
              <Route className="w-4 h-4 text-sky-400" />
            </button>
          )}

          {!isManagerOnly && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label={`Kamera wechseln (aktuell ${CAM_LABELS[cameraMode]})`}
            title={`Kamera: ${CAM_LABELS[cameraMode]} [C]`}
            className="flex items-center gap-1.5 h-9 px-2.5 rounded-md border border-slate-300/20 text-xs text-slate-100 hover:bg-slate-800/90 transition-colors whitespace-nowrap"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Camera className="w-4 h-4" />
            <span className="hidden 2xl:inline">{CAM_LABELS[cameraMode]}</span>
          </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Ton aktivieren' : 'Ton stummschalten'}
            title="Ton [M]"
            className="flex items-center justify-center w-9 h-9 rounded-md border border-slate-300/20 text-slate-100 hover:bg-slate-800/90 transition-colors"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            {muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause"
            title="Pause [Esc]"
            className="flex items-center justify-center w-9 h-9 rounded-md border border-slate-300/20 text-slate-100 hover:bg-slate-800/90 transition-colors"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.8)' }}
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Top-center sky band: hidden in pure Verwalter mode */}
      {!isManagerOnly && (
      <div
        className="pointer-events-none fixed left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 max-w-[95vw]"
        style={{ top: 'max(4.5rem, calc(env(safe-area-inset-top) + 3.7rem))' }}
      >
        {/* Compact Clearance, Shield & Police strip */}
        {(() => {
          const activeKind: ClearanceKind = hud.onGround ? 'takeoff' : 'landing';
          const status = hud.onGround ? hud.takeoffClearance : hud.landingClearance;
          const kindLabel = activeKind === 'takeoff' ? 'Start' : 'Landung';
          const clearanceAp = hud.onGround ? hud.nearestAirport.id : hud.ils.airportId;
          return (
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  if (status !== 'granted' && status !== 'pending') {
                    onRequestClearance(activeKind);
                  }
                }}
                disabled={status === 'granted' || status === 'pending'}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-semibold hud-num transition-colors whitespace-nowrap ${
                  status === 'granted'
                    ? 'border-emerald-400/70 bg-emerald-950/85 text-emerald-200'
                    : status === 'pending'
                      ? 'border-sky-400/70 bg-sky-950/85 text-sky-200'
                      : status === 'denied'
                        ? 'border-rose-400/80 bg-rose-950/90 text-rose-200 hover:bg-rose-900/90'
                        : 'border-amber-400/60 bg-slate-950/85 text-amber-200 hover:bg-slate-800'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {status === 'granted'
                    ? `${kindLabel} ${clearanceAp}: Freigabe OK`
                    : status === 'pending'
                      ? `${kindLabel} ${clearanceAp}: Wartet…`
                      : status === 'denied'
                        ? `${kindLabel} ${clearanceAp}: Abgelehnt`
                        : `${kindLabel} (${clearanceAp}) anfragen`}
                </span>
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleCollisionShield();
                }}
                aria-pressed={hud.collisionShield}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-semibold hud-num transition-colors whitespace-nowrap ${
                  hud.collisionShield
                    ? 'border-cyan-300 bg-cyan-950/90 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.35)]'
                    : 'border-slate-300/20 bg-slate-950/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Shield className={`w-3.5 h-3.5 ${hud.collisionShield ? 'text-cyan-300' : 'text-slate-400'}`} />
                <span>{hud.collisionShield ? 'Schutz AN' : 'Schutz AUS'}</span>
              </button>

              {(hud.wantedLevel > 0 || hud.policeUnit.mode === 'pursuit') && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-red-400/80 bg-slate-950/92 text-slate-100 text-[11px] font-semibold hud-num whitespace-nowrap shadow-lg">
                  <Siren className="w-3.5 h-3.5 text-red-400 animate-pulse" />
                  <span className="text-sky-300">
                    POLIZEI {'★'.repeat(Math.max(1, hud.wantedLevel))} · {(hud.policeUnit.distanceM / 1000).toFixed(1)} km
                  </span>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onClearWanted();
                    }}
                    className="ml-1 px-1.5 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10px] font-bold"
                  >
                    Bußgeld €1.200
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {hud.onFire && (
          <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-md border border-orange-400 bg-rose-950/95 text-orange-100 text-xs font-bold shadow-xl whitespace-nowrap hud-num animate-pulse">
            <Flame className="w-4 h-4 text-orange-400 shrink-0" />
            <span>
              BRAND! {Math.ceil(hud.fireCountdownSec)}s · NOTWASSERUNG → {hud.waterTarget.name}{' '}
              {Math.round(hud.waterTarget.bearingDeg).toString().padStart(3, '0')}° (
              {(hud.waterTarget.distanceM / 1000).toFixed(1)} km)
            </span>
            {hud.extinguisherCharges > 0 && onTriggerExtinguisher && (
              <button
                type="button"
                onClick={onTriggerExtinguisher}
                className="px-2 py-0.5 rounded bg-orange-400 hover:bg-orange-300 text-slate-950 text-[10px] font-bold"
              >
                Löscher [J] ({hud.extinguisherCharges})
              </button>
            )}
          </div>
        )}

        {hasFaults && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 rounded-md border border-rose-400/90 bg-rose-950/95 text-rose-100 text-xs font-semibold shadow-xl whitespace-nowrap hud-num">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              STÖRUNG: {hud.activeFaults.map((f) => TECHNICAL_FAULTS_CATALOG[f].shortLabel).join(' · ')}
            </span>
            {pitotIced && onTogglePitotHeat && (
              <button
                type="button"
                onClick={onTogglePitotHeat}
                className="px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10px] font-bold"
              >
                Pitot-Heizung [I]
              </button>
            )}
            {onRepairAllFaults && (
              <button
                type="button"
                disabled={!hud.onGround}
                onClick={onRepairAllFaults}
                title={
                  hud.onGround
                    ? 'Alle Störungen reparieren'
                    : 'Reparatur erst nach der Landung am Boden möglich'
                }
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                  hud.onGround
                    ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
                    : 'bg-slate-800/90 text-slate-300 border border-slate-600 cursor-not-allowed'
                }`}
              >
                <Wrench className="w-3 h-3" />
                <span>{hud.onGround ? 'Reparieren' : 'Nur am Boden'}</span>
              </button>
            )}
          </div>
        )}

        {hud.waterExtinguished && !hud.onFire && (
          <div className="flex items-center gap-1.5 px-3 py-1 rounded border border-cyan-400/75 bg-cyan-950/90 text-cyan-200 text-xs font-semibold shadow-lg whitespace-nowrap hud-num">
            <Droplets className="w-3.5 h-3.5 text-cyan-300" />
            <span>Notwasserung gelungen — Brand gelöscht!</span>
          </div>
        )}

        {hud.blockadeActive && (
          <div className="flex items-center gap-1.5 px-3 py-1 rounded border border-red-400/90 bg-red-950/90 text-red-200 text-[11px] font-bold hud-num whitespace-nowrap shadow-lg">
            <Siren className="w-3.5 h-3.5 text-red-400 animate-pulse" />
            <span>POLIZEI-SPERRE AUF PISTE AKTIV – BUßGELD ZAHLEN!</span>
          </div>
        )}

        {hud.activeMission && (
          <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 rounded border border-amber-400/75 bg-slate-950/90 text-amber-200 text-[11px] font-semibold hud-num whitespace-nowrap shadow-lg">
            <Briefcase className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              {hud.activeMission.title} · {Math.floor(hud.missionElapsedSec)}s
              {hud.activeMission.type === 'firefighting' && ` · Tank ${Math.round(hud.waterTankPct)}%`}
            </span>
            {hud.activeMission.type === 'firefighting' && hud.waterTankPct >= 20 && !hud.onGround && onDropWater && (
              <button
                type="button"
                onClick={onDropWater}
                className="px-2 py-0.5 rounded bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-[10px] font-bold"
              >
                Wasser abwerfen [O]
              </button>
            )}
          </div>
        )}

        {hud.canRefuelService && (hud.fuelPct < 90 || hasFaults) && onRefuelService && (
          <button
            type="button"
            onClick={onRefuelService}
            className="pointer-events-auto flex items-center gap-1.5 px-3 py-1 rounded border border-emerald-400/80 bg-emerald-950/90 hover:bg-emerald-900 text-emerald-200 text-[11px] font-bold hud-num whitespace-nowrap shadow"
          >
            <Fuel className="w-3.5 h-3.5 text-emerald-300" />
            <span>Tanken & Bodenwartung</span>
          </button>
        )}

        {hud.activeSabotage && (
          <div className="pointer-events-auto flex items-center gap-2.5 px-3 py-1.5 rounded-md border border-rose-400/80 bg-rose-950/92 text-rose-100 text-xs font-semibold shadow-xl whitespace-nowrap hud-num">
            <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0" />
            <span>
              {SABOTAGE_CATALOG[hud.activeSabotage.action].label} ({hud.activeSabotage.fromCallsign}) ·{' '}
              {sabRemainingSec.toFixed(1)}s
            </span>
            <button
              type="button"
              onClick={onDeployFlares}
              disabled={hud.flareCooldownSec > 0}
              className="px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10px] font-bold disabled:opacity-40"
            >
              FLARES [X]
            </button>
          </div>
        )}
        {hud.autopilot && (
          <div
            className={`px-2.5 py-0.5 rounded border text-[10px] font-semibold tracking-[0.14em] uppercase hud-num whitespace-nowrap ${
              hud.autopilotMode === 'ram'
                ? 'border-rose-400/80 text-rose-200'
                : 'border-amber-400/60 text-amber-300'
            }`}
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.82)' }}
          >
            KI-AUTOPILOT ·{' '}
            {hud.autopilotMode === 'ils'
              ? `ILS ${hud.ils.airportId} ${hud.ils.activeRunway}`
              : hud.autopilotMode === 'ram'
                ? hud.ramTarget
                  ? `KOLLIDER → ${hud.ramTarget.callsign} (${(hud.ramTarget.distanceM / 1000).toFixed(2)} km)`
                  : 'KOLLIDER'
                : hud.autopilotMode.toUpperCase()}
          </div>
        )}
        {showIls && !empActive && !elecFailed && (
          <div
            className="flex items-center gap-2 px-2.5 py-1 rounded border border-slate-300/25 whitespace-nowrap"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.76)' }}
          >
            <span className="text-[9px] tracking-widest text-slate-300 hud-num uppercase">
              PAPI {hud.ils.airportId} {hud.ils.activeRunway}
            </span>
            <div className="flex items-center gap-1">
              {hud.ils.papi.map((p, idx) => (
                <span
                  key={idx}
                  className={`w-2.5 h-2.5 rounded-full border border-black/40 ${
                    p === 'white' ? 'bg-slate-50 shadow-[0_0_5px_#f8fafc]' : 'bg-red-500 shadow-[0_0_5px_#ef4444]'
                  }`}
                />
              ))}
            </div>
            <span className="text-[9px] hud-num text-sky-300">
              {hud.ils.glideslopeDeg.toFixed(1)}°
            </span>
          </div>
        )}
        {hud.stallWarning && (
          <div className="px-3 py-1 rounded bg-red-600/92 text-white text-xs font-bold tracking-wider hud-num shadow-lg whitespace-nowrap">
            STRÖMUNGSABRISS · NASE SENKEN
          </div>
        )}
        {hud.landedSafely && hud.landingReport && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenDebrief();
            }}
            className="pointer-events-auto flex items-center gap-2 px-3.5 py-1.5 rounded-md border border-emerald-400/60 text-xs font-semibold text-emerald-200 hover:bg-emerald-950/90 transition-colors shadow-lg whitespace-nowrap"
            style={{ backgroundColor: 'rgba(6, 28, 22, 0.88)' }}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>
              Landung: {hud.landingReport.gradeLabel} ({hud.landingReport.vsFpm} fpm) · Bericht öffnen
            </span>
          </button>
        )}
      </div>
      )}

      {/* Cockpit Glare-Shield & PFD Bracket Framing when in Cockpit camera */}
      {!isManagerOnly && cameraMode === 'cockpit' && (
        <>
          <div
            className="pointer-events-none fixed inset-x-0 bottom-0 h-28 z-0 border-t border-slate-600/40"
            style={{
              background:
                'linear-gradient(to top, rgba(6, 11, 20, 0.92) 0%, rgba(12, 20, 34, 0.62) 65%, rgba(12, 20, 34, 0) 100%)',
            }}
          />
          <div className="pointer-events-none fixed left-1/2 top-[39%] -translate-x-1/2 -translate-y-1/2 z-0 flex items-center justify-between w-[320px] sm:w-[370px] px-2">
            <div className="px-2 py-1 rounded border border-emerald-400/45 bg-slate-950/75 text-emerald-300 hud-num text-xs font-bold">
              {Math.round(hud.iasKt)} kt
            </div>
            <div className="px-2 py-1 rounded border border-emerald-400/45 bg-slate-950/75 text-sky-300 hud-num text-xs font-bold">
              {Math.round(hud.altitudeFt)} ft
            </div>
          </div>
        </>
      )}

      {/* Attitude Horizon & ILS Localizer/Glideslope Reticle framed on the horizon line above aircraft */}
      {!isManagerOnly && cameraMode !== 'tower' && (
      <div
        className={`fixed left-1/2 top-[39%] -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center ${
          empActive || elecFailed ? 'opacity-20' : ''
        }`}
      >
        <svg width="200" height="122" viewBox="0 0 200 122" className="opacity-80">
          {/* Pitch & Roll Horizon Bar */}
          <g transform={`translate(100, 56) rotate(${-rollDeg}) translate(0, ${pitchOffsetPx})`}>
            <line x1="-58" y1="0" x2="-18" y2="0" stroke="#e2e8f0" strokeWidth="1.5" />
            <line x1="18" y1="0" x2="58" y2="0" stroke="#e2e8f0" strokeWidth="1.5" />
            <line x1="-22" y1="-15" x2="22" y2="-15" stroke="#cbd5e1" strokeWidth="1" strokeDasharray="3 4" />
            <line x1="-22" y1="15" x2="22" y2="15" stroke="#cbd5e1" strokeWidth="1" strokeDasharray="3 4" />
          </g>

          {/* ILS Localizer horizontal scale (bottom) */}
          {showIls && (
            <g>
              <line x1="56" y1="106" x2="144" y2="106" stroke="rgba(226,232,240,0.4)" strokeWidth="1" />
              {[-44, -22, 0, 22, 44].map((dx) => (
                <circle
                  key={`loc-${dx}`}
                  cx={100 + dx}
                  cy="106"
                  r={dx === 0 ? 1.8 : 1.3}
                  fill={dx === 0 ? '#f59e0b' : 'rgba(226,232,240,0.65)'}
                />
              ))}
              {/* Localizer deviation diamond */}
              <polygon
                points={`${100 + locPx},100 ${105 + locPx},106 ${100 + locPx},112 ${95 + locPx},106`}
                fill="#38bdf8"
                stroke="#0c4a6e"
                strokeWidth="0.9"
              />

              {/* ILS Glideslope vertical scale (right) */}
              <line x1="174" y1="22" x2="174" y2="90" stroke="rgba(226,232,240,0.4)" strokeWidth="1" />
              {[-34, -17, 0, 17, 34].map((dy) => (
                <circle
                  key={`gs-${dy}`}
                  cx="174"
                  cy={56 + dy}
                  r={dy === 0 ? 1.8 : 1.3}
                  fill={dy === 0 ? '#f59e0b' : 'rgba(226,232,240,0.65)'}
                />
              ))}
              {/* Glideslope deviation diamond */}
              <polygon
                points={`174,${51 + gsPx} 180,${56 + gsPx} 174,${61 + gsPx} 168,${56 + gsPx}`}
                fill="#38bdf8"
                stroke="#0c4a6e"
                strokeWidth="0.9"
              />
            </g>
          )}

          {/* Fixed aircraft boresight reticle */}
          <circle cx="100" cy="56" r="2.2" fill="#f59e0b" />
          <path d="M76 56 H91 L94 59 M124 56 H109 L106 59" stroke="#f59e0b" strokeWidth="1.9" fill="none" />
        </svg>
      </div>
      )}

      {/* Bottom perimeter row (airport status only in Verwalter mode, no flight controls) */}
      {isManagerOnly ? (
        <div className="flex items-end justify-end">
          <div
            className="flex items-center gap-3.5 px-3.5 py-2 rounded-md border border-slate-300/20 text-right"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.78)' }}
          >
            <div>
              <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase">
                {activeTowerAp.city} {activeTowerAp.id}
              </div>
              <div className="hud-num text-xs font-semibold text-amber-300 whitespace-nowrap">
                Verwaltung · Piste {activeTowerAp.runwayLabel}
              </div>
            </div>
            <div className="w-px h-7 bg-slate-500/25" />
            <div>
              <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase">Wind</div>
              <div className="hud-num text-xs font-semibold text-slate-200 whitespace-nowrap">
                {Math.round(weather.windSpeedMs * 1.94384)} kt
              </div>
            </div>
          </div>
        </div>
      ) : (
      <div
        className={`relative z-20 flex items-end gap-3 ${
          touchControlsVisible ? 'justify-center px-36 sm:px-52 lg:px-56' : 'justify-between'
        }`}
      >
        {/* Bottom-left (or centered on iPad): Systems, Throttle & Aero Telemetry */}
        <div
          className="pointer-events-auto flex flex-wrap items-center justify-center gap-2.5 lg:gap-3 px-3 py-2 rounded-md border border-slate-300/20"
          style={{ backgroundColor: 'rgba(8, 15, 25, 0.78)' }}
        >
          {!touchControlsVisible && (
            <>
              <div className="flex items-center gap-2">
                <label htmlFor="hud-throttle" className="text-[10px] text-slate-400 uppercase tracking-wider">
                  Schub
                </label>
                <input
                  id="hud-throttle"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(hud.throttle * 100)}
                  onChange={(e) => onThrottleChange(Number(e.target.value) / 100)}
                  className="w-20 accent-amber-400 cursor-pointer"
                />
                <span className="hud-num text-xs font-bold text-white w-9 text-right">
                  {Math.round(hud.throttle * 100)}%
                </span>
              </div>
              <div className="w-px h-5 bg-slate-500/25" />
            </>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleFlaps();
            }}
            className="text-xs hud-num text-slate-200 hover:text-amber-300 transition-colors whitespace-nowrap min-h-[30px] px-1"
          >
            KLAPPEN <span className="font-bold text-white">{Math.round(hud.flaps * 100)}%</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleGear();
            }}
            className="text-xs hud-num text-slate-200 hover:text-amber-300 transition-colors whitespace-nowrap min-h-[30px] px-1"
          >
            FAHRW{' '}
            <span className={`font-bold ${hud.gearDown ? 'text-emerald-300' : 'text-slate-400'}`}>
              {hud.gearDown ? 'AUS' : 'EIN'}
            </span>
          </button>

          <div
            className={`items-center gap-2.5 text-[11px] hud-num text-slate-300 border-l border-slate-500/25 pl-3 ${
              touchControlsVisible ? 'hidden lg:flex' : 'hidden md:flex'
            }`}
          >
            <span>{aircraftShortName}</span>
            <span aria-hidden="true">·</span>
            <span>AoA {hud.aoaDeg.toFixed(1)}°</span>
            <span aria-hidden="true">·</span>
            <span>{hud.gForce.toFixed(1)} G</span>
            <span aria-hidden="true">·</span>
            <span>Wind {Math.round(weather.windSpeedMs * 1.94384)} kt</span>
            {!hud.engineMaster && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-400 font-semibold">MOT AUS</span>
              </>
            )}
            {hud.spoilers && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sky-300 font-semibold">SPL</span>
              </>
            )}
            {hud.reverseThrust && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300 font-semibold">REV</span>
              </>
            )}
            {hud.parkingBrake && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-300 font-semibold">PRK</span>
              </>
            )}
            {Math.abs(hud.trimPitch) >= 0.05 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-200">
                  TRM {hud.trimPitch > 0 ? '+' : ''}
                  {Math.round(hud.trimPitch * 100)}%
                </span>
              </>
            )}
            {hud.controlProfile.mouseYoke && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sky-300 font-semibold">MAUS [Y]</span>
              </>
            )}
            {hasFaults && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-400 font-semibold">STÖR {hud.activeFaults.length}</span>
              </>
            )}
          </div>

          {touchControlsVisible && (
            <div className="flex items-center gap-2 text-xs hud-num border-l border-slate-500/25 pl-2.5 whitespace-nowrap">
              <span className="text-sky-300">{hud.ils.airportId} · {distLabel}</span>
            </div>
          )}
        </div>

        {/* Bottom-right: Multi-Airport ILS Destination Selector & AI Traffic */}
        {!touchControlsVisible && (
          <div
            className="pointer-events-auto flex items-center gap-3 px-3 py-2 rounded-md border border-slate-300/20 text-right"
            style={{ backgroundColor: 'rgba(8, 15, 25, 0.82)' }}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-end gap-1.5">
                <span className="text-[9px] tracking-[0.12em] text-slate-400 uppercase">
                  {hud.ils.airportName} ({hud.ils.airportId})
                </span>
                {onSelectNavAirport && (
                  <div className="flex items-center gap-0.5 ml-1">
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectNavAirport(null);
                      }}
                      title="Nächstgelegenen Flughafen automatisch ansteuern"
                      className={`px-1.5 py-0.5 rounded text-[9px] hud-num font-semibold transition-colors ${
                        hud.navAirportId === null
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      AUTO
                    </button>
                    {AIRPORT_LIST.map((ap) => (
                      <button
                        key={ap.id}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onSelectNavAirport(ap.id);
                        }}
                        title={`${ap.name} (Piste ${ap.runwayLabel}) als Nav/ILS-Ziel wählen`}
                        className={`px-1.5 py-0.5 rounded text-[9px] hud-num font-semibold transition-colors ${
                          hud.navAirportId === ap.id
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {ap.id}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="hud-num text-xs font-semibold text-sky-300 whitespace-nowrap">
                {distLabel}
              </div>
            </div>
            <div className="hidden sm:block w-px h-7 bg-slate-500/25" />
            <div className="hidden sm:block">
              <div className="text-[9px] tracking-[0.14em] text-slate-400 uppercase">KI-Verkehr</div>
              <div className="hud-num text-xs font-semibold text-slate-200 leading-tight whitespace-nowrap">
                {hud.aiTraffic.length} aktiv
              </div>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
};
