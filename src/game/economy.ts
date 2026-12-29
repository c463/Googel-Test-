import type {
  AdTariff,
  AdTariffSlot,
  EconomyStanding,
  PlayerRole,
} from './types';

export const STARTING_MONEY_EUR = 5000;
export const DEFAULT_LANDING_FEE_EUR = 250;
export const ECONOMY_GOAL_EUR = 50000;
export const PENALTY_UNAUTH_TAKEOFF_EUR = 800;
export const PENALTY_UNAUTH_LANDING_EUR = 900;
export const PENALTY_COLLISION_EUR = 1500;
export const PENALTY_POLICE_BUST_EUR = 1000;
export const BRIBE_CLEAR_WANTED_EUR = 1200;
export const REFUEL_COST_PER_PCT_EUR = 6;
export const REPAIR_SERVICE_EUR = 450;
export const MANAGER_FINE_SHARE = 0.35;

export interface SlotMeta {
  id: AdTariffSlot;
  label: string;
  shortLabel: string;
  fairRatePerMin: number;
  fairFeePerLanding: number;
  demandWeight: number;
  color: string;
}

export const AD_SLOT_META: Record<AdTariffSlot, SlotMeta> = {
  terminal: {
    id: 'terminal',
    label: 'Terminal-Banner',
    shortLabel: 'Terminal',
    fairRatePerMin: 650,
    fairFeePerLanding: 120,
    demandWeight: 1.0,
    color: '#38bdf8',
  },
  runway: {
    id: 'runway',
    label: 'Pisten-Tafel',
    shortLabel: 'Piste',
    fairRatePerMin: 950,
    fairFeePerLanding: 180,
    demandWeight: 1.25,
    color: '#f59e0b',
  },
  radio: {
    id: 'radio',
    label: 'Funk-Werbespot',
    shortLabel: 'Funk',
    fairRatePerMin: 480,
    fairFeePerLanding: 90,
    demandWeight: 0.9,
    color: '#34d399',
  },
  sky: {
    id: 'sky',
    label: 'Alpen-Kampagne',
    shortLabel: 'Sky',
    fairRatePerMin: 1350,
    fairFeePerLanding: 260,
    demandWeight: 1.45,
    color: '#a78bfa',
  },
};

export const AD_SLOT_LIST: SlotMeta[] = [
  AD_SLOT_META.terminal,
  AD_SLOT_META.runway,
  AD_SLOT_META.radio,
  AD_SLOT_META.sky,
];

export const DEFAULT_AD_TARIFFS: AdTariff[] = [
  {
    id: 'tariff-alpen',
    name: 'Nordketten-Banner',
    sponsor: 'TIROL ALPIN',
    slot: 'terminal',
    ratePerMin: 620,
    feePerLanding: 100,
    active: true,
    color: '#38bdf8',
  },
  {
    id: 'tariff-piste',
    name: 'Piste 08 Premium',
    sponsor: 'ALPINA AIR',
    slot: 'runway',
    ratePerMin: 920,
    feePerLanding: 160,
    active: true,
    color: '#f59e0b',
  },
  {
    id: 'tariff-funk',
    name: 'Anflug-Ansage',
    sponsor: 'INNSBRUCK CITY',
    slot: 'radio',
    ratePerMin: 450,
    feePerLanding: 80,
    active: false,
    color: '#34d399',
  },
];

/**
 * Price-elasticity demand curve for advertising tariffs.
 * Fair or discounted rates maximize advertiser bookings (up to 1.25x);
 * overly steep rates drop demand down to 0.15x so managers optimize pricing.
 */
export function computeTariffDemandFactor(
  ratePerMin: number,
  feePerLanding: number,
  slot: AdTariffSlot
): number {
  const meta = AD_SLOT_META[slot];
  const priceRatio = Math.max(0.1, ratePerMin / meta.fairRatePerMin);
  const feeRatio = Math.max(0, feePerLanding / Math.max(1, meta.fairFeePerLanding));
  const combined = priceRatio * 0.78 + feeRatio * 0.22;

  if (combined <= 0.85) return 1.25;
  if (combined <= 1.1) {
    return 1.25 - ((combined - 0.85) / 0.25) * 0.25;
  }
  const over = combined - 1.1;
  return Math.max(0.15, 1.0 - over * 0.42);
}

/**
 * Effective €/minute earnings for a single tariff given current active traffic.
 */
export function computeEffectiveTariffPerMin(
  tariff: AdTariff,
  activeFlightCount: number
): number {
  if (!tariff.active) return 0;
  const meta = AD_SLOT_META[tariff.slot];
  const demand = computeTariffDemandFactor(tariff.ratePerMin, tariff.feePerLanding, tariff.slot);
  const trafficBoost = 1 + Math.min(8, Math.max(0, activeFlightCount)) * 0.18;
  return Math.round(tariff.ratePerMin * demand * meta.demandWeight * trafficBoost);
}

/**
 * Total ad revenue earned during elapsed interval dtSec.
 */
