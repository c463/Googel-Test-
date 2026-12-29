import React from 'react';
import {
  X,
  Sliders,
  Navigation,
  Power,
  Flame,
  Lightbulb,
  MousePointer2,
  Gamepad2,
  Minus,
  Plus,
  RotateCcw,
  AlertTriangle,
  Wrench,
  Thermometer,
} from 'lucide-react';
import type { HudSnapshot } from '../game/scene3d';
import {
  TECHNICAL_FAULTS_CATALOG,
  TECHNICAL_FAULTS_LIST,
  type AutopilotMode,
  type AutopilotTargets,
  type ControlProfile,
  type ExteriorLightsState,
  type TechnicalFaultId,
} from '../game/types';

interface TechnicalControlsDrawerProps {
  open: boolean;
  onClose: () => void;
  hud: HudSnapshot;
  onSetAutopilotMode: (mode: AutopilotMode) => void;
  onSetAutopilotTargets: (partial: Partial<AutopilotTargets>) => void;
  onSetTrimPitch: (val: number) => void;
  onToggleSpoilers: () => void;
  onToggleReverseThrust: () => void;
  onToggleParkingBrake: () => void;
  onToggleGear: () => void;
  onCycleFlaps: () => void;
  onToggleEngineMaster: () => void;
  onTriggerExtinguisher: () => void;
  onSetLight: (key: keyof ExteriorLightsState, enabled: boolean) => void;
  onSetControlProfile: (partial: Partial<ControlProfile>) => void;
  onToggleFault: (id: TechnicalFaultId) => void;
  onRepairAllFaults: () => void;
  onSetRandomFailures: (enabled: boolean) => void;
  onTogglePitotHeat: () => void;
  onRefuelService?: () => void;
}

