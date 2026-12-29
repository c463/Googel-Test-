import React from 'react';
import {
  X,
  Crosshair,
  Zap,
  Wind,
  AlertOctagon,
  Flame,
  ShieldAlert,
  Sun,
  Sunset,
  Moon,
  Navigation,
  Shield,
  Siren,
  Wrench,
  Thermometer,
  Compass,
  PlaneLanding,
} from 'lucide-react';
import {
  SABOTAGE_LIST,
  type AiTrafficAircraft,
  type AutopilotMode,
  type PoliceUnitState,
  type RemotePlayer,
  type SabotageAction,
  type SabotageEvent,
  type TimeOfDay,
} from '../game/types';

interface TacticsDrawerProps {
  open: boolean;
  onClose: () => void;
  playerX: number;
  playerZ: number;
  remotePlayers: RemotePlayer[];
  aiTraffic: AiTrafficAircraft[];
  policeUnit: PoliceUnitState;
  selectedTargetId: string;
  onSelectTarget: (id: string) => void;
  onSabotage: (action: SabotageAction, targetId: string, targetCallsign: string, isAi: boolean) => void;
  sabotageCooldownSec: number;
  flareCooldownSec: number;
  onDeployFlares: () => void;
  autopilotMode: AutopilotMode;
  onSetAutopilotMode: (mode: AutopilotMode) => void;
  collisionShield: boolean;
  onToggleCollisionShield: () => void;
  wantedLevel: number;
  onClearWanted: () => void;
  onFire: boolean;
  onIgniteTestFire: () => void;
  timeOfDay: TimeOfDay;
  onSetTimeOfDay: (tod: TimeOfDay) => void;
  events: SabotageEvent[];
  isManagerOnly?: boolean;
}

const ACTION_ICON: Record<SabotageAction, React.ReactNode> = {
  emp: <Zap className="w-3.5 h-3.5" />,
  crosswind: <Wind className="w-3.5 h-3.5" />,
  engine_cut: <AlertOctagon className="w-3.5 h-3.5" />,
  chaff_smoke: <Flame className="w-3.5 h-3.5" />,
  fire: <Flame className="w-3.5 h-3.5" />,
  hydraulics: <Wrench className="w-3.5 h-3.5" />,
  pitot_icing: <Thermometer className="w-3.5 h-3.5" />,
  electrical: <Zap className="w-3.5 h-3.5" />,
  rudder_jam: <Compass className="w-3.5 h-3.5" />,
  gear_jam: <PlaneLanding className="w-3.5 h-3.5" />,
};

