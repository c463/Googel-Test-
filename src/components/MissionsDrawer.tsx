import React from 'react';
import {
  X,
  Briefcase,
  Flame,
  Droplets,
  Navigation,
  Fuel,
  Wrench,
  Clock,
  CheckCircle2,
  Package,
  HeartPulse,
  Zap,
  Users,
} from 'lucide-react';
import type { HudSnapshot } from '../game/scene3d';
import { computeGroundServiceCost, formatEuro } from '../game/economy';
import {
  generateMissionsForAirport,
  getMissionTargetAirportLabel,
} from '../game/missions';
import type { FlightMission } from '../game/types';

interface MissionsDrawerProps {
  open: boolean;
  onClose: () => void;
  hud: HudSnapshot;
  money: number;
  onAcceptMission: (mission: FlightMission) => void;
  onAbandonMission: () => void;
  onDropWater: () => void;
  onRefuelService: () => void;
}

const MISSION_TYPE_META: Record<
  FlightMission['type'],
  { label: string; colorClass: string; icon: React.ReactNode }
> = {
  passenger: {
    label: 'Passagiere',
    colorClass: 'text-sky-300 border-sky-500/40 bg-sky-950/60',
    icon: <Users className="w-3.5 h-3.5 text-sky-400" />,
  },
  cargo: {
    label: 'Fracht',
    colorClass: 'text-amber-300 border-amber-500/40 bg-amber-950/60',
    icon: <Package className="w-3.5 h-3.5 text-amber-400" />,
  },
  medical: {
    label: 'Bergrettung',
    colorClass: 'text-rose-300 border-rose-500/40 bg-rose-950/60',
    icon: <HeartPulse className="w-3.5 h-3.5 text-rose-400" />,
  },
  express: {
    label: 'Express',
    colorClass: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/60',
    icon: <Zap className="w-3.5 h-3.5 text-emerald-400" />,
  },
  firefighting: {
    label: 'Löschflug',
    colorClass: 'text-orange-300 border-orange-500/50 bg-orange-950/75',
    icon: <Flame className="w-3.5 h-3.5 text-orange-400" />,
  },
};

