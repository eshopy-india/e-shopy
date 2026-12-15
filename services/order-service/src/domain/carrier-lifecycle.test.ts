import { describe, expect, it } from 'vitest';
import {
  CARRIER_VEHICLE_KEYS,
  DEFAULT_CARRIER_VEHICLE_RATES,
  calculateCarrierFare,
  canTransitionCarrier,
  mapAssignmentStatusToCarrierStatus,
  normalizeIndianPhoneDigits,
} from './carrier-lifecycle.js';

describe('carrier-lifecycle', () => {
  it('enforces valid forward state transitions', () => {
    expect(canTransitionCarrier('payment_pending', 'searching_rider')).toBe(true);
    expect(canTransitionCarrier('searching_rider', 'rider_assigned')).toBe(true);
    expect(canTransitionCarrier('rider_assigned', 'rider_accepted')).toBe(true);
    expect(canTransitionCarrier('picked_up', 'in_transit')).toBe(true);
    expect(canTransitionCarrier('arrived_drop', 'delivered')).toBe(true);

    expect(canTransitionCarrier('delivered', 'cancelled')).toBe(false);
    expect(canTransitionCarrier('cancelled', 'searching_rider')).toBe(false);
    expect(canTransitionCarrier('searching_rider', 'delivered')).toBe(false);
  });

  it('maps DeliveryAssignment statuses to CarrierOrder statuses', () => {
    expect(mapAssignmentStatusToCarrierStatus('assigned')).toBe('rider_assigned');
    expect(mapAssignmentStatusToCarrierStatus('accepted')).toBe('rider_accepted');
    expect(mapAssignmentStatusToCarrierStatus('arrived_pickup')).toBe('arrived_pickup');
    expect(mapAssignmentStatusToCarrierStatus('picked_up')).toBe('picked_up');
    expect(mapAssignmentStatusToCarrierStatus('in_transit')).toBe('in_transit');
    expect(mapAssignmentStatusToCarrierStatus('arrived_customer')).toBe('arrived_drop');
    expect(mapAssignmentStatusToCarrierStatus('delivered')).toBe('delivered');
    expect(mapAssignmentStatusToCarrierStatus('cancelled')).toBe('searching_rider');
  });

  it('calculates fares across all 5 vehicle types', () => {
    for (const key of CARRIER_VEHICLE_KEYS) {
      const rate = DEFAULT_CARRIER_VEHICLE_RATES[key];
      const shortTrip = calculateCarrierFare({ rate, distanceKm: 1.5 });
      const longTrip = calculateCarrierFare({ rate, distanceKm: 12 });
      expect(shortTrip.totalFarePaise).toBeGreaterThanOrEqual(rate.minFarePaise);
      expect(longTrip.totalFarePaise).toBeGreaterThan(shortTrip.totalFarePaise);
      expect(longTrip.riderPayoutPaise).toBeGreaterThan(0);
      expect(longTrip.riderPayoutPaise).toBeLessThan(longTrip.totalFarePaise);
    }
  });

  it('normalizes Indian phone digits cleanly', () => {
    expect(normalizeIndianPhoneDigits('+91 98765-43210')).toBe('9876543210');
    expect(normalizeIndianPhoneDigits('919876543210')).toBe('9876543210');
    expect(normalizeIndianPhoneDigits('9876543210')).toBe('9876543210');
  });
});
