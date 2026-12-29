import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdIncomePerTick,
  computeEffectiveTariffPerMin,
  computeGroundServiceCost,
  computeLandingPayout,
  computeManagerFineCommission,
  computeManagerLandingFeeIncome,
  computeStandings,
  computeTariffDemandFactor,
  DEFAULT_AD_TARIFFS,
  formatEuro,
  sanitizeTariffInput,
} from './economy';

test('advertising tariff demand drops when price is raised sharply', () => {
  const cheap = computeTariffDemandFactor(400, 50, 'terminal');
  const fair = computeTariffDemandFactor(650, 120, 'terminal');
  const gouging = computeTariffDemandFactor(3500, 900, 'terminal');
  assert.ok(cheap >= fair);
  assert.ok(fair > gouging);
  assert.ok(gouging >= 0.15);
});

test('ad income scales with active tariffs and live traffic count', () => {
  const calmIncome = computeAdIncomePerTick(DEFAULT_AD_TARIFFS, 60, 0);
  const busyIncome = computeAdIncomePerTick(DEFAULT_AD_TARIFFS, 60, 5);
  assert.ok(calmIncome > 0);
  assert.ok(busyIncome > calmIncome);

  const paused = DEFAULT_AD_TARIFFS.map((t) => ({ ...t, active: false }));
  assert.equal(computeAdIncomePerTick(paused, 60, 5), 0);
  assert.equal(computeEffectiveTariffPerMin(paused[0], 5), 0);
});

test('landing payout rewards butterweich runway landings and charges fee only to pure pilots', () => {
  const pilotPerfect = computeLandingPayout({
    grade: 'Perfekt',
    onRunway: true,
    role: 'pilot',
    landingFee: 300,
  });
  assert.equal(pilotPerfect.gross, 3800);
  assert.equal(pilotPerfect.feePaid, 300);
  assert.equal(pilotPerfect.net, 3500);

  const bothPerfect = computeLandingPayout({
    grade: 'Perfekt',
    onRunway: true,
    role: 'both',
    landingFee: 300,
  });
  assert.equal(bothPerfect.feePaid, 0);
  assert.equal(bothPerfect.net, 3800);

  const crash = computeLandingPayout({
    grade: 'Bruchlandung',
    onRunway: false,
    role: 'pilot',
    landingFee: 300,
  });
  assert.equal(crash.net, -1200);
});

test('standings sort richest player first and crown the winner', () => {
  const { standings, winnerId } = computeStandings([
    { id: 'a', callsign: 'OE-101', role: 'pilot', money: 8200, color: '#38bdf8', activeTariffCount: 0 },
    { id: 'b', callsign: 'MGR-1', role: 'manager', money: 19450, color: '#f59e0b', activeTariffCount: 3 },
    { id: 'c', callsign: 'DUO-9', role: 'both', money: 12100, color: '#34d399', activeTariffCount: 1 },
  ]);
  assert.equal(winnerId, 'b');
  assert.equal(standings[0].isWinner, true);
  assert.equal(standings[1].isWinner, false);
  assert.ok(standings[0].money > standings[1].money);
  assert.ok(standings[1].money > standings[2].money);
});

test('manager landing fee and sanitizer clamp values cleanly', () => {
  const fee = computeManagerLandingFeeIncome(DEFAULT_AD_TARIFFS, 250);
  assert.ok(fee > 250);

  const clamped = sanitizeTariffInput(
    { name: '   VIP Test   ', sponsor: 'alpin jet', slot: 'sky', ratePerMin: 999999, feePerLanding: -20 },
    'test-1'
  );
  assert.equal(clamped.name, 'VIP Test');
  assert.equal(clamped.sponsor, 'ALPIN JET');
  assert.equal(clamped.ratePerMin, 5000);
  assert.equal(clamped.feePerLanding, 0);
  assert.equal(formatEuro(12450), '€ 12.450');
  assert.equal(formatEuro(-1200), '-€ 1.200');
});

test('ground service costs refuel and repair fees cleanly and manager earns 35% fine share', () => {
  const fullClean = computeGroundServiceCost(100, 0);
  assert.equal(fullClean.totalCost, 0);

  const halfDamaged = computeGroundServiceCost(50, 2);
  assert.equal(halfDamaged.fuelCost, 300);
  assert.equal(halfDamaged.repairCost, 450);
  assert.equal(halfDamaged.totalCost, 750);

  assert.equal(computeManagerFineCommission(1000), 350);
});