export const TacticsDrawer: React.FC<TacticsDrawerProps> = ({
  open,
  onClose,
  playerX,
  playerZ,
  remotePlayers,
  aiTraffic,
  policeUnit,
  selectedTargetId,
  onSelectTarget,
  onSabotage,
  sabotageCooldownSec,
  flareCooldownSec,
  onDeployFlares,
  autopilotMode,
  onSetAutopilotMode,
  collisionShield,
  onToggleCollisionShield,
  wantedLevel,
  onClearWanted,
  onFire,
  onIgniteTestFire,
  timeOfDay,
  onSetTimeOfDay,
  events,
  isManagerOnly = false,
}) => {
  if (!open) return null;

  const targets: Array<{
    id: string;
    callsign: string;
    meta: string;
    distKm: number;
    color: string;
    isAi: boolean;
  }> = [
    ...remotePlayers
      .filter((rp) => rp.role !== 'manager')
      .map((rp) => ({
        id: rp.id,
        callsign: rp.callsign,
        meta: `LIVE · ${Math.round(rp.iasKt)} kt`,
        distKm: Math.hypot(rp.x - playerX, rp.z - playerZ) / 1000,
        color: rp.color,
        isAi: false,
      })),
    {
      id: policeUnit.id,
      callsign: policeUnit.callsign,
      meta:
        policeUnit.mode === 'pursuit'
          ? 'POLIZEI · JAGD!'
          : policeUnit.mode === 'stunned'
            ? 'POLIZEI · ABGEDRÄNGT'
            : 'POLIZEI · STREIFE',
      distKm: Math.hypot(policeUnit.x - playerX, policeUnit.z - playerZ) / 1000,
      color: '#38bdf8',
      isAi: true,
    },
    ...aiTraffic.map((ai) => ({
      id: ai.id,
      callsign: ai.callsign,
      meta: `KI · ${ai.phase}`,
      distKm: Math.hypot(ai.x - playerX, ai.z - playerZ) / 1000,
      color: ai.color,
      isAi: true,
    })),
  ];

  const activeTarget = targets.find((t) => t.id === selectedTargetId) ?? targets[0] ?? null;

  return (
    <aside
      aria-label="KI, Taktik und Sabotage"
      className="pointer-events-auto fixed left-4 top-16 bottom-20 w-[340px] max-w-[calc(100vw-2rem)] z-40 flex flex-col rounded-lg border border-slate-700/90 bg-slate-950/95 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900">
        <div className="flex items-center gap-2 min-w-0">
          <Crosshair className="w-4 h-4 text-rose-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">Taktik, KI & Sabotage</h2>
            <p className="text-[11px] text-slate-400 hud-num">
              {remotePlayers.length} Live · {aiTraffic.length} KI · Polizei
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Taktik schließen"
          className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flight-scroll flex-1 overflow-y-auto p-3 space-y-3.5 text-xs">
        {/* Time of Day */}
        <div className="space-y-1.5">
          <div className="text-[10px] tracking-[0.14em] text-slate-400 uppercase">Tageszeit & Licht</div>
          <div className="grid grid-cols-3 gap-1">
            {([
              ['day', 'Tag', <Sun key="d" className="w-3.5 h-3.5" />],
              ['dusk', 'Abend', <Sunset key="u" className="w-3.5 h-3.5" />],
              ['night', 'Nacht', <Moon key="n" className="w-3.5 h-3.5" />],
            ] as const).map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSetTimeOfDay(id)}
                className={`flex items-center justify-center gap-1.5 py-2 rounded border text-[11px] font-medium transition-colors ${
                  timeOfDay === id
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* AI Autopilot Modes (hidden in pure Verwalter mode) */}
        {!isManagerOnly && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] tracking-[0.14em] text-slate-400 uppercase">
              KI-Flugführung [Z]
            </span>
            <Navigation className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="grid grid-cols-5 gap-1">
            {([
              ['off', 'Aus'],
              ['ils', 'ILS 08'],
              ['hold', 'Hold'],
              ['follow', 'Folgen'],
              ['ram', 'Kollider'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSetAutopilotMode(id)}
                className={`py-2 px-1 rounded border text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  autopilotMode === id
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
          <p className="text-[10px] text-slate-400 leading-snug">
            „Kollider“ berechnet 3D-Vorhaltewinkel, Kurvengeschwindigkeit & Seitenruder auf{' '}
            <span className="text-rose-300 font-semibold hud-num">
              {activeTarget ? `${activeTarget.callsign} (${activeTarget.distKm.toFixed(1)} km)` : 'Ziel'}
            </span>
            .
          </p>
        </div>
        )}

        {/* Kollisions-Schutz & Notfall-Aktionen */}
        {!isManagerOnly && (
          <div className="space-y-1.5 pt-1 border-t border-slate-800">
            <div className="text-[10px] tracking-[0.14em] text-slate-400 uppercase">
              Schutzschild, Polizei & Notfall
            </div>
            <button
              type="button"
              onClick={onToggleCollisionShield}
              aria-pressed={collisionShield}
              className={`w-full flex items-center justify-between px-3 py-2 rounded border text-xs font-semibold transition-colors ${
                collisionShield
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Shield className={`w-4 h-4 ${collisionShield ? 'text-cyan-300' : 'text-slate-400'}`} />
                <span>Kollisions-Schutz</span>
              </span>
              <span className="text-[10px] hud-num uppercase px-1.5 py-0.5 rounded bg-slate-950/70">
                {collisionShield ? 'AKTIV' : 'AUS'}
              </span>
            </button>
            <p className="text-[10px] text-slate-400 leading-snug">
              Aktiv: Bei Kollision nimmt nur der Gegner Schaden — kein Brand und keine Strafe für dich.
            </p>
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={onFire}
                onClick={onIgniteTestFire}
                className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border border-rose-500/50 bg-rose-950/50 hover:bg-rose-900/60 disabled:opacity-45 text-rose-200 text-[11px] font-semibold transition-colors"
              >
                <Flame className="w-3.5 h-3.5 text-orange-400" />
                <span>{onFire ? 'Brennt!' : 'Brand testen'}</span>
              </button>
              <button
                type="button"
                disabled={wantedLevel === 0}
                onClick={onClearWanted}
                className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border border-sky-500/50 bg-sky-950/50 hover:bg-sky-900/60 disabled:opacity-40 text-sky-200 text-[11px] font-semibold transition-colors"
              >
                <Siren className="w-3.5 h-3.5 text-sky-400" />
                <span>{wantedLevel > 0 ? 'Bußgeld €1.200' : 'Keine Fahndung'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Target List (Multiplayer + Polizei + 5 AI Aircraft) */}
        <div className="space-y-1.5">
          <div className="text-[10px] tracking-[0.14em] text-slate-400 uppercase">Ziel wählen</div>
          <div className="space-y-1 max-h-40 overflow-y-auto flight-scroll pr-0.5">
            {targets.map((t) => {
              const selected = activeTarget?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTarget(t.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded border text-left transition-colors ${
                    selected
                      ? 'bg-rose-950/70 border-rose-400/80 text-white'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800/80'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: t.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold hud-num truncate">{t.callsign}</div>
                      <div className="text-[10px] text-slate-400 truncate">{t.meta}</div>
                    </div>
                  </div>
                  <span className="text-[11px] hud-num text-slate-300 shrink-0 ml-2">
                    {t.distKm.toFixed(1)} km
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sabotage Actions */}
        <div className="space-y-1.5 pt-2 border-t border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-[10px] tracking-[0.14em] text-slate-400 uppercase">
              Sabotage auslösen
            </span>
            {sabotageCooldownSec > 0 ? (
              <span className="text-[10px] hud-num text-amber-300">
                Lädt {sabotageCooldownSec.toFixed(1)}s
              </span>
            ) : (
              <span className="text-[10px] hud-num text-emerald-300">Bereit</span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {SABOTAGE_LIST.map((sab) => (
              <button
                key={sab.id}
                type="button"
                disabled={!activeTarget || sabotageCooldownSec > 0}
                onClick={() => {
                  if (activeTarget) {
                    onSabotage(sab.id, activeTarget.id, activeTarget.callsign, activeTarget.isAi);
                  }
                }}
                title={sab.description}
                className="flex items-center gap-1.5 px-2.5 py-2 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-left transition-colors"
              >
                <span style={{ color: sab.color }}>{ACTION_ICON[sab.id]}</span>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-white truncate">{sab.shortLabel}</div>
                  <div className="text-[9px] text-slate-400 hud-num">
                    {sab.persistentFault ? 'Bis Landung' : `${sab.durationSec}s`}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Countermeasures / Flares (aircraft defense only) */}
        {!isManagerOnly && (
        <button
          type="button"
          disabled={flareCooldownSec > 0}
          onClick={onDeployFlares}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded border border-amber-400/60 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-45 text-amber-200 text-xs font-semibold transition-colors"
        >
          <ShieldAlert className="w-4 h-4" />
          <span>
            {flareCooldownSec > 0
              ? `Flares laden (${Math.ceil(flareCooldownSec)}s)`
              : 'Flares / Düppel zünden [X]'}
          </span>
        </button>
        )}

        {/* Live Sabotage Feed */}
        <div className="space-y-1 pt-2 border-t border-slate-800">
          <div className="text-[10px] tracking-[0.14em] text-slate-400 uppercase">Ereignis-Log</div>
          {events.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              Wähle ein KI- oder Live-Flugzeug und aktiviere eine Störaktion.
            </p>
          ) : (
            <div className="space-y-1">
              {events.slice(0, 5).map((e) => (
                <div
                  key={e.id}
                  className="text-[10px] px-2 py-1 rounded bg-slate-900/90 border border-slate-800 text-slate-200 leading-snug hud-num"
                >
                  <span className="text-amber-300">{e.fromCallsign}</span>
                  {' → '}
                  <span className="text-rose-300">{e.targetCallsign}</span>
                  {' · '}
                  <span className="text-slate-300 uppercase">{e.action.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
