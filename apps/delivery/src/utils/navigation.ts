import type { DeliveryAssignment, DeliveryGeoPoint, DeliveryStopLocation } from '@ornate/types';

export const PICKUP_GEOFENCE_RADIUS_METERS = 300;
export const CUSTOMER_GEOFENCE_RADIUS_METERS = 300;

export function buildGoogleMapsDirectionUrl(stop: DeliveryStopLocation): string {
  if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
    return `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}`;
  }
  const address = [stop.line1, stop.line2, stop.city, stop.state, stop.pincode]
    .filter(Boolean)
    .join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}

export function formatRupeesFromPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function isAssignmentDropUnlocked(
  assignment: Pick<DeliveryAssignment, 'status' | 'isDropLocked' | 'pickedUpAt'>,
): boolean {
  if (assignment.isDropLocked === false) return true;
  if (assignment.isDropLocked === true) return false;
  if (['picked_up', 'in_transit', 'arrived_customer', 'delivered'].includes(assignment.status)) {
    return true;
  }
  return Boolean(assignment.pickedUpAt);
}

export function resolveVisibleReceiverName(
  assignment: Pick<DeliveryAssignment, 'status' | 'isDropLocked' | 'pickedUpAt' | 'dropLocation'>,
): string {
  if (!isAssignmentDropUnlocked(assignment)) return '';
  const name = (assignment.dropLocation?.name || '').trim();
  if (!name || /unlocks after pickup/i.test(name)) return '';
  return name;
}

