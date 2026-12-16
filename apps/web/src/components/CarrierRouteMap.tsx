import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Drawer,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
  useTheme,
} from '@mui/material';
import {
  CheckCircle as ConfirmIcon,
  Close as CloseIcon,
  MyLocation as GpsIcon,
  NearMe as DistanceIcon,
  Schedule as EtaIcon,
  Search as SearchIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material';
import type { DeliveryGeoPoint, DeliveryStopLocation } from '@ornate/types';
import {
  getCurrentCoords,
  openDeviceAppSettings,
  openDeviceLocationSettings,
  requestLocationPermissionForMap,
} from '../utils/permissions';

interface CarrierRouteMapProps {
  pickup?: Partial<DeliveryStopLocation> | null;
  drop?: Partial<DeliveryStopLocation> | null;
  riderLocation?: DeliveryGeoPoint | null;
  height?: number | { xs: number; md: number };
}

function getCleanMapStyleUrl(isLight: boolean): string {
  return isLight
    ? 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json'
    : 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
}

function reduceMapLabelClutter(map: maplibregl.Map): void {
  try {
    const layers = map.getStyle()?.layers;
    if (!layers) return;
    for (const layer of layers) {
      if (/^(poi|housenumber|roadname_|watername_lake_pois)/i.test(layer.id)) {
        map.setLayoutProperty(layer.id, 'visibility', 'none');
      }
    }
  } catch {
    // ignore style inspection errors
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
      durationMin: Math.max(5, Math.round((route.duration || 0) / 60)),
    };
  } catch {
    return null;
  }
}

