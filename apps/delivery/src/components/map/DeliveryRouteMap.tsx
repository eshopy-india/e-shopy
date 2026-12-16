import { useEffect, useMemo, useRef, useState } from 'react';
import type maplibreglTypes from 'maplibre-gl';
import { Box, Button, Stack, Typography } from '@mui/material';
import { Navigation as NavigationIcon } from '@mui/icons-material';
import type { DeliveryGeoPoint, DeliveryStopLocation } from '@ornate/types';
import {
  buildGoogleMapsDirectionUrl,
  calculateStopDistanceMeters,
  geocodeStopAddress,
  isBroadCountryCentroid,
} from '../../utils/navigation';

function getMapLibre(): typeof maplibreglTypes | undefined {
  return (window as unknown as { maplibregl?: typeof maplibreglTypes }).maplibregl;
}

interface DeliveryRouteMapProps {
  pickupLocation: DeliveryStopLocation;
  dropLocation: DeliveryStopLocation;
  riderLocation?: DeliveryGeoPoint | null;
  showDrop?: boolean;
  taskType?: 'ecommerce' | 'carrier';
  onPickupCoordsResolved?: (coords: { lat: number; lng: number } | null) => void;
  onDropCoordsResolved?: (coords: { lat: number; lng: number } | null) => void;
  height?: number;
}

export { buildGoogleMapsDirectionUrl };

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

