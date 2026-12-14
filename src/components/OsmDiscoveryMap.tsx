import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { formatDistanceLabelLike } from '../utils/geoFormat.ts';
import type { PublicDiscoveryVenue } from '../types.ts';

interface Coords {
  lat: number;
  lng: number;
}

function createPinIcon(color: string, sizePx: number, innerRing = false): L.DivIcon {
  const border = innerRing ? '3px solid #FFFFFF' : '2.5px solid #FFFFFF';
  const html = `<div style="width:${sizePx}px;height:${sizePx}px;border-radius:9999px;background:${color};border:${border};box-shadow:0 4px 12px rgba(6,27,54,0.38);display:flex;align-items:center;justify-content:center;"><div style="width:${Math.max(5, Math.round(sizePx * 0.3))}px;height:${Math.max(5, Math.round(sizePx * 0.3))}px;border-radius:9999px;background:#FFFFFF;"></div></div>`;
  return L.divIcon({
    html,
    className: 'siberica-osm-pin',
    iconSize: [sizePx, sizePx],
    iconAnchor: [sizePx / 2, sizePx / 2],
    popupAnchor: [0, -(sizePx / 2 + 2)],
  });
}

function buildDirectionsUrl(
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

function buildVenuePopupDom(
  venue: PublicDiscoveryVenue,
  userCoords: Coords | null,
  onOpenMenu: (venue: PublicDiscoveryVenue) => void,
): HTMLElement {
  const root = document.createElement('div');
  root.style.minWidth = '210px';
  root.style.maxWidth = '250px';
  root.style.fontFamily = '"Plus Jakarta Sans", system-ui, sans-serif';
  root.style.color = '#061B36';

  const cuisine = document.createElement('p');
  cuisine.textContent = venue.cuisineTag || 'Restaurante';
  cuisine.style.margin = '0 0 2px';
  cuisine.style.fontSize = '11px';
  cuisine.style.fontWeight = '700';
  cuisine.style.textTransform = 'uppercase';
  cuisine.style.letterSpacing = '0.04em';
  cuisine.style.color = '#0066E6';
  root.appendChild(cuisine);

  const title = document.createElement('h4');
  title.textContent = venue.restaurantName;
  title.style.margin = '0 0 2px';
  title.style.fontSize = '14px';
  title.style.fontWeight = '800';
  title.style.lineHeight = '1.2';
  root.appendChild(title);

  const addr = document.createElement('p');
  addr.textContent = venue.address || venue.city;
  addr.style.margin = '0 0 6px';
  addr.style.fontSize = '12px';
  addr.style.color = '#475569';
  root.appendChild(addr);

  const statusLine = document.createElement('p');
  const distText =
    venue.distanceKm !== null ? ` · a ${formatDistanceLabelLike(venue.distanceKm)}` : '';
  statusLine.textContent =
    (venue.availableTablesCount > 0
      ? `${venue.availableTablesCount} mesas libres`
      : 'Local abierto') + distText;
  statusLine.style.margin = '0 0 8px';
  statusLine.style.fontSize = '12px';
  statusLine.style.fontWeight = '600';
  statusLine.style.color = '#1E293B';
  root.appendChild(statusLine);

  if (venue.flashHappyHour?.active) {
    const flash = document.createElement('p');
    flash.textContent = `FLASH: ${venue.flashHappyHour.headline}`;
    flash.style.margin = '0 0 8px';
    flash.style.padding = '5px 8px';
    flash.style.borderRadius = '6px';
    flash.style.background = '#FEF3C7';
    flash.style.border = '1px solid #F59E0B';
    flash.style.fontSize = '11px';
    flash.style.fontWeight = '800';
    flash.style.color = '#92400E';
    root.appendChild(flash);
  } else if (venue.activeOffers[0]) {
    const offer = document.createElement('p');
    offer.textContent = venue.activeOffers[0].label;
    offer.style.margin = '0 0 8px';
    offer.style.padding = '4px 8px';
    offer.style.borderRadius = '6px';
    offer.style.background = '#FFFBEB';
    offer.style.border = '1px solid #FDE68A';
    offer.style.fontSize = '11px';
    offer.style.fontWeight = '700';
    offer.style.color = '#78350F';
    root.appendChild(offer);
  }

  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.gap = '6px';

  const mapsLink = document.createElement('a');
  mapsLink.href = buildDirectionsUrl(venue, userCoords);
  mapsLink.target = '_blank';
  mapsLink.rel = 'noopener noreferrer';
  mapsLink.textContent = 'Cómo llegar';
  mapsLink.style.flex = '1';
  mapsLink.style.textAlign = 'center';
  mapsLink.style.padding = '7px 8px';
  mapsLink.style.borderRadius = '8px';
  mapsLink.style.background = '#061B36';
  mapsLink.style.color = '#FFFFFF';
  mapsLink.style.fontSize = '11.5px';
  mapsLink.style.fontWeight = '700';
  mapsLink.style.textDecoration = 'none';
  actions.appendChild(mapsLink);

  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.textContent = 'Ver Carta';
  menuBtn.style.flex = '1';
  menuBtn.style.padding = '7px 8px';
  menuBtn.style.borderRadius = '8px';
  menuBtn.style.border = '1px solid #CBD5E1';
  menuBtn.style.background = '#FFFFFF';
  menuBtn.style.color = '#061B36';
  menuBtn.style.fontSize = '11.5px';
  menuBtn.style.fontWeight = '700';
  menuBtn.style.cursor = 'pointer';
  menuBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onOpenMenu(venue);
  });
  actions.appendChild(menuBtn);

  root.appendChild(actions);
  return root;
}

