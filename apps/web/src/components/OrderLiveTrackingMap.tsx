import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Box, Chip, Stack, Typography } from '@mui/material';
import {
  TwoWheeler as RiderIcon,
  Schedule as EtaIcon,
  NearMe as DistanceIcon,
} from '@mui/icons-material';
import type { DeliveryGeoPoint, DeliveryStopLocation } from '@ornate/types';

interface OrderLiveTrackingMapProps {
  riderLocation?: DeliveryGeoPoint | null;
  pickupLocation?: DeliveryStopLocation | null;
  dropLocation?: DeliveryStopLocation | null;
  fallbackAddressText?: string;
  isPickedUp?: boolean;
  height?: number | { xs: number; md: number };
}

async function geocodeAddress(
  query: string,
  signal: AbortSignal,
): Promise<{ lat: number; lng: number } | null> {
  if (!query.trim()) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
    const resp = await fetch(url, { signal });
    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<{ lat?: string; lon?: string }>;
    const first = rows?.[0];
    if (!first?.lat || !first?.lon) return null;
    const lat = Number.parseFloat(first.lat);
    const lng = Number.parseFloat(first.lon);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  } catch {
    return null;
  }
}

async function fetchRoadRoute(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  signal: AbortSignal,
): Promise<{ coordinates: [number, number][]; distanceKm: number; durationMin: number } | null> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const resp = await fetch(url, { signal });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: [number, number][] };
      }>;
    };
    const route = json?.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return null;
    return {
      coordinates: route.geometry.coordinates,
      distanceKm: Number(((route.distance || 0) / 1000).toFixed(1)),
      durationMin: Math.max(1, Math.round((route.duration || 0) / 60)),
    };
  } catch {
    return null;
  }
}

