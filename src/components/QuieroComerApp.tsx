import {
  ArrowLeft,
  Bookmark,
  Check,
  Compass,
  Flame,
  LocateFixed,
  LogOut,
  MapPin,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Store,
  Trash2,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDinerSession } from '../hooks/useDinerSession.ts';
import {
  CUISINE_FILTERS,
  RADIUS_OPTIONS,
  useDiscoveryRadar,
} from '../hooks/useDiscoveryRadar.ts';
import {
  formatARS,
  type DinerSavedItemRecord,
  type FlashOfferRecord,
  type PublicDiscoveryVenue,
  type PublicRecommendationPayload,
} from '../types.ts';
import {
  computeClientFlashUnitPricing,
  formatClientFlashBadge,
  formatFlashCountdown,
  getClientRemainingFlashUnits,
  isClientFlashOfferLive,
} from '../utils/flashOffersClient.ts';
import { OsmDiscoveryMap } from './OsmDiscoveryMap.tsx';
import { SibericaLogo } from './SibericaLogo.tsx';
import { DinerQrScannerModal } from './diner/DinerQrScannerModal.tsx';
import { DinerRecommendationModal } from './diner/DinerRecommendationModal.tsx';
import { SibericaGoAuthGate } from './diner/SibericaGoAuthGate.tsx';
import { QuieroComerQuickBookModal } from './discovery/QuieroComerQuickBookModal.tsx';
import { QuieroComerVenueCard } from './discovery/QuieroComerVenueCard.tsx';
import { QuieroComerVenueModal } from './discovery/QuieroComerVenueModal.tsx';