export function OsmDiscoveryMap({
  venues,
  userCoords,
  center,
  selectedBranchId,
  onSelectVenue,
  onOpenVenueMenu,
}: {
  venues: PublicDiscoveryVenue[];
  userCoords: Coords | null;
  center: Coords;
  selectedBranchId: number | null;
  onSelectVenue: (branchId: number | null) => void;
  onOpenVenueMenu: (venue: PublicDiscoveryVenue) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [center.lat, center.lng],
      zoom: userCoords ? 14 : 12,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([center.lat, center.lng], userCoords ? 14 : map.getZoom(), { animate: true });
  }, [center.lat, center.lng, userCoords]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (userCoords) {
      const userMarker = L.marker([userCoords.lat, userCoords.lng], {
        icon: createPinIcon('#0066E6', 20, true),
        title: 'Tu ubicación actual',
      });
      userMarker.bindTooltip('Tu ubicación', { direction: 'top' });
      userMarker.addTo(group);
    }

    for (const venue of venues) {
      if (typeof venue.latitude !== 'number' || typeof venue.longitude !== 'number') continue;
      const isSelected = selectedBranchId === venue.branchId;
      const hasOffer = venue.activeOffers.length > 0;
      const color = isSelected ? '#061B36' : hasOffer ? '#D97706' : '#0066E6';
      const marker = L.marker([venue.latitude, venue.longitude], {
        icon: createPinIcon(color, isSelected ? 28 : 22),
        title: `${venue.restaurantName} · ${venue.branchName}`,
      });
      const popupDom = buildVenuePopupDom(venue, userCoords, onOpenVenueMenu);
      marker.bindPopup(popupDom, { maxWidth: 265 });
      marker.on('click', () => {
        onSelectVenue(venue.branchId);
      });
      marker.on('popupclose', () => {
        if (selectedBranchId === venue.branchId) {
          onSelectVenue(null);
        }
      });
      marker.addTo(group);
      if (isSelected) {
        marker.openPopup();
      }
    }
  }, [venues, userCoords, selectedBranchId, onSelectVenue, onOpenVenueMenu]);

  return (
    <div
      ref={containerRef}
      className="h-[340px] lg:h-[420px] w-full overflow-hidden rounded-xl border border-[#DCE5F0] z-0"
      aria-label="Mapa interactivo OpenStreetMap de restaurantes abiertos"
    />
  );
}

export function OsmBranchPickerMap({
  lat,
  lng,
  onChangeCoords,
}: {
  lat: number | null;
  lng: number | null;
  onChangeCoords: (nextLat: number, nextLng: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChangeCoords);
  onChangeRef.current = onChangeCoords;

  const effectiveLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : -34.603722;
  const effectiveLng = typeof lng === 'number' && Number.isFinite(lng) ? lng : -58.381592;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [effectiveLat, effectiveLng],
      zoom: typeof lat === 'number' ? 16 : 12,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker([effectiveLat, effectiveLng], {
      draggable: true,
      icon: createPinIcon('#0066E6', 24, true),
    }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onChangeRef.current(
        Math.round(pos.lat * 1_000_000) / 1_000_000,
        Math.round(pos.lng * 1_000_000) / 1_000_000,
      );
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      const nextLat = Math.round(e.latlng.lat * 1_000_000) / 1_000_000;
      const nextLng = Math.round(e.latlng.lng * 1_000_000) / 1_000_000;
      marker.setLatLng([nextLat, nextLng]);
      onChangeRef.current(nextLat, nextLng);
    });

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    if (typeof lat === 'number' && Number.isFinite(lat) && typeof lng === 'number' && Number.isFinite(lng)) {
      marker.setLatLng([lat, lng]);
      map.setView([lat, lng], Math.max(map.getZoom(), 15), { animate: true });
    }
  }, [lat, lng]);

  return (
    <div className="space-y-1">
      <div
        ref={containerRef}
        className="h-44 w-full overflow-hidden rounded-xl border border-slate-300 z-0"
        aria-label="Selector visual de ubicación en OpenStreetMap"
      />
      <p className="text-[11px] text-slate-500">
        Hacé clic en el mapa o arrastrá el pin azul para ajustar el punto exacto sin costo.
      </p>
    </div>
  );
}