export function computeAdIncomePerTick(
  tariffs: AdTariff[],
  dtSec: number,
  activeFlightCount: number
): number {
  if (dtSec <= 0) return 0;
  let totalPerMin = 0;
  for (const t of tariffs) {
    if (t.active) {
      totalPerMin += computeEffectiveTariffPerMin(t, activeFlightCount);
    }
  }
  return Math.round((totalPerMin * dtSec) / 60);
}

/**
 * Landing fee payout earned by a manager whenever a flight lands on LOWI.
 */
export function computeManagerLandingFeeIncome(
  tariffs: AdTariff[],
  baseLandingFee: number
): number {
  let adLandingFees = 0;
  for (const t of tariffs) {
    if (t.active) {
      const demand = computeTariffDemandFactor(t.ratePerMin, t.feePerLanding, t.slot);
      adLandingFees += t.feePerLanding * demand;
    }
  }
  return Math.max(0, Math.round(baseLandingFee + adLandingFees));
}

/**
 * Compute pilot payout/penalty upon touchdown or crash.
 */
export function computeLandingPayout(params: {
  grade: 'Perfekt' | 'Sanft' | 'Hart' | 'Bruchlandung';
  onRunway: boolean;
  role: PlayerRole;
  landingFee: number;
}): { gross: number; feePaid: number; net: number } {
  let gross = 0;
  if (params.grade === 'Perfekt') gross = 3200;
  else if (params.grade === 'Sanft') gross = 2000;
  else if (params.grade === 'Hart') gross = 900;
  else gross = -1200; // Repair cost on crash

  if (params.grade !== 'Bruchlandung' && params.onRunway) {
    gross += 600;
  }

  // Pure pilots pay the airport landing fee; 'both' keeps it inside their own budget
  const feePaid =
    params.grade !== 'Bruchlandung' && params.role === 'pilot'
      ? Math.max(0, Math.round(params.landingFee))
      : 0;

  return {
    gross,
    feePaid,
    net: gross - feePaid,
  };
}

/**
 * Sort room standings descending by money and mark the richest player as winner.
 */
export function computeStandings(
  entries: Array<{
    id: string;
    callsign: string;
    role: PlayerRole;
    money: number;
    color: string;
    activeTariffCount: number;
  }>
): { standings: EconomyStanding[]; winnerId: string | null } {
  const sorted = [...entries].sort((a, b) => b.money - a.money);
  const winnerId = sorted.length > 0 && sorted[0].money > 0 ? sorted[0].id : null;
  const standings: EconomyStanding[] = sorted.map((e, idx) => ({
    ...e,
    money: Math.round(e.money),
    isWinner: idx === 0 && e.money > 0,
  }));
  return { standings, winnerId };
}

export function formatEuro(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}€ ${abs}`;
}

export function sanitizeTariffInput(
  raw: Partial<AdTariff>,
  fallbackId: string
): AdTariff {
  const slotRaw = raw.slot;
  const slot: AdTariffSlot =
    slotRaw === 'runway' || slotRaw === 'radio' || slotRaw === 'sky' ? slotRaw : 'terminal';
  const meta = AD_SLOT_META[slot];
  const name = String(raw.name || meta.label).trim().slice(0, 28) || meta.label;
  const sponsor = String(raw.sponsor || 'LOWI PARTNER').trim().slice(0, 22).toUpperCase() || 'LOWI';
  const ratePerMin = Math.max(50, Math.min(5000, Math.round(Number(raw.ratePerMin) || meta.fairRatePerMin)));
  const feePerLanding = Math.max(0, Math.min(1500, Math.round(Number(raw.feePerLanding) || 0)));
  const id = String(raw.id || fallbackId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || fallbackId;
  return {
    id,
    name,
    sponsor,
    slot,
    ratePerMin,
    feePerLanding,
    active: raw.active !== false,
    color: meta.color,
    ownerId: raw.ownerId ? String(raw.ownerId).slice(0, 48) : undefined,
    ownerCallsign: raw.ownerCallsign ? String(raw.ownerCallsign).slice(0, 18) : undefined,
  };
}

/**
 * Compute cost to refuel to 100% and repair all ground faults at an airport service bay.
 */
export function computeGroundServiceCost(
  fuelPct: number,
  faultCount: number
): { fuelCost: number; repairCost: number; totalCost: number } {
  const missingPct = Math.max(0, 100 - Math.max(0, Math.min(100, fuelPct)));
  const fuelCost = Math.round(missingPct * REFUEL_COST_PER_PCT_EUR);
  const repairCost = Math.max(0, faultCount) > 0 ? REPAIR_SERVICE_EUR : 0;
  return {
    fuelCost,
    repairCost,
    totalCost: fuelCost + repairCost,
  };
}

/**
 * Manager/Verwalter revenue share collected from police and tower fines.
 */
export function computeManagerFineCommission(fineEur: number): number {
  return Math.max(0, Math.round(fineEur * MANAGER_FINE_SHARE));
}

