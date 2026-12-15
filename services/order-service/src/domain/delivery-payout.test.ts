import { describe, expect, it } from 'vitest';
import {
  calculatePartnerPayout,
  calculatePartnerPayoutPaise,
  mergeDeliveryPayoutRules,
} from './delivery-lifecycle.js';

describe('calculatePartnerPayout', () => {
  it('preserves default bike payout behavior (40 INR base + 8 INR/km after 2 km + 10 INR high value)', () => {
    expect(calculatePartnerPayoutPaise({ grandTotal: 50000 }, 2)).toBe(4000);
    expect(calculatePartnerPayoutPaise({ grandTotal: 50000 }, 5)).toBe(6400);
    expect(calculatePartnerPayoutPaise({ grandTotal: 250000 }, 5)).toBe(7400);
  });

  it('applies vehicle-specific rate cards for motor vehicle (car) and van', () => {
    const car = calculatePartnerPayout({
      vehicleType: 'car',
      dropDistanceKm: 4,
      pricing: { grandTotal: 100000 },
    });
    // car default: ₹75 base (2km) + 2km * ₹15 = ₹105 (10500 paise)
    expect(car.payoutPaise).toBe(10500);
    expect(car.breakdown.basePayPaise).toBe(7500);
    expect(car.breakdown.distancePayPaise).toBe(3000);

    const van = calculatePartnerPayout({
      vehicleType: 'van',
      dropDistanceKm: 6,
      pricing: { grandTotal: 100000 },
    });
    // van default: ₹100 base (2km) + 4km * ₹20 = ₹180 (18000 paise)
    expect(van.payoutPaise).toBe(18000);
  });

  it('computes progressive distance slabs accurately', () => {
    const rules = mergeDeliveryPayoutRules({
      vehicleRates: {
        bike: {
          vehicleType: 'bike',
          enabled: true,
          basePayPaise: 4000,
          baseDistanceKm: 2,
          perKmPaise: 800,
          slabs: [
            { upToKm: 5, ratePerKmPaise: 1000 },
            { upToKm: null, ratePerKmPaise: 1500 },
          ],
        },
      },
    });

    // 8 km total: 2km base (4000) + 3km (2->5) * 1000 (3000) + 3km (5->8) * 1500 (4500) = 11500
    const res = calculatePartnerPayout({
      vehicleType: 'bike',
      dropDistanceKm: 8,
      rules,
    });
    expect(res.breakdown.basePayPaise).toBe(4000);
    expect(res.breakdown.distancePayPaise).toBe(7500);
    expect(res.payoutPaise).toBe(11500);
  });

  it('supports total_route distance basis (pickup + drop)', () => {
    const rules = mergeDeliveryPayoutRules({
      distanceBasis: 'total_route',
    });
    const res = calculatePartnerPayout({
      vehicleType: 'bike',
      pickupDistanceKm: 1.5,
      dropDistanceKm: 3.5,
      rules,
    });
    // billable = 5.0 km -> ₹40 + 3 * ₹8 = ₹64 (6400 paise)
    expect(res.breakdown.billableDistanceKm).toBe(5);
    expect(res.payoutPaise).toBe(6400);
  });

  it('applies festival offer flat extra and respects minOrderAmountPaise and expiry window', () => {
    const rules = mergeDeliveryPayoutRules({
      festivalOffer: {
        enabled: true,
        title: 'Diwali Dhamaka',
        bonusType: 'flat',
        flatBonusPaise: 2500,
        percentageBonus: 15,
        minOrderAmountPaise: 50000,
        startAt: '2026-10-01T00:00:00.000Z',
        endAt: '2026-12-31T23:59:59.000Z',
      },
    });

    const eligible = calculatePartnerPayout({
      vehicleType: 'bike',
      dropDistanceKm: 2,
      pricing: { grandTotal: 60000 },
      rules,
      now: new Date('2026-11-01T10:00:00.000Z'),
    });
    expect(eligible.breakdown.festivalBonusPaise).toBe(2500);
    expect(eligible.breakdown.festivalLabel).toBe('Diwali Dhamaka');
    expect(eligible.payoutPaise).toBe(6500);

    const belowMin = calculatePartnerPayout({
      vehicleType: 'bike',
      dropDistanceKm: 2,
      pricing: { grandTotal: 30000 },
      rules,
      now: new Date('2026-11-01T10:00:00.000Z'),
    });
    expect(belowMin.breakdown.festivalBonusPaise).toBe(0);

    const expired = calculatePartnerPayout({
      vehicleType: 'bike',
      dropDistanceKm: 2,
      pricing: { grandTotal: 60000 },
      rules,
      now: new Date('2027-01-05T10:00:00.000Z'),
    });
    expect(expired.breakdown.festivalBonusPaise).toBe(0);
  });

  it('applies manual surge multiplier and scheduled IST peak window', () => {
    const rules = mergeDeliveryPayoutRules({
      surge: {
        manualActive: false,
        manualBonusType: 'flat',
        manualFlatBonusPaise: 1500,
        manualMultiplier: 1.25,
        scheduledWindows: [
          {
            id: 'evening',
            label: 'Evening Rush',
            startTime: '18:00',
            endTime: '22:00',
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            bonusType: 'multiplier',
            flatBonusPaise: 0,
            multiplier: 1.5,
            enabled: true,
          },
        ],
      },
    });

    // 13:30 UTC == 19:00 IST (inside 18:00-22:00 IST)
    const peak = calculatePartnerPayout({
      vehicleType: 'bike',
      dropDistanceKm: 2,
      rules,
      now: new Date('2026-12-15T13:30:00.000Z'),
    });
    // core 4000 * 1.5 => +2000 surge => 6000 total
    expect(peak.breakdown.surgeBonusPaise).toBe(2000);
    expect(peak.breakdown.surgeLabel).toBe('Evening Rush');
    expect(peak.payoutPaise).toBe(6000);
  });
});
