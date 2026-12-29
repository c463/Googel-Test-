import React, { useState } from 'react';
import {
  X,
  Briefcase,
  Trophy,
  Plus,
  Trash2,
  Power,
  Plane,
  TrendingUp,
  Layers,
  Eye,
  Radio,
  Check,
} from 'lucide-react';
import {
  AD_SLOT_LIST,
  AD_SLOT_META,
  computeEffectiveTariffPerMin,
  computeTariffDemandFactor,
  formatEuro,
} from '../game/economy';
import {
  ROLE_LABELS,
  type AdTariff,
  type AdTariffSlot,
  type ClearanceKind,
  type ClearanceRequest,
  type EconomyStanding,
  type PlayerRole,
} from '../game/types';

interface ManagerDrawerProps {
  open: boolean;
  onClose: () => void;
  role: PlayerRole;
  onChangeRole: (role: PlayerRole) => void;
  money: number;
  tariffs: AdTariff[];
  landingFee: number;
  onUpsertTariff: (tariff: Partial<AdTariff>) => void;
  onDeleteTariff: (tariffId: string) => void;
  onChangeLandingFee: (fee: number) => void;
  standings: EconomyStanding[];
  winnerId: string | null;
  goalEuro: number;
  activeFlightCount: number;
  onToggleTowerView: () => void;
  isTowerView: boolean;
  selfId: string | null;
  clearanceQueue: ClearanceRequest[];
  onDecideClearance: (playerId: string, kind: ClearanceKind, approved: boolean) => void;
}