export function calculateStopDistanceMeters(
  fromLat?: number | null,
  fromLng?: number | null,
  toLat?: number | null,
  toLng?: number | null,
): number | null {
  if (
    typeof fromLat !== 'number' ||
    typeof fromLng !== 'number' ||
    typeof toLat !== 'number' ||
    typeof toLng !== 'number' ||
    Number.isNaN(fromLat) ||
    Number.isNaN(fromLng) ||
    Number.isNaN(toLat) ||
    Number.isNaN(toLng)
  ) {
    return null;
  }
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(toLat - fromLat);
  const dLng = toRad(toLng - fromLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(fromLat)) * Math.cos(toRad(toLat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function formatDistanceMetersLabel(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function calculateStopDistanceKm(
  fromLat?: number | null,
  fromLng?: number | null,
  toLat?: number | null,
  toLng?: number | null,
): number | null {
  const meters = calculateStopDistanceMeters(fromLat, fromLng, toLat, toLng);
  if (meters === null) return null;
  return Number((meters / 1000).toFixed(1));
}

export function areAllItemsChecked(
  totalItems: number,
  checkedMap: Record<number, boolean>,
): boolean {
  if (totalItems <= 0) return true;
  for (let i = 0; i < totalItems; i++) {
    if (!checkedMap[i]) return false;
  }
  return true;
}

export function evaluateStopGeofence(params: {
  milestone: 'pickup' | 'customer';
  liveRiderCoords?: DeliveryGeoPoint | null;
  pickupLocation: Partial<DeliveryStopLocation>;
  dropLocation?: Partial<DeliveryStopLocation>;
  maxRadiusMeters?: number;
}): string | null {
  const maxRadius = params.maxRadiusMeters ?? PICKUP_GEOFENCE_RADIUS_METERS;
  const { liveRiderCoords, pickupLocation, dropLocation } = params;

  if (
    !liveRiderCoords ||
    typeof liveRiderCoords.lat !== 'number' ||
    typeof liveRiderCoords.lng !== 'number'
  ) {
    return params.milestone === 'pickup'
      ? 'Live GPS is off. Turn on location access to verify you are at the pickup store.'
      : 'Live GPS is off. Turn on location access to verify you reached the customer address.';
  }

  if (params.milestone === 'pickup') {
    const pickupDist = calculateStopDistanceMeters(
      liveRiderCoords.lat,
      liveRiderCoords.lng,
      pickupLocation.lat,
      pickupLocation.lng,
    );
    if (pickupDist !== null && pickupDist > maxRadius) {
      return `Move within ${maxRadius} m of ${pickupLocation.name || 'pickup store'} to confirm arrival/pickup (${formatDistanceMetersLabel(pickupDist)} away).`;
    }
    return null;
  }

  const dropDist = calculateStopDistanceMeters(
    liveRiderCoords.lat,
    liveRiderCoords.lng,
    dropLocation?.lat,
    dropLocation?.lng,
  );
  if (dropDist !== null && dropDist > maxRadius) {
    return `Move within ${maxRadius} m of ${dropLocation?.name || 'customer location'} to mark arrived or deliver (${formatDistanceMetersLabel(dropDist)} away).`;
  }

  if (dropDist === null) {
    const pickupDist = calculateStopDistanceMeters(
      liveRiderCoords.lat,
      liveRiderCoords.lng,
      pickupLocation.lat,
      pickupLocation.lng,
    );
    const sameStreet =
      Boolean(pickupLocation.line1 && dropLocation?.line1) &&
      pickupLocation.line1!.trim().toLowerCase() === dropLocation!.line1!.trim().toLowerCase();
    if (!sameStreet && pickupDist !== null && pickupDist <= maxRadius) {
      return 'You are still at the pickup store address. Travel to the customer location before marking arrived.';
    }
  }

  return null;
}

const geocodeCache = new Map<string, { lat: number; lng: number }>();

export function isBroadCountryCentroid(lat?: number | null, lng?: number | null): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return false;
  }
  return Math.abs(lat - 22.3511148) < 0.08 && Math.abs(lng - 78.6677428) < 0.08;
}

export async function geocodeStopAddress(
  stop: Partial<DeliveryStopLocation>,
  signal: AbortSignal,
): Promise<{ lat: number; lng: number } | null> {
  if (
    typeof stop.lat === 'number' &&
    typeof stop.lng === 'number' &&
    !isBroadCountryCentroid(stop.lat, stop.lng)
  ) {
    return { lat: stop.lat, lng: stop.lng };
  }

  const hasSpecificParts = Boolean(
    stop.line1?.trim() || stop.city?.trim() || stop.state?.trim() || stop.pincode?.trim(),
  );
  if (!hasSpecificParts) return null;

  const candidates = [
    stop.line1 && stop.city
      ? [stop.line1, stop.city, stop.state, stop.pincode, 'India'].filter(Boolean).join(', ')
      : '',
    stop.city && stop.pincode
      ? [stop.city, stop.pincode, 'India'].filter(Boolean).join(', ')
      : '',
    stop.pincode ? `${String(stop.pincode).trim()}, India` : '',
    stop.city ? [stop.city, stop.state, 'India'].filter(Boolean).join(', ') : '',
  ].filter(Boolean);

  for (const query of Array.from(new Set(candidates))) {
    const cached = geocodeCache.get(query);
    if (cached && !isBroadCountryCentroid(cached.lat, cached.lng)) return cached;
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&addressdetails=1&q=${encodeURIComponent(query)}`,
        { signal },
      );
      if (!resp.ok) continue;
      const results = (await resp.json()) as Array<{
        lat?: string;
        lon?: string;
        type?: string;
        addresstype?: string;
        display_name?: string;
      }>;
      const first = results?.[0];
      if (first?.lat && first?.lon) {
        const lat = Number(first.lat);
        const lng = Number(first.lon);
        const isCountryMatch =
          first.addresstype === 'country' ||
          first.type === 'country' ||
          first.display_name?.trim() === 'India' ||
          isBroadCountryCentroid(lat, lng);
        if (!Number.isNaN(lat) && !Number.isNaN(lng) && !isCountryMatch) {
          const point = { lat, lng };
          geocodeCache.set(query, point);
          return point;
        }
      }
      // Secondary fallback: Photon
      const pResp = await fetch(
        `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1`,
        { signal },
      );
      if (pResp.ok) {
        const pJson = (await pResp.json()) as {
          features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: { type?: string } }>;
        };
        const feat = pJson?.features?.[0];
        const coords = feat?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          const lng = Number(coords[0]);
          const lat = Number(coords[1]);
          const inIndiaBox = lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98;
          if (inIndiaBox && !isBroadCountryCentroid(lat, lng) && feat?.properties?.type !== 'country') {
            const point = { lat, lng };
            geocodeCache.set(query, point);
            return point;
          }
        }
      }
    } catch {
      if (signal.aborted) return null;
    }
  }
  return null;
}

/**
 * Formats a concise single-block address with clean comma spacing for store and drop cards.
 */
export function formatStopAddress(stop?: Partial<DeliveryStopLocation> | null): string {
  if (!stop) return '';
  const street = [stop.line1, stop.line2]
    .map((v) => String(v || '').trim().replace(/,+$/, ''))
    .filter(Boolean)
    .join(', ');
  const region = [stop.city, stop.state].filter(Boolean).join(', ');
  const tail = stop.pincode ? `${region ? `${region} - ` : ''}${stop.pincode}` : region;
  return [street, tail].filter(Boolean).join(', ');
}

/**
 * Normalizes masked destination labels to crisp "City, Pincode" format while drop is locked.
 */
export function formatDestinationZone(
  dropLocation?: Partial<DeliveryStopLocation> | null,
  dropAreaLabel?: string | null,
): string {
  const fromParts = [dropLocation?.city, dropLocation?.pincode]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(', ');
  if (fromParts) return fromParts;
  if (dropAreaLabel) {
    return dropAreaLabel.replace(/\s*-\s*(\d{5,6})$/, ', $1');
  }
  return 'Customer Delivery Zone';
}
