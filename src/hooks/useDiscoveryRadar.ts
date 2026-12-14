import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '../services/apiClient.ts';
import {
  defaultDiscoveryService,
  type DiscoveryServicePort,
  type VenueDetailPayload,
} from '../services/discoveryService.ts';
import type { PublicDiscoveryVenue } from '../types.ts';

export const FAVORITES_STORAGE_KEY = 'restia_comer_favorites';

export const CUISINE_FILTERS = [
  'Todos',
  'Parrilla',
  'Café & Pastelería',
  'Hamburguesería',
  'Pizzería',
  'Bar & Cervecería',
  'Pastas & Bistró',
  'Sushi & Asiática',
  'Restaurante',
];

export const RADIUS_OPTIONS = [
  { label: '1 km', value: 1 },
  { label: '3 km', value: 3 },
  { label: '5 km', value: 5 },
  { label: '10 km', value: 10 },
  { label: 'Todos', value: 0 },
];

export type FeedMode = 'feed' | 'nearby' | 'offers' | 'favorites';

export interface Coords {
  lat: number;
  lng: number;
}

export interface QuickBookTarget {
  slug: string;
  restaurantName: string;
  branchId: number;
  branchName: string;
  address: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  flashHeadline?: string;
  availableTablesCount: number;
}

export interface UseDiscoveryRadarOptions {
  discoveryService?: DiscoveryServicePort;
  enabled?: boolean;
  defaultCustomerName?: string;
  onUnauthorized?: () => void;
}

export function getVenueCoverImage(venue: { coverImageUrl: string; cuisineTag: string }): string {
  if (venue.coverImageUrl && venue.coverImageUrl.trim()) {
    return venue.coverImageUrl;
  }
  const tag = (venue.cuisineTag || '').toLowerCase();
  if (tag.includes('parrilla') || tag.includes('carne') || tag.includes('asador')) {
    return '/src/assets/images/comer_card_parrilla_1795890274706.jpg';
  }
  if (tag.includes('café') || tag.includes('cafe') || tag.includes('pasteler') || tag.includes('helad')) {
    return '/src/assets/images/comer_card_cafe_1795890274718.jpg';
  }
  if (tag.includes('hamburg') || tag.includes('bar') || tag.includes('cervez') || tag.includes('pizz')) {
    return '/src/assets/images/comer_card_burger_1795890275330.jpg';
  }
  return '/src/assets/images/hero_restaurant_dining_1795403950356.jpg';
}