export const ManagerDrawer: React.FC<ManagerDrawerProps> = ({
  open,
  onClose,
  role,
  onChangeRole,
  money,
  tariffs,
  landingFee,
  onUpsertTariff,
  onDeleteTariff,
  onChangeLandingFee,
  standings,
  winnerId,
  goalEuro,
  activeFlightCount,
  onToggleTowerView,
  isTowerView,
  selfId,
  clearanceQueue,
  onDecideClearance,
}) => {
  const [name, setName] = useState('');
  const [sponsor, setSponsor] = useState('');
  const [slot, setSlot] = useState<AdTariffSlot>('terminal');
  const [ratePerMin, setRatePerMin] = useState(720);
  const [feePerLanding, setFeePerLanding] = useState(140);
  const [showCreateForm, setShowCreateForm] = useState(false);

  if (!open) return null;

  const canManage = role === 'manager' || role === 'both';
  const totalPerMin = tariffs.reduce(
    (sum, t) => sum + (t.active ? computeEffectiveTariffPerMin(t, activeFlightCount) : 0),
    0
  );
  const leader = standings.find((s) => s.id === winnerId) ?? standings[0] ?? null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const cleanName = name.trim() || AD_SLOT_META[slot].label;
    const cleanSponsor = sponsor.trim().toUpperCase() || 'TIROL PARTNER';
    onUpsertTariff({
      name: cleanName,
      sponsor: cleanSponsor,
      slot,
      ratePerMin,
      feePerLanding,
      active: true,
    });
    setName('');
    setSponsor('');
    setShowCreateForm(false);
  };

  return (
    <aside
      aria-label="Verwaltung, Werbetarife und Rangliste"
      className="pointer-events-auto fixed left-4 top-16 bottom-20 w-[352px] max-w-[calc(100vw-2rem)] z-40 flex flex-col rounded-lg border border-slate-700/90 bg-slate-950/95 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900">
        <div className="flex items-center gap-2 min-w-0">
          <Briefcase className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Kasse, Werbetarife & Rangliste
            </h2>
            <p className="text-[11px] text-amber-300 font-semibold hud-num">
              {formatEuro(money)} · {ROLE_LABELS[role]}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Verwaltung schließen"
          className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flight-scroll flex-1 overflow-y-auto p-3 space-y-3.5 text-xs">
        {/* Role Switcher */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] tracking-[0.14em] text-slate-400 uppercase">
              Deine Rolle
            </span>
            {role !== 'manager' && (
              <button
                type="button"
                onClick={onToggleTowerView}
                className={`flex items-center gap-1 text-[10px] px-2 py-0.5 rounded border transition-colors ${
                  isTowerView
                    ? 'border-sky-400 bg-sky-600 text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>{isTowerView ? 'Tower aktiv' : 'Tower-Blick'}</span>
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {([
              ['pilot', 'Pilot', <Plane key="p" className="w-3.5 h-3.5" />],
              ['manager', 'Verwalter', <Briefcase key="m" className="w-3.5 h-3.5" />],
              ['both', 'Beides', <Layers key="b" className="w-3.5 h-3.5" />],
            ] as const).map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeRole(id)}
                className={`flex items-center justify-center gap-1.5 py-2 rounded border text-[11px] font-semibold transition-colors ${
                  role === id
                    ? 'bg-amber-400 border-amber-300 text-slate-950'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Tower Clearance Requests Queue for Verwalter / Beides */}
        {canManage && (
          <div className="space-y-1.5 p-2.5 rounded-md border border-sky-500/35 bg-slate-900/90">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[10px] tracking-[0.14em] text-sky-300 uppercase font-semibold">
                <Radio className="w-3.5 h-3.5" />
                <span>Tower-Freigaben</span>
              </span>
              <span className="text-[10px] hud-num text-slate-400">
                {clearanceQueue.length} offen
              </span>
            </div>
            {clearanceQueue.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                Keine offenen Start- oder Landeanfragen.
              </p>
            ) : (
              <div className="space-y-1.5">
                {clearanceQueue.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border border-slate-700 bg-slate-950/90"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-white hud-num truncate">
                        {req.callsign}
                      </div>
                      <div className="text-[10px] text-amber-300">
                        {req.kind === 'takeoff' ? 'Startfreigabe' : 'Landefreigabe'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onDecideClearance(req.playerId, req.kind, true)}
                        className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-bold"
                      >
                        <Check className="w-3 h-3" />
                        <span>OK</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecideClearance(req.playerId, req.kind, false)}
                        className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold"
                      >
                        Nein
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Wealth Leaderboard / Winner Banner */}
        <div className="space-y-1.5 p-2.5 rounded-md border border-amber-500/35 bg-slate-900/90">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] tracking-[0.14em] text-amber-300 uppercase font-semibold">
              <Trophy className="w-3.5 h-3.5" />
              <span>Wer am meisten hat, gewinnt</span>
            </div>
            <span className="text-[10px] text-slate-400 hud-num">
              Ziel {formatEuro(goalEuro)}
            </span>
          </div>

          {leader && (
            <div className="text-[11px] text-slate-200 hud-num pt-0.5">
              Führend:{' '}
              <span className="font-bold text-amber-300">{leader.callsign}</span>{' '}
              ({formatEuro(leader.money)})
            </div>
          )}

          <div className="space-y-1 pt-1">
            {standings.map((s, idx) => {
              const pct = Math.max(4, Math.min(100, (s.money / Math.max(goalEuro, leader?.money || 1)) * 100));
              const isMe = (selfId && s.id === selfId) || s.id === 'self';
              return (
                <div key={s.id} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[11px] hud-num">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`font-bold w-4 ${idx === 0 ? 'text-amber-300' : 'text-slate-400'}`}>
                        {idx + 1}.
                      </span>
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                      <span className={`truncate ${isMe ? 'font-bold text-white' : 'text-slate-200'}`}>
                        {s.callsign}
                        {isMe ? ' (Du)' : ''}
                      </span>
                      <span className="text-[9px] px-1 rounded bg-slate-800 text-slate-300 shrink-0">
                        {ROLE_LABELS[s.role]}
                      </span>
                    </div>
                    <span className={`font-semibold shrink-0 ml-2 ${idx === 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                      {formatEuro(s.money)}
                    </span>
                  </div>
                  <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${idx === 0 ? 'bg-amber-400' : 'bg-emerald-500/80'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Income Summary */}
        <div className="flex items-center justify-between px-2.5 py-2 rounded border border-emerald-500/30 bg-emerald-950/35">
          <div className="flex items-center gap-1.5 text-emerald-200">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-emerald-300/80">
                Werbeeinnahmen (effektiv)
              </div>
              <div className="hud-num text-xs font-bold text-white">
                {canManage ? `+${formatEuro(totalPerMin)} / Min` : 'Nur als Verwalter / Beides'}
              </div>
            </div>
          </div>
          <div className="text-right hud-num text-[10px] text-slate-300">
            <div>Verkehr: {activeFlightCount}</div>
            <div>Landegeb.: {formatEuro(landingFee)}</div>
            <div className="text-amber-300">+35% Strafen-Anteil</div>
          </div>
        </div>

        {/* Airport Landing Fee Slider */}
        {canManage && (
          <div className="space-y-1 px-2.5 py-2 rounded border border-slate-800 bg-slate-900/70">
            <div className="flex items-center justify-between">
              <label htmlFor="landing-fee-slider" className="text-[10px] tracking-[0.12em] text-slate-400 uppercase">
                Landegebühr Piste 08/26
              </label>
              <span className="hud-num text-xs font-bold text-amber-300">
                {formatEuro(landingFee)}
              </span>
            </div>
            <input
              id="landing-fee-slider"
              type="range"
              min={0}
              max={1500}
              step={50}
              value={landingFee}
              onChange={(e) => onChangeLandingFee(Number(e.target.value))}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>
        )}

        {/* Advertising Tariffs */}
        <div className="space-y-2 pt-1 border-t border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-[10px] tracking-[0.14em] text-slate-400 uppercase">
              Werbetarife ({tariffs.length}/8)
            </span>
            {canManage && (
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="flex items-center gap-1 px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold transition-colors"
              >
                <Plus className="w-3 h-3" />
                <span>Neuer Tarif</span>
              </button>
            )}
          </div>

          {!canManage && (
            <p className="text-[11px] text-slate-400 leading-snug">
              Wechsle oben auf <strong className="text-slate-200">Verwalter</strong> oder{' '}
              <strong className="text-slate-200">Beides</strong>, um eigene Werbetarife zu erstellen
              und Geld mit dem Flughafen zu verdienen.
            </p>
          )}

          {/* Create Tariff Form */}
          {canManage && showCreateForm && (
            <form
              onSubmit={handleCreate}
              className="p-2.5 rounded-md border border-amber-400/50 bg-slate-900 space-y-2"
            >
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Tarifname"
                  maxLength={28}
                  className="bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
                <input
                  type="text"
                  value={sponsor}
                  onChange={(e) => setSponsor(e.target.value)}
                  placeholder="Werbekunde"
                  maxLength={22}
                  className="bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="grid grid-cols-4 gap-1">
                {AD_SLOT_LIST.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setSlot(s.id);
                      setRatePerMin(s.fairRatePerMin);
                      setFeePerLanding(s.fairFeePerLanding);
                    }}
                    className={`py-1 rounded border text-[10px] font-medium transition-colors ${
                      slot === s.id
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-slate-950 border-slate-700 text-slate-300'
                    }`}
                  >
                    {s.shortLabel}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 hud-num">
                <div>
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Preis/Min</span>
                    <span className="text-amber-300">{formatEuro(ratePerMin)}</span>
                  </div>
                  <input
                    type="range"
                    min={100}
                    max={3500}
                    step={50}
                    value={ratePerMin}
                    onChange={(e) => setRatePerMin(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Pro Landung</span>
                    <span className="text-emerald-300">{formatEuro(feePerLanding)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={800}
                    step={20}
                    value={feePerLanding}
                    onChange={(e) => setFeePerLanding(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold"
              >
                Werbetarif veröffentlichen
              </button>
            </form>
          )}

          {/* Tariff List */}
          <div className="space-y-2">
            {tariffs.map((t) => {
              const demandPct = Math.round(
                computeTariffDemandFactor(t.ratePerMin, t.feePerLanding, t.slot) * 100
              );
              const effPerMin = computeEffectiveTariffPerMin(t, activeFlightCount);
              return (
                <div
                  key={t.id}
                  className={`p-2.5 rounded border space-y-1.5 ${
                    t.active
                      ? 'bg-slate-900/95 border-slate-700'
                      : 'bg-slate-900/45 border-slate-800 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: t.color }}
                        />
                        <span className="font-semibold text-white truncate">{t.name}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {t.sponsor} · {AD_SLOT_META[t.slot].shortLabel} · Nachfrage{' '}
                        <span
                          className={
                            demandPct >= 95
                              ? 'text-emerald-300'
                              : demandPct >= 60
                                ? 'text-amber-300'
                                : 'text-rose-300'
                          }
                        >
                          {demandPct}%
                        </span>
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpsertTariff({ ...t, active: !t.active })}
                          aria-label={t.active ? 'Tarif pausieren' : 'Tarif aktivieren'}
                          className={`p-1 rounded border transition-colors ${
                            t.active
                              ? 'border-emerald-500/60 bg-emerald-950 text-emerald-300'
                              : 'border-slate-700 bg-slate-800 text-slate-400'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTariff(t.id)}
                          aria-label="Tarif löschen"
                          className="p-1 rounded border border-slate-700 bg-slate-800 text-slate-400 hover:text-rose-300 hover:border-rose-500/50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[10px] hud-num">
                    <span className="text-slate-300">
                      Tarif: <strong className="text-white">{formatEuro(t.ratePerMin)}/Min</strong>
                      {' · '}+{formatEuro(t.feePerLanding)}/Landung
                    </span>
                    <span className="text-emerald-300 font-bold">
                      {t.active ? `+${formatEuro(effPerMin)}/Min` : 'Pausiert'}
                    </span>
                  </div>

                  {canManage && (
                    <input
                      type="range"
                      min={100}
                      max={3500}
                      step={50}
                      value={t.ratePerMin}
                      onChange={(e) =>
                        onUpsertTariff({ ...t, ratePerMin: Number(e.target.value) })
                      }
                      aria-label={`Preis pro Minute für ${t.name}`}
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
};