export function QuieroComerApp() {
  const {
    dinerUser,
    savedItems,
    savedDishItems,
    savedBranchIds,
    hydrating,
    authBusy,
    authError,
    googleEnabled,
    clearAuthError,
    forceClearSession,
    login,
    register,
    loginWithGoogle,
    logout,
    saveItem,
    updateSavedNote,
    removeSavedItem,
    resolveQrToken,
    fetchRecommendation,
    findSavedBranchItem,
    findSavedDishItem,
  } = useDinerSession();

  const isAuthenticated = Boolean(dinerUser);

  const {
    venues,
    displayedVenues,
    mappedVenues,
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
  } = useDiscoveryRadar({
    enabled: isAuthenticated,
    defaultCustomerName: dinerUser?.displayName || '',
    onUnauthorized: forceClearSession,
  });

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [savedTypeFilter, setSavedTypeFilter] = useState<'all' | 'restaurant' | 'dish'>('all');

  const [recModalOpen, setRecModalOpen] = useState(false);
  const [recLoading, setRecLoading] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [recData, setRecData] = useState<PublicRecommendationPayload | null>(null);
  const [recSavingBusy, setRecSavingBusy] = useState(false);

  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [savingNoteId, setSavingNoteId] = useState<number | null>(null);
  const [savedNoteFeedbackId, setSavedNoteFeedbackId] = useState<number | null>(null);
  const [copiedShareId, setCopiedShareId] = useState<number | null>(null);

  const pendingShareCode = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('rec')?.trim() || '';
  }, []);

  useEffect(() => {
    setNoteDrafts((prev) => {
      const next = { ...prev };
      for (const item of savedItems) {
        if (next[item.id] === undefined) {
          next[item.id] = item.note || '';
        }
      }
      return next;
    });
  }, [savedItems]);

  // Fetch shared recommendation ONLY after diner session is authenticated
  useEffect(() => {
    if (!dinerUser || !pendingShareCode) return;

    let active = true;
    setRecModalOpen(true);
    setRecLoading(true);
    setRecError(null);
    setRecData(null);

    void fetchRecommendation(pendingShareCode)
      .then((payload) => {
        if (!active) return;
        setRecData(payload);
      })
      .catch((err) => {
        if (!active) return;
        setRecError(
          err instanceof Error ? err.message : 'Recomendación no encontrada o vencida.',
        );
      })
      .finally(() => {
        if (active) setRecLoading(false);
      });

    return () => {
      active = false;
    };
  }, [dinerUser, pendingShareCode, fetchRecommendation]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasActiveFlashCandidates = useMemo(
    () =>
      venues.some((v) =>
        (v.activeFlashOffers || []).some(
          (o) => o.isActive && Date.parse(o.endsAt) > Date.now(),
        ),
      ),
    [venues],
  );

  useEffect(() => {
    if (!hasActiveFlashCandidates) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveFlashCandidates]);

  const effectiveDisplayedVenues = useMemo(() => {
    if (feedMode === 'favorites') {
      return venues.filter((v) => savedBranchIds.includes(v.branchId));
    }
    return displayedVenues;
  }, [displayedVenues, savedBranchIds, feedMode, venues]);

  const liveFlashShowcase = useMemo(() => {
    const entries: Array<{ venue: PublicDiscoveryVenue; offer: FlashOfferRecord }> = [];
    const source = feedMode === 'favorites' ? effectiveDisplayedVenues : venues;
    for (const venue of source) {
      for (const offer of venue.activeFlashOffers || []) {
        if (isClientFlashOfferLive(offer, { nowMs })) {
          entries.push({ venue, offer });
        }
      }
    }
    entries.sort((a, b) => Date.parse(a.offer.endsAt) - Date.parse(b.offer.endsAt));
    return entries.slice(0, 10);
  }, [feedMode, effectiveDisplayedVenues, venues, nowMs]);

  const effectiveMappedVenues = useMemo(() => {
    if (feedMode === 'favorites') {
      return effectiveDisplayedVenues.filter(
        (v) => typeof v.latitude === 'number' && typeof v.longitude === 'number',
      );
    }
    return mappedVenues;
  }, [effectiveDisplayedVenues, feedMode, mappedVenues]);

  const filteredSavedItems = useMemo(() => {
    if (savedTypeFilter === 'all') return savedItems;
    return savedItems.filter((item) => item.itemType === savedTypeFilter);
  }, [savedItems, savedTypeFilter]);

  const handleToggleBranchFavorite = useCallback(
    (branchId: number) => {
      if (!dinerUser) return;
      const existing = findSavedBranchItem(branchId);
      if (existing) {
        void removeSavedItem(existing.id);
      } else {
        void saveItem({ branchId, productId: null });
      }
    },
    [dinerUser, findSavedBranchItem, removeSavedItem, saveItem],
  );

  const handleToggleDishSave = useCallback(
    (branchId: number, productId: number) => {
      if (!dinerUser) return;
      const existing = findSavedDishItem(branchId, productId);
      if (existing) {
        void removeSavedItem(existing.id);
      } else {
        void saveItem({ branchId, productId });
      }
    },
    [dinerUser, findSavedDishItem, removeSavedItem, saveItem],
  );

  const savedDishIdsForModal = useMemo(() => {
    if (!detailData) return [];
    return savedDishItems
      .filter((item) => item.branchId === detailData.branch.id && item.productId !== null)
      .map((item) => item.productId as number);
  }, [detailData, savedDishItems]);

  const handleSaveNote = async (item: DinerSavedItemRecord) => {
    setSavingNoteId(item.id);
    try {
      await updateSavedNote(item.id, noteDrafts[item.id] ?? '');
      setSavedNoteFeedbackId(item.id);
      window.setTimeout(() => {
        setSavedNoteFeedbackId((prev) => (prev === item.id ? null : prev));
      }, 2000);
    } finally {
      setSavingNoteId(null);
    }
  };

  const handleShareSavedItem = async (item: DinerSavedItemRecord) => {
    const shareUrl = `${window.location.origin}/go?rec=${encodeURIComponent(item.shareCode)}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${item.itemTitle} — ${item.venueName}`,
          text: item.note
            ? `${item.note} (${item.venueName} en SIBERICA Go)`
            : `Te recomiendo ${item.itemTitle} en ${item.venueName} por SIBERICA Go`,
          url: shareUrl,
        });
        setCopiedShareId(item.id);
        window.setTimeout(() => {
          setCopiedShareId((prev) => (prev === item.id ? null : prev));
        }, 2200);
        return;
      } catch {
        // Fallback to clipboard copy if share sheet was dismissed or unsupported
      }
    }
    void navigator.clipboard?.writeText(shareUrl);
    setCopiedShareId(item.id);
    window.setTimeout(() => {
      setCopiedShareId((prev) => (prev === item.id ? null : prev));
    }, 2200);
  };

  const isRecAlreadySaved = useMemo(() => {
    if (!dinerUser || !recData) return false;
    if (recData.saved.itemType === 'dish' && recData.saved.productId) {
      return Boolean(findSavedDishItem(recData.saved.branchId, recData.saved.productId));
    }
    return Boolean(findSavedBranchItem(recData.saved.branchId));
  }, [dinerUser, findSavedBranchItem, findSavedDishItem, recData]);

  const handleSaveFromRecommendation = async (payload: PublicRecommendationPayload) => {
    if (!dinerUser) return;
    setRecSavingBusy(true);
    try {
      await saveItem({
        branchId: payload.saved.branchId,
        productId: payload.saved.productId ?? null,
      });
    } finally {
      setRecSavingBusy(false);
    }
  };

  const handleCloseRecModal = () => {
    setRecModalOpen(false);
    const params = new URLSearchParams(window.location.search);
    if (params.has('rec')) {
      window.history.replaceState({}, '', '/go');
    }
  };

  const openSavedVenueMenu = (slug: string, branchId: number) => {
    const existing = venues.find((v) => v.branchId === branchId);
    if (existing) {
      void handleOpenVenueDetail(existing);
      return;
    }
    void handleOpenVenueDetail({
      slug,
      branchId,
    } as PublicDiscoveryVenue);
  };

  // --- STRICT AUTH GUARD: VERIFYING SESSION ---
  if (hydrating) {
    return (
      <div className="min-h-[100dvh] bg-[#F6F8FB] text-[#061B36] flex flex-col items-center justify-center px-6 text-center space-y-4">
        <SibericaLogo variant="light" size="md" moduleLabel="Go" />
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0066E6] border-t-transparent" />
      </div>
    );
  }

  // --- STRICT AUTH GUARD: LOGIN REQUIRED TO ACCESS ANY SIBERICA GO FEATURE ---
  if (!dinerUser) {
    return (
      <SibericaGoAuthGate
        googleEnabled={googleEnabled}
        authBusy={authBusy}
        authError={authError}
        hasPendingRecommendation={Boolean(pendingShareCode)}
        onClearError={clearAuthError}
        onLogin={login}
        onRegister={register}
        onLoginWithGoogle={loginWithGoogle}
      />
    );
  }

  const firstName = dinerUser.displayName.split(' ')[0] || dinerUser.displayName;

  return (
    <div className="min-h-[100dvh] bg-[#F6F8FB] text-[#061B36] flex flex-col">
      {/* COMPACT MOBILE-APP TOP BAR */}
      <header className="relative z-30 border-b border-[#DCE5F0] bg-white lg:sticky lg:top-0">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <a
              href="/"
              aria-label="Volver al inicio"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#061B36]"
            >
              <ArrowLeft className="h-5 w-5" />
            </a>
            <SibericaLogo variant="light" size="sm" moduleLabel="Go" />
          </div>

          <nav className="hidden lg:flex items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
            {(
              [
                { id: 'feed', label: 'Explorar' },
                { id: 'nearby', label: 'Cerca' },
                { id: 'offers', label: `Ofertas (${totalActiveOffersCount})` },
                { id: 'favorites', label: `Guardados (${savedItems.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'nearby' && !userCoords) {
                    handleQuieroComerClick();
                    return;
                  }
                  setFeedMode(tab.id);
                }}
                className={`min-h-[36px] rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  feedMode === tab.id
                    ? 'bg-white text-[#061B36] shadow-xs'
                    : 'text-slate-600 hover:text-[#061B36]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              aria-label="Escanear QR de mesa"
              className="inline-flex h-10 min-w-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-2.5 text-xs font-bold text-[#061B36] transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <QrCode className="h-4 w-4 text-[#0066E6] shrink-0" />
              <span className="hidden sm:inline">QR</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMap((prev) => !prev)}
              className={`hidden lg:inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                showMap
                  ? 'border-[#0066E6] bg-blue-50 text-[#0066E6]'
                  : 'border-[#DCE5F0] bg-white text-[#061B36] hover:bg-slate-50'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>{showMap ? 'Ocultar mapa' : 'Ver mapa'}</span>
            </button>

            <button
              type="button"
              onClick={() => setFeedMode('favorites')}
              title={dinerUser.displayName}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-2.5 text-xs font-bold text-[#061B36] hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#061B36] text-[10px] font-extrabold text-white">
                {firstName.slice(0, 1).toUpperCase()}
              </span>
              <span className="hidden sm:inline max-w-[80px] truncate">{firstName}</span>
            </button>

            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#061B36]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* MOBILE-APP SEARCH & QUICK FILTER BAR */}
      <div className="border-b border-[#DCE5F0] bg-white">
        <div className="mx-auto max-w-[1280px] space-y-2.5 px-4 py-3 sm:px-6">
          <div className="flex flex-col gap-2 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscá restaurante, plato o barrio..."
                className="min-h-[44px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] pl-10 pr-10 text-base text-[#061B36] focus:border-[#0066E6] focus:bg-white focus:outline-none sm:text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-1 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={handleQuieroComerClick}
                disabled={geoLoading}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  userCoords
                    ? 'bg-[#0066E6] text-white'
                    : 'bg-[#061B36] text-white hover:bg-slate-800'
                } disabled:opacity-60`}
              >
                <LocateFixed className={`h-3.5 w-3.5 ${geoLoading ? 'animate-spin' : ''}`} />
                <span>{geoLoading ? 'Ubicando...' : 'Cerca mío'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowMap((prev) => !prev)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors whitespace-nowrap lg:hidden ${
                  showMap
                    ? 'border-[#0066E6] bg-blue-50 text-[#0066E6]'
                    : 'border-[#DCE5F0] bg-white text-[#061B36]'
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>{showMap ? 'Ocultar mapa' : 'Mapa'}</span>
              </button>

              <button
                type="button"
                onClick={() => setOnlyAvailableTables((prev) => !prev)}
                aria-pressed={onlyAvailableTables}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  onlyAvailableTables
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                    : 'border-[#DCE5F0] bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Mesas libres</span>
              </button>

              {userCoords && (
                <select
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(Number(e.target.value))}
                  aria-label="Radio GPS"
                  className="min-h-[44px] shrink-0 rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-semibold text-[#061B36] focus:border-[#0066E6] focus:outline-none"
                >
                  {RADIUS_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {CUISINE_FILTERS.map((cuisine) => {
              const active = cuisineFilter === cuisine;
              return (
                <button
                  key={cuisine}
                  type="button"
                  onClick={() => setCuisineFilter(cuisine)}
                  className={`min-h-[40px] shrink-0 rounded-xl px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#061B36] text-white'
                      : 'border border-[#DCE5F0] bg-[#F8FAFC] text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {cuisine}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main className="mx-auto w-full max-w-[1280px] flex-1 space-y-4 px-4 py-4 pb-24 sm:px-6 lg:py-6 lg:pb-10">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-2 tabular-nums">
            <span className="font-bold text-[#061B36]">
              {effectiveDisplayedVenues.length}{' '}
              {effectiveDisplayedVenues.length === 1 ? 'local' : 'locales'}
            </span>
            {totalActiveOffersCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{totalActiveOffersCount} ofertas</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => void fetchVenues()}
            aria-label="Actualizar locales"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-600 hover:bg-white hover:text-[#061B36]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>

        {geoNotice && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold text-blue-950">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 shrink-0 text-blue-700" />
              <span>{geoNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setGeoNotice(null)}
              aria-label="Cerrar aviso GPS"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-blue-800 hover:bg-sky-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {errorMsg}
          </div>
        )}

        {/* SAVED ITEMS & RECOMMENDATIONS */}
        {feedMode === 'favorites' && (
          <section className="rounded-2xl border border-[#DCE5F0] bg-white p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-extrabold text-[#061B36]">
                  Mis Guardados y Recomendaciones ({savedItems.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Agregá una nota breve y compartí un link directo por WhatsApp o redes.
                </p>
              </div>

              {savedItems.length > 0 && (
                <div className="inline-flex rounded-xl border border-[#DCE5F0] bg-[#F3F6FA] p-1 self-start">
                  {(
                    [
                      { id: 'all', label: 'Todos' },
                      { id: 'restaurant', label: 'Locales' },
                      { id: 'dish', label: 'Platos' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSavedTypeFilter(f.id)}
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                        savedTypeFilter === f.id
                          ? 'bg-white text-[#061B36] shadow-xs'
                          : 'text-slate-600 hover:text-[#061B36]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredSavedItems.length > 0 && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {filteredSavedItems.map((item) => {
                  const draftNote = noteDrafts[item.id] ?? item.note ?? '';
                  const isDirty = draftNote !== (item.note || '');
                  return (
                    <article
                      key={item.id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-[#DCE5F0] bg-[#F8FAFC] p-4"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                              {item.itemType === 'dish' ? 'Plato favorito' : 'Restaurante'} ·{' '}
                              {item.cuisineTag}
                            </p>
                            <h3 className="truncate font-display text-base font-extrabold text-[#061B36]">
                              {item.itemTitle}
                            </h3>
                            <p className="truncate text-xs text-slate-600">
                              {item.venueName} · {item.branchName} · {item.city}
                            </p>
                          </div>
                          {item.itemType === 'dish' && item.itemPriceCents !== null && (
                            <span className="shrink-0 font-mono text-xs font-extrabold text-[#061B36] tabular-nums">
                              {formatARS(item.itemPriceCents)}
                            </span>
                          )}
                        </div>

                        <label className="block space-y-1 text-[11px] font-semibold text-slate-600">
                          <span>Tu nota de recomendación (máx. 280 caracteres)</span>
                          <textarea
                            rows={2}
                            maxLength={280}
                            value={draftNote}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            placeholder="Ej: Pedite las empanadas salteñas y el flan casero..."
                            className="w-full rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 text-xs text-[#061B36] focus:border-blue-700 focus:outline-none"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {(isDirty || savingNoteId === item.id || savedNoteFeedbackId === item.id) && (
                            <button
                              type="button"
                              disabled={savingNoteId === item.id}
                              onClick={() => void handleSaveNote(item)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-60"
                            >
                              {savedNoteFeedbackId === item.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  Guardado
                                </>
                              ) : savingNoteId === item.id ? (
                                'Guardando...'
                              ) : (
                                'Guardar nota'
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleShareSavedItem(item)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3.5 text-xs font-bold text-[#061B36] hover:bg-slate-50"
                          >
                            {copiedShareId === item.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ¡Listo!
                              </>
                            ) : (
                              <>
                                <Share2 className="h-3.5 w-3.5 text-blue-700" />
                                Compartir
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => openSavedVenueMenu(item.venueSlug, item.branchId)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3.5 text-xs font-bold text-[#061B36] hover:bg-slate-50"
                          >
                            <Bookmark className="h-3.5 w-3.5 text-amber-600" />
                            Ver Carta
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => void removeSavedItem(item.id)}
                          aria-label={`Quitar ${item.itemTitle} de guardados`}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-rose-200 bg-white px-3.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Quitar
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* LIVE FLASH OFFERS RAIL */}
        {feedMode !== 'favorites' && liveFlashShowcase.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold text-[#061B36]">
                <Zap className="h-4 w-4 text-orange-600" />
                Ofertas Flash ahora ({liveFlashShowcase.length})
              </h2>
              <span className="text-[11px] font-semibold text-amber-800">
                Tiempo y cupo limitado
              </span>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
              {liveFlashShowcase.map(({ venue, offer }) => {
                const rem = getClientRemainingFlashUnits(offer);
                const flashUnitPrice =
                  offer.productId && offer.originalPriceCents > 0
                    ? computeClientFlashUnitPricing(offer, offer.originalPriceCents)
                        .flashUnitPriceCents
                    : null;
                return (
                  <button
                    key={`${venue.branchId}-${offer.id}`}
                    type="button"
                    onClick={() => void handleOpenVenueDetail(venue)}
                    className="flex min-h-[44px] w-[238px] shrink-0 flex-col justify-between gap-1.5 rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-3 text-left transition-colors hover:border-amber-400"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-[#061B36] px-2 py-0.5 text-[10px] font-extrabold text-amber-300">
                        {formatClientFlashBadge(offer)}
                      </span>
                      <span className="font-mono text-[11px] font-extrabold text-orange-700 tabular-nums">
                        {formatFlashCountdown(offer.endsAt, nowMs)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold text-[#061B36]">
                        {offer.title}
                      </p>
                      <p className="truncate text-[11px] text-slate-600">
                        {venue.restaurantName}
                        {venue.distanceKm !== null ? ` · ${venue.distanceKm.toFixed(1)} km` : ''}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span className="font-bold text-amber-900">
                        {rem !== null ? `Quedan ${rem} u.` : 'Cupo libre'}
                      </span>
                      {flashUnitPrice !== null && (
                        <span className="font-mono font-extrabold text-orange-700">
                          {formatARS(flashUnitPrice)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* OPENSTREETMAP INTERACTIVE PANEL */}
        {showMap && (
          <section className="rounded-2xl border border-[#DCE5F0] bg-white p-3 sm:p-4 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="font-display text-sm font-bold text-[#061B36]">
                Mapa ({effectiveMappedVenues.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowMap(false)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-[#061B36]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Ocultar</span>
              </button>
            </div>

            <OsmDiscoveryMap
              venues={effectiveMappedVenues}
              userCoords={userCoords}
              center={mapCenter}
              selectedBranchId={selectedBranchId}
              onSelectVenue={setSelectedBranchId}
              onOpenVenueMenu={(v) => void handleOpenVenueDetail(v)}
            />
          </section>
        )}

        {/* SOCIAL FEED LISTING */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-[300px] animate-pulse rounded-2xl border border-[#DCE5F0] bg-white p-4"
              />
            ))}
          </div>
        ) : effectiveDisplayedVenues.length === 0 &&
          !(feedMode === 'favorites' && savedItems.length > 0) ? (
          <div className="rounded-2xl border border-[#DCE5F0] bg-white p-8 sm:p-10 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
              <Store className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-display text-lg font-extrabold text-[#061B36]">
                {feedMode === 'favorites'
                  ? 'Todavía no guardaste restaurantes ni platos favoritos'
                  : feedMode === 'nearby'
                    ? 'No encontramos locales abiertos dentro de ese radio GPS'
                    : 'No hay restaurantes abiertos que coincidan con tu búsqueda'}
              </h3>
              <p className="mx-auto max-w-md text-sm text-slate-600">
                {feedMode === 'favorites'
                  ? 'Tocá el corazón en cualquier restaurante o el marcador en un plato de la carta para guardarlo acá.'
                  : 'Probá ampliar el radio de búsqueda, limpiar los filtros o ver el listado completo de locales.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {feedMode !== 'feed' && (
                <button
                  type="button"
                  onClick={() => {
                    setFeedMode('feed');
                    setRadiusKm(0);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#061B36] px-5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  Ver todos los locales abiertos
                </button>
              )}
              {(searchQuery || cuisineFilter !== 'Todos' || onlyAvailableTables) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCuisineFilter('Todos');
                    setOnlyAvailableTables(false);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-5 text-xs font-bold text-[#061B36] hover:bg-slate-50"
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          </div>
        ) : effectiveDisplayedVenues.length > 0 ? (
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {effectiveDisplayedVenues.map((venue) => (
              <QuieroComerVenueCard
                key={venue.branchId}
                venue={venue}
                isFavorite={savedBranchIds.includes(venue.branchId)}
                isSelected={selectedBranchId === venue.branchId}
                userCoords={userCoords}
                nowMs={nowMs}
                onSelect={setSelectedBranchId}
                onToggleFavorite={handleToggleBranchFavorite}
                onOpenDetail={(v) => void handleOpenVenueDetail(v)}
                onOpenQuickBooking={handleOpenQuickBooking}
              />
            ))}
          </section>
        ) : null}
      </main>

      {/* MOBILE THUMB-ZONE FIXED BOTTOM TAB BAR (< lg, 64px height <= 15% mobile viewport cap) */}
      <nav
        aria-label="Navegación principal SIBERICA Go"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-[#DCE5F0] bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="grid h-16 grid-cols-4 items-center">
          {(
            [
              { id: 'feed', label: 'Explorar', Icon: Utensils },
              { id: 'nearby', label: 'Cerca', Icon: LocateFixed },
              {
                id: 'offers',
                label: totalActiveOffersCount > 0 ? `Ofertas (${totalActiveOffersCount})` : 'Ofertas',
                Icon: Flame,
              },
              {
                id: 'favorites',
                label: savedItems.length > 0 ? `Guardados (${savedItems.length})` : 'Guardados',
                Icon: Bookmark,
              },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = feedMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === 'nearby' && !userCoords) {
                    handleQuieroComerClick();
                    return;
                  }
                  setFeedMode(id);
                }}
                className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 px-1 transition-colors ${
                  active ? 'text-[#0066E6]' : 'text-slate-500 hover:text-[#061B36]'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                <span className="max-w-full truncate text-[11px] font-bold tracking-tight">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <QuieroComerVenueModal
        isOpen={detailModalOpen}
        loading={detailLoading}
        error={detailError}
        data={detailData}
        userCoords={userCoords}
        isSavedBranch={detailData ? savedBranchIds.includes(detailData.branch.id) : false}
        savedDishIds={savedDishIdsForModal}
        onToggleSaveBranch={handleToggleBranchFavorite}
        onToggleSaveDish={handleToggleDishSave}
        onClose={() => setDetailModalOpen(false)}
        onOpenQuickBooking={handleOpenQuickBooking}
      />

      <QuieroComerQuickBookModal
        target={quickBookTarget}
        userCoords={userCoords}
        name={quickBookName}
        phone={quickBookPhone}
        partySize={quickBookPartySize}
        submitting={quickBookSubmitting}
        error={quickBookError}
        result={quickBookResult}
        onChangeName={setQuickBookName}
        onChangePhone={setQuickBookPhone}
        onChangePartySize={setQuickBookPartySize}
        onSubmit={handleSubmitQuickBooking}
        onClose={() => setQuickBookTarget(null)}
      />

      <DinerQrScannerModal
        isOpen={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        dinerUser={dinerUser}
        onOpenAuth={() => {}}
        onResolveQr={resolveQrToken}
      />

      <DinerRecommendationModal
        isOpen={recModalOpen}
        loading={recLoading}
        error={recError}
        data={recData}
        dinerUser={dinerUser}
        isAlreadySaved={isRecAlreadySaved}
        savingBusy={recSavingBusy}
        userCoords={userCoords}
        onClose={handleCloseRecModal}
        onSaveRecommendation={handleSaveFromRecommendation}
        onOpenVenueMenu={(payload) => {
          handleCloseRecModal();
          openSavedVenueMenu(payload.saved.venueSlug, payload.saved.branchId);
        }}
      />
    </div>
  );
}