export default function CarrierRouteMap({
  pickup,
  drop,
  riderLocation,
  height = { xs: 200, md: 280 },
}: CarrierRouteMapProps) {
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapInstanceVersion, setMapInstanceVersion] = useState(0);
  const [routeMeta, setRouteMeta] = useState<{ distanceKm: number; durationMin: number } | null>(
    null,
  );

  const hasPickup = typeof pickup?.lat === 'number' && typeof pickup?.lng === 'number';
  const hasDrop = typeof drop?.lat === 'number' && typeof drop?.lng === 'number';
  const hasRider =
    typeof riderLocation?.lat === 'number' && typeof riderLocation?.lng === 'number';

  useEffect(() => {
    if (!containerRef.current) return;

    const initialCenter: [number, number] = hasPickup
      ? [pickup!.lng!, pickup!.lat!]
      : hasDrop
        ? [drop!.lng!, drop!.lat!]
        : [77.5946, 12.9716];

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getCleanMapStyleUrl(isLight),
      center: initialCenter,
      zoom: 12,
      attributionControl: false,
    });

    map.on('styledata', () => {
      reduceMapLabelClutter(map);
    });
    map.once('load', () => {
      reduceMapLabelClutter(map);
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    mapRef.current = map;
    setMapInstanceVersion((v) => v + 1);

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [isLight]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const bounds = new maplibregl.LngLatBounds();
    let pointsCount = 0;

    if (hasPickup) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:18px;height:18px;border-radius:50%;background:#FF7900;border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.35);';
      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([pickup!.lng!, pickup!.lat!])
        .setPopup(new maplibregl.Popup({ offset: 12 }).setText(`Pickup: ${pickup?.line1 || 'Sender'}`))
        .addTo(map);
      markersRef.current.push(marker);
      bounds.extend([pickup!.lng!, pickup!.lat!]);
      pointsCount++;
    }

    if (hasDrop) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:18px;height:18px;border-radius:50%;background:#172B30;border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.35);';
      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([drop!.lng!, drop!.lat!])
        .setPopup(new maplibregl.Popup({ offset: 12 }).setText(`Drop: ${drop?.line1 || 'Receiver'}`))
        .addTo(map);
      markersRef.current.push(marker);
      bounds.extend([drop!.lng!, drop!.lat!]);
      pointsCount++;
    }

    if (hasRider) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:22px;height:22px;border-radius:50%;background:#10B981;border:3px solid #FFFFFF;box-shadow:0 0 0 4px rgba(16,185,129,0.28);';
      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([riderLocation!.lng, riderLocation!.lat])
        .setPopup(new maplibregl.Popup({ offset: 12 }).setText('Carrier Rider'))
        .addTo(map);
      markersRef.current.push(marker);
      bounds.extend([riderLocation!.lng, riderLocation!.lat]);
      pointsCount++;
    }

    const controller = new AbortController();

    const drawRoute = async () => {
      if (!hasPickup || !hasDrop) {
        setRouteMeta(null);
        if (map.isStyleLoaded() && map.getLayer('carrier-route-line')) {
          map.removeLayer('carrier-route-line');
        }
        if (map.isStyleLoaded() && map.getLayer('carrier-route-casing')) {
          map.removeLayer('carrier-route-casing');
        }
        if (map.isStyleLoaded() && map.getSource('carrier-route')) {
          map.removeSource('carrier-route');
        }
        if (pointsCount === 1) {
          const only = hasPickup ? [pickup!.lng!, pickup!.lat!] : [drop!.lng!, drop!.lat!];
          map.flyTo({ center: only as [number, number], zoom: 14, duration: 500 });
        }
        return;
      }

      const route = await fetchRoadRoute(
        { lat: pickup!.lat!, lng: pickup!.lng! },
        { lat: drop!.lat!, lng: drop!.lng! },
        controller.signal,
      );
      if (controller.signal.aborted) return;

      const coords: [number, number][] = route?.coordinates?.length
        ? route.coordinates
        : [
            [pickup!.lng!, pickup!.lat!],
            [drop!.lng!, drop!.lat!],
          ];
      if (route) {
        setRouteMeta({ distanceKm: route.distanceKm, durationMin: route.durationMin });
      }

      const applySource = () => {
        reduceMapLabelClutter(map);
        const geojson: GeoJSON.Feature<GeoJSON.LineString> = {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        };
        const existing = map.getSource('carrier-route') as maplibregl.GeoJSONSource | undefined;
        if (existing) {
          existing.setData(geojson);
        } else {
          map.addSource('carrier-route', { type: 'geojson', data: geojson });
          map.addLayer({
            id: 'carrier-route-casing',
            type: 'line',
            source: 'carrier-route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': isLight ? '#FFFFFF' : '#0F172A',
              'line-width': 10,
              'line-opacity': 0.98,
            },
          });
          map.addLayer({
            id: 'carrier-route-line',
            type: 'line',
            source: 'carrier-route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#FF7900',
              'line-width': 6,
              'line-opacity': 1,
            },
          });
        }
        coords.forEach((pt) => bounds.extend(pt));
        map.fitBounds(bounds, {
          padding: { top: 58, right: 58, bottom: 76, left: 56 },
          maxZoom: 15,
          duration: 500,
        });
      };

      if (map.isStyleLoaded()) {
        applySource();
      } else {
        map.once('load', applySource);
      }
    };

    void drawRoute();

    return () => controller.abort();
  }, [
    mapInstanceVersion,
    hasPickup,
    hasDrop,
    hasRider,
    pickup?.lat,
    pickup?.lng,
    pickup?.line1,
    drop?.lat,
    drop?.lng,
    drop?.line1,
    riderLocation?.lat,
    riderLocation?.lng,
  ]);

  return (
    <Box
      sx={{
        position: 'relative',
        width: '100%',
        height,
        borderRadius: 1.5,
        overflow: 'hidden',
        border: `1px solid ${isLight ? '#E5E7EB' : '#1E293B'}`,
        bgcolor: isLight ? '#F5F6F7' : '#0F172A',
      }}
    >
      <Box ref={containerRef} sx={{ width: '100%', height: '100%' }} />

      {!hasPickup && !hasDrop && (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            bgcolor: isLight ? 'rgba(255,255,255,0.68)' : 'rgba(11,15,25,0.68)',
            px: 2,
            textAlign: 'center',
          }}
        >
          <Typography variant="caption" sx={{ fontWeight: 700, color: isLight ? '#172B30' : '#E2E8F0' }}>
            Enter pickup &amp; drop locations or pin on map to preview live road route
          </Typography>
        </Box>
      )}

      {routeMeta && (
        <Stack
          direction="row"
          spacing={0.75}
          sx={{
            position: 'absolute',
            top: 10,
            left: 10,
            zIndex: 4,
          }}
        >
          <Chip
            size="small"
            icon={<DistanceIcon sx={{ fontSize: '14px !important', color: '#FF7900 !important' }} />}
            label={`${routeMeta.distanceKm} km`}
            sx={{
              bgcolor: isLight ? 'rgba(255,255,255,0.96)' : 'rgba(17,24,39,0.94)',
              color: isLight ? '#172B30' : '#F8FAFC',
              fontWeight: 800,
              fontSize: '0.73rem',
              border: `1px solid ${isLight ? '#E5E7EB' : '#334155'}`,
            }}
          />
          <Chip
            size="small"
            icon={<EtaIcon sx={{ fontSize: '14px !important', color: '#10B981 !important' }} />}
            label={`~${routeMeta.durationMin} min`}
            sx={{
              bgcolor: isLight ? 'rgba(255,255,255,0.96)' : 'rgba(17,24,39,0.94)',
              color: isLight ? '#172B30' : '#F8FAFC',
              fontWeight: 800,
              fontSize: '0.73rem',
              border: `1px solid ${isLight ? '#E5E7EB' : '#334155'}`,
            }}
          />
        </Stack>
      )}
    </Box>
  );
}

