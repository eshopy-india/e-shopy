import { describe, expect, it, vi } from 'vitest';
import {
  TIMED_OUT_PARTNER_COOLDOWN_MS,
  createThrottledDispatchSweeper,
  normalizeVehicleType,
  rankNearestEligiblePartners,
  type DispatchCandidatePartner,
} from './dispatch-engine.service.js';

function makePartner(overrides: Partial<DispatchCandidatePartner> = {}): DispatchCandidatePartner {
  const nowIso = new Date().toISOString();
  return {
    _id: 'p1',
    partnerId: 'DLV001',
    name: 'Rider One',
    mobileNumber: '9999900001',
    vehicleType: 'bike',
    city: 'Bengaluru',
    pincode: '560040',
    status: 'active',
    isActive: true,
    kycStatus: 'verified',
    availabilityStatus: 'online',
    rating: 4.8,
    totalDeliveries: 20,
    lastActiveAt: nowIso,
    currentLocation: { lat: 12.9716, lng: 77.5400, updatedAt: nowIso },
    ...overrides,
  };
}

describe('dispatch-engine', () => {
  it('picks strictly nearest online eligible rider over farther/offline/busy riders', () => {
    const now = Date.now();
    const pickup = { lat: 12.9718, lng: 77.5398, city: 'Bengaluru', pincode: '560040' };

    const farRider = makePartner({
      _id: 'p-far',
      partnerId: 'DLV-FAR',
      currentLocation: { lat: 12.9352, lng: 77.6245, updatedAt: new Date(now).toISOString() },
    });
    const nearRider = makePartner({
      _id: 'p-near',
      partnerId: 'DLV-NEAR',
      currentLocation: { lat: 12.9730, lng: 77.5410, updatedAt: new Date(now).toISOString() },
    });
    const busyRider = makePartner({
      _id: 'p-busy',
      partnerId: 'DLV-BUSY',
      currentLocation: { lat: 12.9718, lng: 77.5399, updatedAt: new Date(now).toISOString() },
    });

    const ranked = rankNearestEligiblePartners({
      partners: [farRider, busyRider, nearRider],
      busyByPartnerId: new Map([['DLV-BUSY', 'ORD-99']]),
      pickupLocation: pickup,
      nowMs: now,
    });

    const eligible = ranked.filter((c) => c.eligibleForAutoAssign);
    expect(eligible.map((c) => c.partner.partnerId)).toEqual(['DLV-NEAR', 'DLV-FAR']);
    expect(eligible[0].distanceMeters!).toBeLessThan(eligible[1].distanceMeters!);
  });

  it('normalizes carrier vehicle types and enforces cooldown after offer timeout', () => {
    expect(normalizeVehicleType('two_wheeler')).toBe('bike');
    expect(normalizeVehicleType('auto')).toBe('three_wheeler');

    const now = Date.now();
    const pickup = { lat: 12.9718, lng: 77.5398, city: 'Bengaluru', pincode: '560040' };
    const timedOut = makePartner({
      _id: 'p1',
      partnerId: 'DLV-1',
      vehicleType: 'motorcycle',
    });
    const backup = makePartner({
      _id: 'p2',
      partnerId: 'DLV-2',
      vehicleType: 'scooter',
      currentLocation: { lat: 12.9800, lng: 77.5500, updatedAt: new Date(now).toISOString() },
    });
    const van = makePartner({
      _id: 'p3',
      partnerId: 'DLV-VAN',
      vehicleType: 'van',
    });

    const duringCooldown = rankNearestEligiblePartners({
      partners: [timedOut, backup, van],
      busyByPartnerId: new Map(),
      timedOutAtByPartnerId: new Map([['DLV-1', now - 10_000]]),
      pickupLocation: pickup,
      allowedVehicles: ['bike', 'scooter'],
      requireMatchingVehicle: true,
      nowMs: now,
    }).filter((c) => c.eligibleForAutoAssign);

    expect(duringCooldown.map((c) => c.partner.partnerId)).toEqual(['DLV-2']);

    const afterCooldown = rankNearestEligiblePartners({
      partners: [timedOut, backup],
      busyByPartnerId: new Map(),
      timedOutAtByPartnerId: new Map([['DLV-1', now - TIMED_OUT_PARTNER_COOLDOWN_MS - 1000]]),
      pickupLocation: pickup,
      allowedVehicles: ['bike', 'scooter'],
      requireMatchingVehicle: true,
      nowMs: now,
    }).filter((c) => c.eligibleForAutoAssign);

    expect(afterCooldown[0].partner.partnerId).toBe('DLV-1');
  });

  it('falls back to pincode and city matching when pickup coordinates are unavailable', () => {
    const pickupNoCoords = { city: 'Bengaluru', pincode: '560040' };
    const samePin = makePartner({ _id: 'p1', partnerId: 'DLV-PIN', pincode: '560040', city: 'Bengaluru' });
    const sameCity = makePartner({ _id: 'p2', partnerId: 'DLV-CITY', pincode: '560001', city: 'Bengaluru' });
    const otherCity = makePartner({ _id: 'p3', partnerId: 'DLV-FAR-CITY', pincode: '400001', city: 'Mumbai' });

    const eligible = rankNearestEligiblePartners({
      partners: [otherCity, sameCity, samePin],
      busyByPartnerId: new Map(),
      pickupLocation: pickupNoCoords,
    }).filter((c) => c.eligibleForAutoAssign);

    expect(eligible.map((c) => c.partner.partnerId)).toEqual(['DLV-PIN', 'DLV-CITY']);
  });

  it('coalesces concurrent dispatch sweeps into a single flight', async () => {
    let calls = 0;
    const sweep = createThrottledDispatchSweeper(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
    }, 10_000);

    await Promise.all([sweep(), sweep(), sweep()]);
    expect(calls).toBe(1);
    const spy = vi.fn(sweep);
    await spy({ force: true });
    expect(calls).toBe(2);
  });
});