export default function DeliveryRouteMap({
  pickupLocation,
  dropLocation,
  riderLocation,
  showDrop = false,
  taskType = 'ecommerce',
  onPickupCoordsResolved,
  onDropCoordsResolved,
  height = 228,
}: DeliveryRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibreglTypes.Map | null>(null);
  const riderMarkerRef = useRef<maplibreglTypes.Marker | null>(null);
  const lastRoutedRiderRef = useRef<{ lat: number; lng: number } | null>(null);
  const [resolvedPickupCoords, setResolvedPickupCoords] = useState<{ lat: number; lng: number } | null>(
    typeof pickupLocation.lat === 'number' &&
      typeof pickupLocation.lng === 'number' &&
      !isBroadCountryCentroid(pickupLocation.lat, pickupLocation.lng)
      ? { lat: pickupLocation.lat, lng: pickupLocation.lng }
      : null,
  );
  const [resolvedDropCoords, setResolvedDropCoords] = useState<{ lat: number; lng: number } | null>(
    typeof dropLocation.lat === 'number' &&
      typeof dropLocation.lng === 'number' &&
      !isBroadCountryCentroid(dropLocation.lat, dropLocation.lng)
      ? { lat: dropLocation.lat, lng: dropLocation.lng }
      : null,
  );
  const [routeSummary, setRouteSummary] = useState<{
    distanceKm: number;
    durationMin: number;
    isRoadRoute: boolean;
  } | null>(null);

  useEffect(() => {
    if (
      typeof pickupLocation.lat === 'number' &&
      typeof pickupLocation.lng === 'number' &&
      !isBroadCountryCentroid(pickupLocation.lat, pickupLocation.lng)
    ) {
      const exact = { lat: pickupLocation.lat, lng: pickupLocation.lng };
      setResolvedPickupCoords(exact);
      onPickupCoordsResolved?.(exact);
      return;
    }
    const controller = new AbortController();
    geocodeStopAddress({ ...pickupLocation, lat: undefined, lng: undefined }, controller.signal).then(
      (coords) => {
        if (!controller.signal.aborted && coords) {
          setResolvedPickupCoords(coords);
          onPickupCoordsResolved?.(coords);
        }
      },
    );
    return () => controller.abort();
  }, [
    pickupLocation.lat,
    pickupLocation.lng,
    pickupLocation.line1,
    pickupLocation.city,
    pickupLocation.state,
    pickupLocation.pincode,
    onPickupCoordsResolved,
  ]);

  useEffect(() => {
    if (!showDrop) {
      setResolvedDropCoords(null);
      onDropCoordsResolved?.(null);
      return;
    }
    if (
      typeof dropLocation.lat === 'number' &&
      typeof dropLocation.lng === 'number' &&
      !isBroadCountryCentroid(dropLocation.lat, dropLocation.lng)
    ) {
      const exact = { lat: dropLocation.lat, lng: dropLocation.lng };
      setResolvedDropCoords(exact);
      onDropCoordsResolved?.(exact);
      return;
    }
    const controller = new AbortController();
    geocodeStopAddress({ ...dropLocation, lat: undefined, lng: undefined }, controller.signal).then((coords) => {
      if (!controller.signal.aborted && coords) {
        setResolvedDropCoords(coords);
        onDropCoordsResolved?.(coords);
      }
    });
    return () => controller.abort();
  }, [
    showDrop,
    dropLocation.lat,
    dropLocation.lng,
    dropLocation.line1,
    dropLocation.city,
    dropLocation.state,
    dropLocation.pincode,
    onDropCoordsResolved,
  ]);

  const activeTarget = useMemo(() => {
    if (!showDrop) {
      return resolvedPickupCoords;
    }
    return resolvedDropCoords;
  }, [showDrop, resolvedPickupCoords, resolvedDropCoords]);

  const routeColor = showDrop ? '#059669' : '#EA580C';

  useEffect(() => {
    const maplibregl = getMapLibre();
    if (!containerRef.current || !maplibregl) return;

    const centerLng = riderLocation?.lng ?? activeTarget?.lng ?? resolvedPickupCoords?.lng ?? 77.5946;
    const centerLat = riderLocation?.lat ?? activeTarget?.lat ?? resolvedPickupCoords?.lat ?? 12.9716;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
      center: [centerLng, centerLat],
      zoom: 12,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

    const bounds = new maplibregl.LngLatBounds();
    let pointsCount = 0;

    if (!showDrop && resolvedPickupCoords) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:26px;height:26px;border-radius:50%;background:#FF7900;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:11px;';
      el.textContent = 'P';
      new maplibregl.Marker({ element: el })
        .setLngLat([resolvedPickupCoords.lng, resolvedPickupCoords.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 16 }).setHTML(
            `<strong>Pickup:</strong> ${pickupLocation.name}<br/>${pickupLocation.city} (${pickupLocation.pincode})`,
          ),
        )
        .addTo(map);
      bounds.extend([resolvedPickupCoords.lng, resolvedPickupCoords.lat]);
      pointsCount++;
    }

    if (showDrop && resolvedDropCoords) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:26px;height:26px;border-radius:50%;background:#059669;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:11px;';
      el.textContent = 'D';
      new maplibregl.Marker({ element: el })
        .setLngLat([resolvedDropCoords.lng, resolvedDropCoords.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 16 }).setHTML(
            `<strong>Customer:</strong> ${dropLocation.name}<br/>${dropLocation.line1}, ${dropLocation.city}`,
          ),
        )
        .addTo(map);
      bounds.extend([resolvedDropCoords.lng, resolvedDropCoords.lat]);
      pointsCount++;
    }

    if (riderLocation) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:20px;height:20px;border-radius:50%;background:#2563EB;border:3px solid #fff;box-shadow:0 0 0 4px rgba(37,99,235,0.24);';
      riderMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([riderLocation.lng, riderLocation.lat])
        .setPopup(new maplibregl.Popup({ offset: 14 }).setText('Your Location'))
        .addTo(map);
      bounds.extend([riderLocation.lng, riderLocation.lat]);
      pointsCount++;
    }

    if (pointsCount >= 2) {
      map.fitBounds(bounds, { padding: 46, maxZoom: 15, duration: 0 });
    }

    const controller = new AbortController();
    let styleReady = false;

    const applyRouteGeometry = (coordinates: [number, number][], dashed: boolean) => {
      if (!styleReady || !mapRef.current) return;
      const geojson: GeoJSON.Feature<GeoJSON.LineString> = {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates,
        },
      };

      const existing = map.getSource('delivery-route') as maplibreglTypes.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
        if (map.getLayer('delivery-route-line')) {
          map.setPaintProperty('delivery-route-line', 'line-dasharray', dashed ? [2, 2] : [1, 0]);
        }
      } else {
        map.addSource('delivery-route', { type: 'geojson', data: geojson });
        map.addLayer({
          id: 'delivery-route-casing',
          type: 'line',
          source: 'delivery-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#FFFFFF',
            'line-width': 7,
            'line-opacity': 0.9,
          },
        });
        map.addLayer({
          id: 'delivery-route-line',
          type: 'line',
          source: 'delivery-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': routeColor,
            'line-width': 4,
            'line-dasharray': dashed ? [2, 2] : [1, 0],
          },
        });
      }

      const routeBounds = new maplibregl.LngLatBounds();
      for (const pt of coordinates) {
        routeBounds.extend(pt);
      }
      map.fitBounds(routeBounds, { padding: 48, maxZoom: 15, duration: 250 });
    };

    const drawRoute = async () => {
      if (!riderLocation || !activeTarget) {
        setRouteSummary(null);
        return;
      }
      lastRoutedRiderRef.current = { lat: riderLocation.lat, lng: riderLocation.lng };

      const straightCoords: [number, number][] = [
        [riderLocation.lng, riderLocation.lat],
        [activeTarget.lng, activeTarget.lat],
      ];
      applyRouteGeometry(straightCoords, true);

      const road = await fetchRoadRoute(
        { lat: riderLocation.lat, lng: riderLocation.lng },
        activeTarget,
        controller.signal,
      );
      if (controller.signal.aborted || !mapRef.current) return;
      if (road) {
        applyRouteGeometry(road.coordinates, false);
        setRouteSummary({
          distanceKm: road.distanceKm,
          durationMin: road.durationMin,
          isRoadRoute: true,
        });
      } else {
        setRouteSummary(null);
      }
    };

    map.once('load', () => {
      styleReady = true;
      drawRoute();
    });

    mapRef.current = map;

    return () => {
      controller.abort();
      riderMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [
    resolvedPickupCoords?.lat,
    resolvedPickupCoords?.lng,
    pickupLocation.name,
    pickupLocation.city,
    pickupLocation.pincode,
    resolvedDropCoords?.lat,
    resolvedDropCoords?.lng,
    showDrop,
    routeColor,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !riderLocation) return;

    const maplibregl = getMapLibre();
    if (!riderMarkerRef.current && maplibregl) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:20px;height:20px;border-radius:50%;background:#2563EB;border:3px solid #fff;box-shadow:0 0 0 4px rgba(37,99,235,0.24);';
      riderMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([riderLocation.lng, riderLocation.lat])
        .setPopup(new maplibregl.Popup({ offset: 14 }).setText('Your Location'))
        .addTo(map);
    } else if (riderMarkerRef.current) {
      riderMarkerRef.current.setLngLat([riderLocation.lng, riderLocation.lat]);
    }

    if (!activeTarget || !map.isStyleLoaded()) return;

    const movedMeters = lastRoutedRiderRef.current
      ? calculateStopDistanceMeters(
          lastRoutedRiderRef.current.lat,
          lastRoutedRiderRef.current.lng,
          riderLocation.lat,
          riderLocation.lng,
        )
      : null;

    if (lastRoutedRiderRef.current && movedMeters !== null && movedMeters < 150) {
      return;
    }

    lastRoutedRiderRef.current = { lat: riderLocation.lat, lng: riderLocation.lng };
    const controller = new AbortController();
    fetchRoadRoute(
      { lat: riderLocation.lat, lng: riderLocation.lng },
      activeTarget,
      controller.signal,
    ).then((road) => {
      if (controller.signal.aborted || !mapRef.current) return;
      const coords: [number, number][] = road
        ? road.coordinates
        : [
            [riderLocation.lng, riderLocation.lat],
            [activeTarget.lng, activeTarget.lat],
          ];
      const existing = mapRef.current.getSource('delivery-route') as
        | maplibreglTypes.GeoJSONSource
        | undefined;
      if (existing) {
        existing.setData({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        });
      }
      if (road) {
        setRouteSummary({
          distanceKm: road.distanceKm,
          durationMin: road.durationMin,
          isRoadRoute: true,
        });
      }
      if (maplibregl) {
        const b = new maplibregl.LngLatBounds();
        for (const pt of coords) b.extend(pt);
        mapRef.current.fitBounds(b, { padding: 48, maxZoom: 15, duration: 250 });
      }
    });
    return () => controller.abort();
  }, [riderLocation, activeTarget]);

  return (
    <Box>
      <Box
        sx={{
          position: 'relative',
          height,
          borderRadius: 2,
          overflow: 'hidden',
          border: '1px solid #E5E7EB',
        }}
      >
        <Box ref={containerRef} sx={{ width: '100%', height: '100%' }} />
        <Box
          sx={{
            position: 'absolute',
            top: 8,
            left: 8,
            right: 8,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 1,
            pointerEvents: 'none',
          }}
        >
          <Box
            sx={{
              bgcolor: 'rgba(17, 24, 39, 0.86)',
              color: '#FFFFFF',
              px: 1.25,
              py: 0.45,
              borderRadius: 1.5,
              display: 'flex',
              gap: 1.25,
              alignItems: 'center',
            }}
          >
            {!showDrop ? (
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#FDBA74' }}>
                ● Pickup
              </Typography>
            ) : (
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#6EE7B7' }}>
                ● Customer
              </Typography>
            )}
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#93C5FD' }}>
              ● You
            </Typography>
          </Box>

          {routeSummary && (
            <Box
              sx={{
                bgcolor: 'rgba(17, 24, 39, 0.86)',
                color: '#FFFFFF',
                px: 1.25,
                py: 0.45,
                borderRadius: 1.5,
              }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700 }}>
                {routeSummary.distanceKm} km · ~{routeSummary.durationMin} min
              </Typography>
            </Box>
          )}
        </Box>
      </Box>

      <Stack direction="row" spacing={1} sx={{ mt: 1.25 }}>
        {!showDrop ? (
          <Button
            fullWidth
            variant="contained"
            size="medium"
            component="a"
            href={buildGoogleMapsDirectionUrl({
              ...pickupLocation,
              lat: resolvedPickupCoords?.lat ?? pickupLocation.lat,
              lng: resolvedPickupCoords?.lng ?? pickupLocation.lng,
            })}
            target="_blank"
            rel="noopener noreferrer"
            startIcon={<NavigationIcon />}
          >
            {taskType === 'carrier' ? 'Navigate to Pickup' : 'Navigate to Pickup Store'}
          </Button>
        ) : (
          <Button
            fullWidth
            variant="contained"
            size="medium"
            color="success"
            component="a"
            href={buildGoogleMapsDirectionUrl({
              ...dropLocation,
              lat: resolvedDropCoords?.lat ?? dropLocation.lat,
              lng: resolvedDropCoords?.lng ?? dropLocation.lng,
            })}
            target="_blank"
            rel="noopener noreferrer"
            startIcon={<NavigationIcon />}
          >
            {taskType === 'carrier' ? 'Navigate to Receiver' : 'Navigate to Customer'}
          </Button>
        )}
      </Stack>
    </Box>
  );
}