export const MissionsDrawer: React.FC<MissionsDrawerProps> = ({
  open,
  onClose,
  hud,
  money,
  onAcceptMission,
  onAbandonMission,
  onDropWater,
  onRefuelService,
}) => {
  if (!open) return null;

  const available = generateMissionsForAirport(hud.nearestAirport.id);
  const serviceCost = computeGroundServiceCost(hud.fuelPct, hud.activeFaults.length);
  const needsService = hud.fuelPct < 99 || hud.activeFaults.length > 0;
  const canAffordService = money >= serviceCost.totalCost;

  return (
    <aside
      aria-label="Flugaufträge und Bodenservice"
      className="pointer-events-auto fixed right-4 top-16 bottom-20 w-[360px] max-w-[calc(100vw-2rem)] z-40 flex flex-col rounded-lg border border-slate-700/90 bg-slate-950/95 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900">
        <div className="flex items-center gap-2 min-w-0">
          <Briefcase className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Flugaufträge & Bodenservice
            </h2>
            <p className="text-[11px] text-slate-400 hud-num">
              Ab {hud.nearestAirport.id} · Kasse {formatEuro(money)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Aufträge schließen"
          className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flight-scroll flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {/* Active Mission */}
        {hud.activeMission && (
          <section className="p-3 rounded-md border border-amber-400/70 bg-amber-950/35 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] tracking-[0.14em] uppercase font-bold text-amber-300">
                Aktiver Auftrag
              </span>
              <span className="hud-num text-[11px] text-slate-200 flex items-center gap-1">
                <Clock className="w-3 h-3 text-amber-300" />
                {Math.floor(hud.missionElapsedSec)}s / {hud.activeMission.bonusTimeSec}s
              </span>
            </div>

            <div className="text-sm font-bold text-white">{hud.activeMission.title}</div>
            <p className="text-[11px] text-slate-300 leading-snug">
              {hud.activeMission.description}
            </p>

            <div className="flex items-center justify-between text-[11px] hud-num pt-1 border-t border-amber-500/25">
              <span className="text-sky-300 flex items-center gap-1">
                <Navigation className="w-3.5 h-3.5" />
                Ziel: {getMissionTargetAirportLabel(hud.activeMission)}
              </span>
              <span className="font-bold text-emerald-300">
                +{formatEuro(hud.activeMission.rewardEur)}
              </span>
            </div>

            {hud.activeMission.type === 'firefighting' && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] hud-num">
                  <span className="text-cyan-200 flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-cyan-400" />
                    Löschwassertank
                  </span>
                  <span className="font-bold text-cyan-300">{Math.round(hud.waterTankPct)}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-700">
                  <div
                    className="h-full bg-cyan-400 transition-all"
                    style={{ width: `${Math.min(100, Math.round(hud.waterTankPct))}%` }}
                  />
                </div>
                <button
                  type="button"
                  disabled={hud.onGround || hud.waterTankPct < 20}
                  onClick={onDropWater}
                  className="w-full py-2 rounded bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold transition-colors"
                >
                  Wasser abwerfen [O]
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onAbandonMission}
              className="w-full py-1.5 rounded border border-slate-700 text-slate-300 hover:bg-slate-900 text-[11px]"
            >
              Auftrag abbrechen
            </button>
          </section>
        )}

        {/* Ground Fuel & Repair Service */}
        <section className="p-3 rounded-md border border-slate-800 bg-slate-900/90 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
              <Fuel className="w-3.5 h-3.5 text-emerald-400" />
              <span>Treibstoff & Wartung</span>
            </span>
            <span
              className={`hud-num text-xs font-bold ${
                hud.fuelPct <= 15
                  ? 'text-rose-400'
                  : hud.fuelPct <= 35
                    ? 'text-amber-300'
                    : 'text-emerald-300'
              }`}
            >
              {Math.round(hud.fuelPct)}%
            </span>
          </div>

          <div className="h-2 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
            <div
              className={`h-full transition-all ${
                hud.fuelPct <= 15
                  ? 'bg-rose-500'
                  : hud.fuelPct <= 35
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, Math.round(hud.fuelPct)))}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 hud-num">
            <span>Tanken: {formatEuro(serviceCost.fuelCost)}</span>
            <span>Wartung ({hud.activeFaults.length}): {formatEuro(serviceCost.repairCost)}</span>
          </div>

          <button
            type="button"
            disabled={!hud.canRefuelService || !needsService || !canAffordService}
            onClick={onRefuelService}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-[11px] font-bold transition-colors"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>
              {!hud.canRefuelService
                ? 'Nur am Boden (< 12 kt)'
                : !needsService
                  ? 'Vollgetankt & gewartet'
                  : `Tanken & Warten (${formatEuro(serviceCost.totalCost)})`}
            </span>
          </button>
        </section>

        {/* Available Missions List */}
        <section className="space-y-2">
          <div className="text-[10px] tracking-[0.14em] text-slate-400 uppercase font-semibold">
            Verfügbare Flugaufträge ab {hud.nearestAirport.id}
          </div>

          <div className="space-y-2">
            {available.map((m) => {
              const meta = MISSION_TYPE_META[m.type];
              const isActive = hud.activeMission?.id === m.id;
              return (
                <div
                  key={m.id}
                  className={`p-3 rounded-md border space-y-2 transition-colors ${
                    isActive
                      ? 'border-amber-400 bg-slate-900'
                      : 'border-slate-800 bg-slate-900/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${meta.colorClass}`}
                      >
                        {meta.icon}
                        <span>{meta.label}</span>
                      </span>
                      <div className="text-xs font-bold text-white leading-snug">{m.title}</div>
                    </div>
                    <div className="text-right shrink-0 hud-num">
                      <div className="text-xs font-bold text-emerald-300">
                        {formatEuro(m.rewardEur)}
                      </div>
                      <div className="text-[10px] text-amber-300">+25% &lt; {m.bonusTimeSec}s</div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-snug">{m.description}</p>

                  <button
                    type="button"
                    onClick={() => onAcceptMission(m)}
                    className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded text-[11px] font-bold transition-colors ${
                      isActive
                        ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-200'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    {isActive ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Aktiv</span>
                      </>
                    ) : (
                      <span>Auftrag annehmen</span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </aside>
  );
};