export const TechnicalControlsDrawer: React.FC<TechnicalControlsDrawerProps> = ({
  open,
  onClose,
  hud,
  onSetAutopilotMode,
  onSetAutopilotTargets,
  onSetTrimPitch,
  onToggleSpoilers,
  onToggleReverseThrust,
  onToggleParkingBrake,
  onToggleGear,
  onCycleFlaps,
  onToggleEngineMaster,
  onTriggerExtinguisher,
  onSetLight,
  onSetControlProfile,
  onToggleFault,
  onRepairAllFaults,
  onSetRandomFailures,
  onTogglePitotHeat,
  onRefuelService,
}) => {
  if (!open) return null;

  const trimPct = Math.round(hud.trimPitch * 100);
  const rpmPct = Math.round(hud.engineRpm * 100);

  return (
    <aside
      aria-label="Technische Steuerungen"
      className="pointer-events-auto fixed right-4 top-16 bottom-20 w-[360px] max-w-[calc(100vw-2rem)] z-40 flex flex-col rounded-lg border border-slate-700/90 bg-slate-950/95 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900">
        <div className="flex items-center gap-2 min-w-0">
          <Sliders className="w-4 h-4 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">Technische Steuerungen</h2>
            <p className="text-[11px] text-slate-400 hud-num">
              RPM {rpmPct}% · Fuel {Math.round(hud.fuelPct)}% · Trim {trimPct > 0 ? `+${trimPct}` : trimPct}%
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Technische Steuerungen schließen"
          className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flight-scroll flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {/* 1. Autopilot-Vorgaben (FCU / MCP) */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5 text-amber-400" />
              <span>Autopilot-Vorgaben</span>
            </span>
            <button
              type="button"
              onClick={() =>
                onSetAutopilotTargets({
                  headingDeg: Math.round(hud.headingDeg),
                  altitudeM: Math.max(60, Math.round(hud.altitudeM)),
                  speedKt: Math.max(60, Math.round(hud.iasKt)),
                })
              }
              className="text-[11px] text-sky-300 hover:text-sky-200 underline underline-offset-2"
            >
              Istwerte übernehmen
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {([
              ['off', 'Manuell'],
              ['hold', 'HOLD'],
              ['ils', 'ILS 08'],
              ['ram', 'Kollider'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSetAutopilotMode(id)}
                className={`py-2 px-1.5 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  hud.autopilotMode === id
                    ? id === 'ram'
                      ? 'bg-rose-500 border-rose-300 text-white'
                      : 'bg-amber-400 border-amber-300 text-slate-950'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-0.5">
            <div>
              <label htmlFor="ap-hdg" className="block text-[10px] text-slate-400 mb-1">
                Kurs (HDG)
              </label>
              <div className="flex items-center rounded border border-slate-700 bg-slate-900">
                <button
                  type="button"
                  aria-label="Kurs verringern"
                  onClick={() => onSetAutopilotTargets({ headingDeg: hud.apTargets.headingDeg - 10 })}
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  id="ap-hdg"
                  type="number"
                  min={0}
                  max={359}
                  value={hud.apTargets.headingDeg}
                  onChange={(e) => onSetAutopilotTargets({ headingDeg: Number(e.target.value) || 0 })}
                  className="w-full bg-transparent text-center hud-num text-xs font-bold text-amber-300 py-1 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="Kurs erhöhen"
                  onClick={() => onSetAutopilotTargets({ headingDeg: hud.apTargets.headingDeg + 10 })}
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="ap-alt" className="block text-[10px] text-slate-400 mb-1">
                Höhe (m)
              </label>
              <div className="flex items-center rounded border border-slate-700 bg-slate-900">
                <button
                  type="button"
                  aria-label="Sollhöhe verringern"
                  onClick={() => onSetAutopilotTargets({ altitudeM: hud.apTargets.altitudeM - 50 })}
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  id="ap-alt"
                  type="number"
                  min={60}
                  max={2500}
                  step={25}
                  value={hud.apTargets.altitudeM}
                  onChange={(e) => onSetAutopilotTargets({ altitudeM: Number(e.target.value) || 120 })}
                  className="w-full bg-transparent text-center hud-num text-xs font-bold text-white py-1 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="Sollhöhe erhöhen"
                  onClick={() => onSetAutopilotTargets({ altitudeM: hud.apTargets.altitudeM + 50 })}
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="ap-spd" className="block text-[10px] text-slate-400 mb-1">
                Fahrt (kt)
              </label>
              <div className="flex items-center rounded border border-slate-700 bg-slate-900">
                <button
                  type="button"
                  aria-label="Sollgeschwindigkeit verringern"
                  onClick={() => onSetAutopilotTargets({ speedKt: hud.apTargets.speedKt - 10 })}
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  id="ap-spd"
                  type="number"
                  min={55}
                  max={320}
                  step={5}
                  value={hud.apTargets.speedKt}
                  onChange={(e) => onSetAutopilotTargets({ speedKt: Number(e.target.value) || 85 })}
                  className="w-full bg-transparent text-center hud-num text-xs font-bold text-sky-300 py-1 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="Sollgeschwindigkeit erhöhen"
                  onClick={() => onSetAutopilotTargets({ speedKt: hud.apTargets.speedKt + 10 })}
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Flugflächen, Trimmung & Bremsen */}
        <section className="space-y-2.5 pt-3 border-t border-slate-800">
          <div className="flex items-center justify-between">
            <label htmlFor="trim-pitch-slider" className="text-[11px] font-semibold text-slate-300">
              Höhenruder-Trimmung [V / T]
            </label>
            <div className="flex items-center gap-1.5">
              <span className="hud-num text-[11px] font-bold text-amber-300">
                {trimPct > 0 ? `+${trimPct}` : trimPct}%
              </span>
              <button
                type="button"
                onClick={() => onSetTrimPitch(0)}
                aria-label="Trimmung zurücksetzen"
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSetTrimPitch(hud.trimPitch - 0.1)}
              className="px-2.5 py-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 hud-num text-[11px]"
            >
              Nase −
            </button>
            <input
              id="trim-pitch-slider"
              type="range"
              min={-100}
              max={100}
              step={5}
              value={trimPct}
              onChange={(e) => onSetTrimPitch(Number(e.target.value) / 100)}
              className="flex-1 accent-amber-400 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => onSetTrimPitch(hud.trimPitch + 0.1)}
              className="px-2.5 py-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 hud-num text-[11px]"
            >
              Nase +
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-pressed={hud.spoilers}
              onClick={onToggleSpoilers}
              className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                hud.spoilers
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span>Störklappen [K]</span>
              <span className="hud-num">{hud.spoilers ? 'AKTIV' : 'AUS'}</span>
            </button>

            <button
              type="button"
              aria-pressed={hud.reverseThrust}
              onClick={onToggleReverseThrust}
              className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                hud.reverseThrust
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span>Umkehrschub [U]</span>
              <span className="hud-num">{hud.reverseThrust ? 'AN' : 'AUS'}</span>
            </button>

            <button
              type="button"
              aria-pressed={hud.parkingBrake}
              onClick={onToggleParkingBrake}
              className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                hud.parkingBrake
                  ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span>Parkbremse [H]</span>
              <span className="hud-num">{hud.parkingBrake ? 'FEST' : 'FREI'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleGear}
              className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                hud.gearDown
                  ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span>Fahrwerk [G]</span>
              <span className="hud-num">{hud.gearDown ? 'AUS' : 'EIN'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onCycleFlaps}
            className="w-full flex items-center justify-between px-3 py-2 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[11px] font-semibold text-slate-200 transition-colors"
          >
            <span>Landeklappen schalten [F]</span>
            <span className="hud-num text-amber-300">{Math.round(hud.flaps * 100)}%</span>
          </button>
        </section>

        {/* 3. Triebwerk, Feuerlöscher & Außenbeleuchtung */}
        <section className="space-y-2.5 pt-3 border-t border-slate-800">
          <div className="text-[11px] font-semibold text-slate-300">
            Triebwerk, Notfall & Außenlicht
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-pressed={hud.engineMaster}
              onClick={onToggleEngineMaster}
              className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                hud.engineMaster
                  ? 'border-emerald-500/70 bg-emerald-950/50 text-emerald-200'
                  : 'border-rose-500 bg-rose-950/80 text-rose-200'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Power className="w-3.5 h-3.5" />
                <span>Triebwerk [N]</span>
              </span>
              <span className="hud-num">{hud.engineMaster ? 'AN' : 'AUS'}</span>
            </button>

            <button
              type="button"
              disabled={!hud.onFire || hud.extinguisherCharges <= 0}
              onClick={onTriggerExtinguisher}
              className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                hud.onFire && hud.extinguisherCharges > 0
                  ? 'border-orange-400 bg-orange-500 text-slate-950 hover:bg-orange-400'
                  : 'border-slate-700 bg-slate-900 text-slate-300 disabled:opacity-45'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5" />
                <span>Löscher [J]</span>
              </span>
              <span className="hud-num">{hud.extinguisherCharges}/2</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {([
              ['nav', 'Nav'],
              ['strobe', 'Strobe'],
              ['landing', 'Lande [L]'],
            ] as const).map(([key, label]) => {
              const active = hud.lights[key];
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSetLight(key, !active)}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'border-amber-400/80 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Eingabegeräte (Maus-Yoke, Gamepad, Empfindlichkeit) */}
        <section className="space-y-2.5 pt-3 border-t border-slate-800">
          <div className="text-[11px] font-semibold text-slate-300">
            Eingabegeräte & Empfindlichkeit
          </div>

          <button
            type="button"
            aria-pressed={hud.controlProfile.mouseYoke}
            onClick={() => onSetControlProfile({ mouseYoke: !hud.controlProfile.mouseYoke })}
            className={`w-full flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
              hud.controlProfile.mouseYoke
                ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <span className="flex items-center gap-2">
              <MousePointer2 className="w-3.5 h-3.5" />
              <span>Maus-Steuerknüppel [Y]</span>
            </span>
            <span className="hud-num">{hud.controlProfile.mouseYoke ? 'AKTIV' : 'AUS'}</span>
          </button>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="ctrl-sens" className="text-[11px] text-slate-400">
                Steuer-Empfindlichkeit
              </label>
              <span className="hud-num text-[11px] font-semibold text-slate-200">
                {Math.round(hud.controlProfile.sensitivity * 100)}%
              </span>
            </div>
            <input
              id="ctrl-sens"
              type="range"
              min={40}
              max={160}
              step={10}
              value={Math.round(hud.controlProfile.sensitivity * 100)}
              onChange={(e) => onSetControlProfile({ sensitivity: Number(e.target.value) / 100 })}
              className="w-full accent-sky-400 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between px-3 py-2 rounded border border-slate-800 bg-slate-900/70 text-[11px]">
            <span className="flex items-center gap-2 text-slate-300">
              <Gamepad2 className="w-3.5 h-3.5 text-slate-400" />
              <span>Joystick / Gamepad</span>
            </span>
            <span className={`hud-num truncate max-w-[140px] ${hud.gamepadConnected ? 'text-emerald-300' : 'text-slate-500'}`}>
              {hud.gamepadConnected ? hud.gamepadName || 'Verbunden' : 'Nicht verbunden'}
            </span>
          </div>
        </section>

        {/* 5. Technische Störungen & Pitot-Heizung */}
        <section className="space-y-2.5 pt-3 border-t border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
              <AlertTriangle className={`w-3.5 h-3.5 ${hud.activeFaults.length > 0 ? 'text-rose-400' : 'text-amber-400'}`} />
              <span>Technische Störungen</span>
            </span>
            {hud.activeFaults.length > 0 && (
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
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                }`}
              >
                <Wrench className="w-3 h-3" />
                <span>{hud.onGround ? 'Alle reparieren' : 'Reparatur am Boden'}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-pressed={hud.pitotHeat}
              onClick={onTogglePitotHeat}
              className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                hud.pitotHeat
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Thermometer className="w-3.5 h-3.5" />
                <span>Pitot-Heizung [I]</span>
              </span>
              <span className="hud-num">{hud.pitotHeat ? 'AN' : 'AUS'}</span>
            </button>

            <button
              type="button"
              aria-pressed={hud.randomFailures}
              onClick={() => onSetRandomFailures(!hud.randomFailures)}
              className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                hud.randomFailures
                  ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span>Zufallsstörungen</span>
              <span className="hud-num">{hud.randomFailures ? 'AN' : 'AUS'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {TECHNICAL_FAULTS_LIST.map((fault) => {
              const active = Boolean(hud.faults[fault.id]);
              return (
                <button
                  key={fault.id}
                  type="button"
                  aria-pressed={active}
                  title={fault.description}
                  onClick={() => onToggleFault(fault.id)}
                  className={`flex items-center justify-between px-3 py-2 rounded border text-[11px] font-semibold transition-colors ${
                    active
                      ? 'border-rose-400 bg-rose-950/85 text-rose-200'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span>{fault.shortLabel}</span>
                  <span className={`hud-num ${active ? 'text-rose-300' : 'text-emerald-400/80'}`}>
                    {active ? 'AKTIV' : 'OK'}
                  </span>
                </button>
              );
            })}
          </div>

          {hud.activeFaults.length > 0 && (
            <div className="rounded border border-rose-500/40 bg-rose-950/40 px-2.5 py-2 space-y-1 text-[11px] text-rose-100">
              {hud.activeFaults.map((fid) => (
                <div key={fid}>
                  <span className="font-semibold text-rose-300">{TECHNICAL_FAULTS_CATALOG[fid].label}:</span>{' '}
                  <span className="text-slate-200">{TECHNICAL_FAULTS_CATALOG[fid].description}</span>
                </div>
              ))}
              {!hud.onGround && (
                <div className="pt-1 border-t border-rose-500/30 text-[10px] text-amber-300 font-semibold">
                  Reparatur nur am Boden möglich – im Flug nicht reparierbar.
                </div>
              )}
            </div>
          )}
          {onRefuelService && (
            <button
              type="button"
              disabled={!hud.canRefuelService}
              onClick={onRefuelService}
              className="w-full py-2 rounded border border-emerald-500/50 bg-emerald-950/50 hover:bg-emerald-900/60 disabled:opacity-45 text-emerald-200 text-[11px] font-semibold transition-colors"
            >
              {hud.canRefuelService
                ? 'Volltanken (100%) & Boden-Wartung'
                : 'Tanken & Wartung nur im Stand am Boden'}
            </button>
          )}
        </section>
      </div>
    </aside>
  );
};