export default function OrderLiveTrackingMap({
  riderLocation,
  pickupLocation,
  dropLocation,
  fallbackAddressText = '',
  isPickedUp = false,
  height = { xs: 250, md: 320 },
}: OrderLiveTrackingMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const riderMarkerRef = useRef<maplibregl.Marker | null>(null);
  const dropMarkerRef = useRef<maplibregl.Marker | null>(null);

  const [resolvedDrop, setResolvedDrop] = useState<{ lat: number; lng: number } | null>(() =>
    typeof dropLocation?.lat === 'number' && typeof dropLocation?.lng === 'number'
      ? { lat: dropLocation.lat, lng: dropLocation.lng }
      : null,
  );
  const [routeMeta, setRouteMeta] = useState<{ distanceKm: number; durationMin: number } | null>(
    null,
  );

  const dropQuery = useMemo(() => {
    if (dropLocation) {
      return [dropLocation.line1, dropLocation.city, dropLocation.state, dropLocation.pincode]
        .filter(Boolean)
        .join(', ');
    }
    return fallbackAddressText;
  }, [dropLocation, fallbackAddressText]);

  useEffect(() => {
    if (typeof dropLocation?.lat === 'number' && typeof dropLocation?.lng === 'number') {
      setResolvedDrop({ lat: dropLocation.lat, lng: dropLocation.lng });
      return;
    }
    if (!dropQuery) return;
    const controller = new AbortController();
    void geocodeAddress(dropQuery, controller.signal).then((coords) => {
      if (!controller.signal.aborted && coords) {
        setResolvedDrop(coords);
      }
    });
    return () => controller.abort();
  }, [dropLocation?.lat, dropLocation?.lng, dropQuery]);

  const targetPoint = useMemo(() => {
    if (
      !isPickedUp &&
      typeof pickupLocation?.lat === 'number' &&
      typeof pickupLocation?.lng === 'number'
    ) {
      return { lat: pickupLocation.lat, lng: pickupLocation.lng, label: 'Pickup Hub' };
    }
    if (resolvedDrop) {
      return { lat: resolvedDrop.lat, lng: resolvedDrop.lng, label: 'Delivery Address' };
    }
    return null;
  }, [isPickedUp, pickupLocation?.lat, pickupLocation?.lng, resolvedDrop]);

  useEffect(() => {
    if (!containerRef.current) return;

    const initialLng = riderLocation?.lng ?? targetPoint?.lng ?? 77.209;
    const initialLat = riderLocation?.lat ?? targetPoint?.lat ?? 28.6139;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
      center: [initialLng, initialLat],
      zoom: 13,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    mapRef.current = map;

    return () => {
      riderMarkerRef.current?.remove();
      riderMarkerRef.current = null;
      dropMarkerRef.current?.remove();
      dropMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (targetPoint) {
      if (!dropMarkerRef.current) {
        const el = document.createElement('div');
        el.style.cssText =
          'width:28px;height:28px;border-radius:50%;background:#059669;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:11px;';
        el.textContent = isPickedUp ? 'H' : 'P';
        dropMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([targetPoint.lng, targetPoint.lat])
          .setPopup(new maplibregl.Popup({ offset: 14 }).setText(targetPoint.label))
          .addTo(map);
      } else {
        dropMarkerRef.current.setLngLat([targetPoint.lng, targetPoint.lat]);
      }
    }

    if (typeof riderLocation?.lat === 'number' && typeof riderLocation?.lng === 'number') {
      if (!riderMarkerRef.current) {
        const el = document.createElement('div');
        el.style.cssText =
          'width:32px;height:32px;border-radius:50%;background:#FF7900;border:3px solid #fff;box-shadow:0 3px 10px rgba(255,121,0,0.45);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:900;font-size:12px;';
        el.textContent = 'R';
        riderMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([riderLocation.lng, riderLocation.lat])
          .setPopup(new maplibregl.Popup({ offset: 16 }).setText('Delivery Rider'))
          .addTo(map);
      } else {
        riderMarkerRef.current.setLngLat([riderLocation.lng, riderLocation.lat]);
      }
    }

    const bounds = new maplibregl.LngLatBounds();
    let count = 0;
    if (typeof riderLocation?.lat === 'number' && typeof riderLocation?.lng === 'number') {
      bounds.extend([riderLocation.lng, riderLocation.lat]);
      count += 1;
    }
    if (targetPoint) {
      bounds.extend([targetPoint.lng, targetPoint.lat]);
      count += 1;
    }
    if (count === 2) {
      map.fitBounds(bounds, { padding: 52, maxZoom: 15, duration: 500 });
    } else if (count === 1) {
      const pt =
        typeof riderLocation?.lat === 'number' && typeof riderLocation?.lng === 'number'
          ? [riderLocation.lng, riderLocation.lat]
          : [targetPoint!.lng, targetPoint!.lat];
      map.easeTo({ center: pt as [number, number], zoom: 14, duration: 500 });
    }
  }, [riderLocation?.lat, riderLocation?.lng, targetPoint, isPickedUp]);

  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      typeof riderLocation?.lat !== 'number' ||
      typeof riderLocation?.lng !== 'number' ||
      !targetPoint
    ) {
      return;
    }

    const controller = new AbortController();
    void fetchRoadRoute(
      { lat: riderLocation.lat, lng: riderLocation.lng },
      { lat: targetPoint.lat, lng: targetPoint.lng },
      controller.signal,
    ).then((res) => {
      if (controller.signal.aborted || !res) return;
      setRouteMeta({ distanceKm: res.distanceKm, durationMin: res.durationMin });

      const applyRoute = () => {
        const geojson: GeoJSON.Feature<GeoJSON.LineString> = {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: res.coordinates },
        };
        const existing = map.getSource('customer-live-route') as
          | maplibregl.GeoJSONSource
          | undefined;
        if (existing) {
          existing.setData(geojson);
        } else {
          map.addSource('customer-live-route', { type: 'geojson', data: geojson });
          map.addLayer({
            id: 'customer-live-route-line',
            type: 'line',
            source: 'customer-live-route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': isPickedUp ? '#059669' : '#FF7900',
              'line-width': 4,
              'line-opacity': 0.88,
            },
          });
        }
      };

      if (map.isStyleLoaded()) {
        applyRoute();
      } else {
        map.once('load', applyRoute);
      }
    });

    return () => controller.abort();
  }, [riderLocation?.lat, riderLocation?.lng, targetPoint, isPickedUp]);

  return (
    <Box
      sx={{
        position: 'relative',
        borderRadius: '12px',
        overflow: 'hidden',
        border: '1px solid #E2E8F0',
        bgcolor: '#F1F5F9',
      }}
    >
      <Box ref={containerRef} sx={{ width: '100%', height }} />

      {/* Top-left route & ETA pill */}
      <Stack
        direction="row"
        spacing={1}
        sx={{
          position: 'absolute',
          top: 12,
          left: 12,
          zIndex: 2,
          flexWrap: 'wrap',
          gap: 0.75,
        }}
      >
        <Chip
          size="small"
          icon={<RiderIcon sx={{ fontSize: 15, color: '#FF7900 !important' }} />}
          label={riderLocation ? 'Live Rider GPS' : 'Awaiting Rider GPS'}
          sx={{
            bgcolor: 'rgba(255,255,255,0.95)',
            color: '#0F172A',
            fontWeight: 700,
            fontSize: '0.72rem',
            boxShadow: '0 2px 8px rgba(15,23,42,0.12)',
          }}
        />
        {routeMeta && (
          <Chip
            size="small"
            icon={<EtaIcon sx={{ fontSize: 14, color: '#059669 !important' }} />}
            label={`~${routeMeta.durationMin} min (${routeMeta.distanceKm} km)`}
            sx={{
              bgcolor: 'rgba(255,255,255,0.95)',
              color: '#059669',
              fontWeight: 800,
              fontSize: '0.72rem',
              fontVariantNumeric: 'tabular-nums',
              boxShadow: '0 2px 8px rgba(15,23,42,0.12)',
            }}
          />
        )}
      </Stack>

      {/* Bottom-left legend */}
      <Box
        sx={{
          position: 'absolute',
          bottom: 10,
          left: 12,
          zIndex: 2,
          px: 1.25,
          py: 0.5,
          borderRadius: '8px',
          bgcolor: 'rgba(255,255,255,0.92)',
          boxShadow: '0 2px 8px rgba(15,23,42,0.1)',
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
        }}
      >
        <Stack direction="row" alignItems="center" spacing={0.5}>
          <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: '#FF7900' }} />
          <Typography variant="caption" fontWeight={700} color="#0F172A" fontSize="0.68rem">
            Rider
          </Typography>
        </Stack>
        <Stack direction="row" alignItems="center" spacing={0.5}>
          <DistanceIcon sx={{ fontSize: 12, color: '#059669' }} />
          <Typography variant="caption" fontWeight={700} color="#0F172A" fontSize="0.68rem">
            {isPickedUp ? 'Your Address' : 'Pickup Hub'}
          </Typography>
        </Stack>
      </Box>
    </Box>
  );
}