export interface PickedMapAddress {
  lat: number;
  lng: number;
  line1?: string;
  city?: string;
  state?: string;
  pincode?: string;
  formattedAddress?: string;
}

export function CarrierMapPinDialog({
  open,
  title,
  initialLat = 12.9716,
  initialLng = 77.5946,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  initialLat?: number;
  initialLng?: number;
  onClose: () => void;
  onConfirm: (picked: PickedMapAddress) => void;
}) {
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [permState, setPermState] = useState<{
    message: string;
    gpsHardwareOff?: boolean;
    permanentlyDenied?: boolean;
  } | null>(null);
  const [awaitingSettings, setAwaitingSettings] = useState(false);
  const [picked, setPicked] = useState<PickedMapAddress>({
    lat: initialLat,
    lng: initialLng,
  });

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          display_name?: string;
          address?: Record<string, string>;
        };
        const a = data.address || {};
        setPicked({
          lat,
          lng,
          formattedAddress: data.display_name || '',
          line1: [a.house_number, a.road || a.suburb || a.neighbourhood || a.residential]
            .filter(Boolean)
            .join(', '),
          city: a.city || a.town || a.village || a.suburb || a.state_district || '',
          state: a.state || '',
          pincode: a.postcode || '',
        });
        return;
      }
    } catch {
      // ignore
    }
    setPicked({ lat, lng });
  };

  useEffect(() => {
    if (!open) return;
    setPicked({ lat: initialLat, lng: initialLng });
    const timer = window.setTimeout(() => {
      if (!containerRef.current) return;
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: getCleanMapStyleUrl(isLight),
        center: [initialLng, initialLat],
        zoom: 14,
        attributionControl: false,
      });

      const marker = new maplibregl.Marker({ draggable: true, color: '#FF7900' })
        .setLngLat([initialLng, initialLat])
        .addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLngLat();
        void reverseGeocode(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      });

      map.on('click', (e) => {
        const lat = Number(e.lngLat.lat.toFixed(6));
        const lng = Number(e.lngLat.lng.toFixed(6));
        marker.setLngLat([lng, lat]);
        void reverseGeocode(lat, lng);
      });

      mapRef.current = map;
      markerRef.current = marker;
      map.on('styledata', () => {
        reduceMapLabelClutter(map);
      });
      map.once('load', () => {
        reduceMapLabelClutter(map);
        map.resize();
      });
      window.setTimeout(() => map.resize(), 260);
      void reverseGeocode(initialLat, initialLng);
      void ensureMapLocationAndCenter(false);
    }, 120);

    return () => {
      window.clearTimeout(timer);
      markerRef.current?.remove();
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [open, initialLat, initialLng]);

  const ensureMapLocationAndCenter = async (centerOnCurrentGps: boolean) => {
    const res = await requestLocationPermissionForMap();
    if (!res.granted) {
      setPermState({
        message: res.message || 'Allow location access to use your live position on the map.',
        permanentlyDenied: res.permanentlyDenied,
      });
      return false;
    }
    if (res.gpsHardwareOff) {
      setPermState({
        message: res.message || 'Device GPS is turned off. Turn on Location Services.',
        gpsHardwareOff: true,
      });
      return false;
    }
    setPermState(null);
    if (centerOnCurrentGps) {
      const coords = await getCurrentCoords();
      if (coords) {
        markerRef.current?.setLngLat([coords.lng, coords.lat]);
        mapRef.current?.flyTo({ center: [coords.lng, coords.lat], zoom: 16 });
        await reverseGeocode(coords.lat, coords.lng);
      }
    }
    return true;
  };

  // Re-check automatically after returning from Android App/Location Settings
  useEffect(() => {
    if (!open || !awaitingSettings) return;
    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      setAwaitingSettings(false);
      void ensureMapLocationAndCenter(true);
    };
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [open, awaitingSettings]);

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(searchQuery)}`,
      );
      if (resp.ok) {
        const rows = (await resp.json()) as Array<{ lat?: string; lon?: string }>;
        if (rows[0]?.lat && rows[0]?.lon) {
          const lat = Number(parseFloat(rows[0].lat).toFixed(6));
          const lng = Number(parseFloat(rows[0].lon).toFixed(6));
          markerRef.current?.setLngLat([lng, lat]);
          mapRef.current?.flyTo({ center: [lng, lat], zoom: 15 });
          await reverseGeocode(lat, lng);
        }
      }
    } finally {
      setSearching(false);
    }
  };

  const handleLocateMe = async () => {
    setLocating(true);
    try {
      const ok = await ensureMapLocationAndCenter(true);
      if (!ok) {
        return;
      }
    } finally {
      setLocating(false);
    }
  };

  const borderHairline = isLight ? '#E5E7EB' : '#1E293B';
  const surfaceBg = isLight ? '#FFFFFF' : '#111827';

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      transitionDuration={{ enter: 280, exit: 200 }}
      PaperProps={{
        sx: {
          borderTopLeftRadius: '18px',
          borderTopRightRadius: '18px',
          maxWidth: { xs: '100%', md: 680 },
          mx: { xs: 0, md: 'auto' },
          maxHeight: '92vh',
          bgcolor: surfaceBg,
          borderTop: `1px solid ${borderHairline}`,
          boxShadow: '0 -12px 36px rgba(15, 23, 42, 0.22)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        },
      }}
    >
      {/* Top Drag Pill & Header */}
      <Box sx={{ pt: 1, pb: 1.25, px: 2, borderBottom: `1px solid ${borderHairline}` }}>
        <Box
          sx={{
            width: 38,
            height: 4,
            borderRadius: 999,
            bgcolor: isLight ? '#CBD5E1' : '#334155',
            mx: 'auto',
            mb: 1,
          }}
        />
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Typography sx={{ fontWeight: 800, fontSize: '1rem' }}>{title}</Typography>
          <IconButton size="small" onClick={onClose} aria-label="Close map picker">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
      </Box>

      {/* Body: Search + Larger Map + Address Preview */}
      <Box sx={{ p: 2, overflowY: 'auto', flex: 1 }}>
        <Stack spacing={1.5}>
          {permState && (
            <Alert
              severity="warning"
              sx={{ borderRadius: '8px', alignItems: 'center' }}
              action={
                <Stack direction="row" spacing={0.75}>
                  <Button
                    size="small"
                    variant="contained"
                    onClick={() => void ensureMapLocationAndCenter(true)}
                    sx={{ fontWeight: 700, fontSize: '0.72rem', py: 0.35, px: 1 }}
                  >
                    Allow
                  </Button>
                  {(permState.permanentlyDenied || permState.gpsHardwareOff) && (
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<SettingsIcon sx={{ fontSize: 14 }} />}
                      onClick={() => {
                        setAwaitingSettings(true);
                        if (permState.gpsHardwareOff) {
                          void openDeviceLocationSettings();
                        } else {
                          void openDeviceAppSettings();
                        }
                      }}
                      sx={{ fontWeight: 700, fontSize: '0.72rem', py: 0.35, px: 1 }}
                    >
                      Settings
                    </Button>
                  )}
                </Stack>
              }
            >
              <Typography variant="caption" sx={{ fontWeight: 600 }}>
                {permState.message}
              </Typography>
            </Alert>
          )}
          <Stack direction="row" spacing={1}>
            <TextField
              fullWidth
              size="small"
              placeholder="Search area, landmark or pincode..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSearch();
                }
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
            />
            <Button variant="outlined" onClick={() => void handleSearch()} disabled={searching}>
              {searching ? <CircularProgress size={16} /> : 'Find'}
            </Button>
            <Button
              variant="outlined"
              onClick={handleLocateMe}
              disabled={locating}
              sx={{ minWidth: 44, px: 1 }}
              title="Use my GPS"
            >
              {locating ? <CircularProgress size={16} /> : <GpsIcon fontSize="small" />}
            </Button>
          </Stack>

          <Box
            ref={containerRef}
            sx={{
              width: '100%',
              height: { xs: '50vh', sm: 420 },
              minHeight: 360,
              borderRadius: '10px',
              overflow: 'hidden',
              border: `1px solid ${borderHairline}`,
            }}
          />

          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, lineHeight: 1.4 }}>
            {picked.formattedAddress || `Coordinates: ${picked.lat}, ${picked.lng} — tap or drag pin`}
          </Typography>
        </Stack>
      </Box>

      {/* Bottom Action Bar */}
      <Stack
        direction="row"
        spacing={1.25}
        justifyContent="flex-end"
        sx={{
          px: 2,
          pt: 1.25,
          pb: 'calc(14px + env(safe-area-inset-bottom, 0px))',
          borderTop: `1px solid ${borderHairline}`,
          bgcolor: surfaceBg,
        }}
      >
        <Button onClick={onClose} color="inherit" sx={{ fontWeight: 700 }}>
          Cancel
        </Button>
        <Button
          variant="contained"
          startIcon={<ConfirmIcon />}
          onClick={() => {
            onConfirm(picked);
            onClose();
          }}
          sx={{ flex: { xs: 1, sm: 'none' }, px: 3, fontWeight: 800 }}
        >
          Use This Pin
        </Button>
      </Stack>
    </Drawer>
  );
}