export function buildGoogleMapsDirectionsUrl(
  venue: {
    latitude: number | null;
    longitude: number | null;
    address: string;
    city: string;
    restaurantName?: string;
  },
  userCoords: Coords | null,
): string {
  const destination =
    typeof venue.latitude === 'number' && typeof venue.longitude === 'number'
      ? `${venue.latitude},${venue.longitude}`
      : [venue.restaurantName, venue.address, venue.city].filter(Boolean).join(', ');
  const params = new URLSearchParams({
    api: '1',
    destination,
    travelmode: 'walking',
  });
  if (userCoords) {
    params.set('origin', `${userCoords.lat},${userCoords.lng}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function useDiscoveryRadar(options: UseDiscoveryRadarOptions | DiscoveryServicePort = {}) {
  const normalizedOpts: UseDiscoveryRadarOptions =
    'listVenues' in options ? { discoveryService: options } : options;

  const discoveryService = normalizedOpts.discoveryService ?? defaultDiscoveryService;
  const enabled = normalizedOpts.enabled ?? true;
  const defaultCustomerName = normalizedOpts.defaultCustomerName ?? '';
  const onUnauthorized = normalizedOpts.onUnauthorized;

  const [venues, setVenues] = useState<PublicDiscoveryVenue[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [feedMode, setFeedMode] = useState<FeedMode>('feed');
  const [searchQuery, setSearchQuery] = useState('');
  const [cuisineFilter, setCuisineFilter] = useState('Todos');
  const [radiusKm, setRadiusKm] = useState<number>(5);
  const [onlyAvailableTables, setOnlyAvailableTables] = useState(false);
  const [showMap, setShowMap] = useState(false);

  const [userCoords, setUserCoords] = useState<Coords | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);

  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<VenueDetailPayload | null>(null);

  const [quickBookTarget, setQuickBookTarget] = useState<QuickBookTarget | null>(null);
  const [quickBookName, setQuickBookName] = useState(defaultCustomerName);
  const [quickBookPhone, setQuickBookPhone] = useState('');
  const [quickBookPartySize, setQuickBookPartySize] = useState(2);
  const [quickBookSubmitting, setQuickBookSubmitting] = useState(false);
  const [quickBookError, setQuickBookError] = useState<string | null>(null);
  const [quickBookResult, setQuickBookResult] = useState<{
    tableCode: string;
    reservedFor: string;
  } | null>(null);

  useEffect(() => {
    if (!enabled) {
      setVenues([]);
      setLoading(false);
      setErrorMsg(null);
      setGeoNotice(null);
      setSelectedBranchId(null);
      setDetailModalOpen(false);
      setDetailData(null);
      setQuickBookTarget(null);
      setQuickBookResult(null);
      setFeedMode('feed');
    }
  }, [enabled]);

  useEffect(() => {
    if (defaultCustomerName && !quickBookName.trim()) {
      setQuickBookName(defaultCustomerName);
    }
  }, [defaultCustomerName, quickBookName]);

  const handleAuthErrorIf401 = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiClientError && err.status === 401) {
        onUnauthorized?.();
        return true;
      }
      return false;
    },
    [onUnauthorized],
  );

  const fetchVenues = useCallback(
    async (opts?: { coords?: Coords | null; geoOnly?: boolean }) => {
      if (!enabled) {
        setVenues([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const activeCoords = opts && opts.coords !== undefined ? opts.coords : userCoords;
        const activeGeoOnly =
          opts && opts.geoOnly !== undefined ? opts.geoOnly : feedMode === 'nearby';

        const loaded = await discoveryService.listVenues({
          lat: activeCoords?.lat,
          lng: activeCoords?.lng,
          radiusKm,
          geoOnly: activeGeoOnly,
          onlyOffers: feedMode === 'offers',
          onlyAvailableTables,
          q: searchQuery,
          cuisine: cuisineFilter,
        });
        setVenues(loaded);
        setSelectedBranchId((prev) =>
          prev && loaded.some((v) => v.branchId === prev) ? prev : loaded[0]?.branchId || null,
        );
      } catch (err) {
        if (handleAuthErrorIf401(err)) return;
        setErrorMsg(err instanceof Error ? err.message : 'Error cargando restaurantes.');
      } finally {
        setLoading(false);
      }
    },
    [
      enabled,
      discoveryService,
      userCoords,
      feedMode,
      radiusKm,
      onlyAvailableTables,
      searchQuery,
      cuisineFilter,
      handleAuthErrorIf401,
    ],
  );

  useEffect(() => {
    if (!enabled) return;
    void fetchVenues();
  }, [enabled, fetchVenues]);

  const handleQuieroComerClick = useCallback(() => {
    if (!enabled) return;
    setGeoNotice(null);
    if (!('geolocation' in navigator)) {
      setGeoNotice(
        'Tu navegador no permite geolocalización automática. Mostrando todos los locales abiertos.',
      );
      setFeedMode('feed');
      return;
    }

    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextCoords = {
          lat: Math.round(pos.coords.latitude * 1_000_000) / 1_000_000,
          lng: Math.round(pos.coords.longitude * 1_000_000) / 1_000_000,
        };
        setUserCoords(nextCoords);
        setFeedMode('nearby');
        setGeoLoading(false);
        setGeoNotice('Ubicación detectada: ordenamos los locales abiertos más cercanos con sus ofertas.');
        void fetchVenues({ coords: nextCoords, geoOnly: true });
      },
      (geoErr) => {
        setGeoLoading(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGeoNotice(
            'Necesitamos permiso de ubicación para medir distancias. Podés habilitarlo en el navegador o explorar el Feed general.',
          );
        } else {
          setGeoNotice(
            'No pudimos obtener tu GPS en este instante. Mostramos igualmente los locales abiertos.',
          );
        }
        setFeedMode('feed');
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60_000 },
    );
  }, [enabled, fetchVenues]);

  const handleOpenVenueDetail = useCallback(
    async (venue: PublicDiscoveryVenue) => {
      if (!enabled) return;
      setDetailModalOpen(true);
      setDetailLoading(true);
      setDetailError(null);
      setDetailData(null);
      try {
        const data = await discoveryService.getVenueDetail(venue.slug, venue.branchId);
        setDetailData(data);
      } catch (err) {
        if (handleAuthErrorIf401(err)) {
          setDetailModalOpen(false);
          return;
        }
        setDetailError(err instanceof Error ? err.message : 'Error cargando carta.');
      } finally {
        setDetailLoading(false);
      }
    },
    [enabled, discoveryService, handleAuthErrorIf401],
  );

  const handleOpenQuickBooking = useCallback(
    (target: QuickBookTarget) => {
      if (!enabled) return;
      setQuickBookTarget(target);
      setQuickBookError(null);
      setQuickBookResult(null);
      setQuickBookPartySize(2);
      if (defaultCustomerName && !quickBookName.trim()) {
        setQuickBookName(defaultCustomerName);
      }
    },
    [enabled, defaultCustomerName, quickBookName],
  );

  const handleSubmitQuickBooking = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!enabled || !quickBookTarget) return;
      setQuickBookError(null);
      setQuickBookSubmitting(true);
      try {
        const arriveAt = new Date(Date.now() + 15 * 60_000).toISOString();
        const data = await discoveryService.createQuickBooking(quickBookTarget.slug, {
          branchId: quickBookTarget.branchId,
          customerName: quickBookName.trim(),
          customerPhone: quickBookPhone.trim(),
          partySize: quickBookPartySize,
          reservedFor: arriveAt,
          notes: quickBookTarget.flashHeadline
            ? `Reserva en 1 clic · Flash Happy Hour (${quickBookTarget.flashHeadline})`
            : 'Reserva en 1 clic desde SIBERICA Go (Voy ahora)',
        });
        setQuickBookResult({
          tableCode: data.reservation?.tableCode || data.table?.code || 'Asignada',
          reservedFor: data.reservation?.reservedFor || arriveAt,
        });
        void fetchVenues();
      } catch (err) {
        if (handleAuthErrorIf401(err)) {
          setQuickBookTarget(null);
          return;
        }
        setQuickBookError(err instanceof Error ? err.message : 'Error confirmando mesa.');
      } finally {
        setQuickBookSubmitting(false);
      }
    },
    [
      enabled,
      discoveryService,
      quickBookTarget,
      quickBookName,
      quickBookPhone,
      quickBookPartySize,
      fetchVenues,
      handleAuthErrorIf401,
    ],
  );

  const displayedVenues = venues;

  const mappedVenues = useMemo(
    () =>
      displayedVenues.filter(
        (v) => typeof v.latitude === 'number' && typeof v.longitude === 'number',
      ),
    [displayedVenues],
  );

  const selectedVenue = useMemo(
    () => displayedVenues.find((v) => v.branchId === selectedBranchId) || null,
    [displayedVenues, selectedBranchId],
  );

  const mapCenter = useMemo<Coords>(() => {
    if (
      selectedVenue &&
      typeof selectedVenue.latitude === 'number' &&
      typeof selectedVenue.longitude === 'number'
    ) {
      return { lat: selectedVenue.latitude, lng: selectedVenue.longitude };
    }
    if (userCoords) return userCoords;
    if (mappedVenues[0] && mappedVenues[0].latitude != null && mappedVenues[0].longitude != null) {
      return { lat: mappedVenues[0].latitude, lng: mappedVenues[0].longitude };
    }
    return { lat: -34.603722, lng: -58.381592 };
  }, [selectedVenue, userCoords, mappedVenues]);

  const totalActiveOffersCount = useMemo(
    () => venues.reduce((sum, v) => sum + v.activeOffers.length, 0),
    [venues],
  );

  return {
    venues,
    displayedVenues,
    mappedVenues,
    selectedVenue,
    mapCenter,
    totalActiveOffersCount,
    loading,
    errorMsg,
    feedMode,
    setFeedMode,
    searchQuery,
    setSearchQuery,
    cuisineFilter,
    setCuisineFilter,
    radiusKm,
    setRadiusKm,
    onlyAvailableTables,
    setOnlyAvailableTables,
    showMap,
    setShowMap,
    userCoords,
    geoLoading,
    geoNotice,
    setGeoNotice,
    selectedBranchId,
    setSelectedBranchId,
    detailModalOpen,
    setDetailModalOpen,
    detailLoading,
    detailError,
    detailData,
    quickBookTarget,
    setQuickBookTarget,
    quickBookName,
    setQuickBookName,
    quickBookPhone,
    setQuickBookPhone,
    quickBookPartySize,
    setQuickBookPartySize,
    quickBookSubmitting,
    quickBookError,
    quickBookResult,
    fetchVenues,
    handleQuieroComerClick,
    handleOpenVenueDetail,
    handleOpenQuickBooking,
    handleSubmitQuickBooking,
  };
}
