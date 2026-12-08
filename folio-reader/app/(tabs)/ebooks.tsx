import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  FlatList,
  ActivityIndicator,
  TouchableOpacity,
  Platform,
  GestureResponderEvent,
  Image,
  Modal,
  TextInput,
  KeyboardAvoidingView,
} from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useRouter, useFocusEffect } from 'expo-router';
import { kavitaAPI, Series, Genre, Tag, Collection } from '../../services/kavitaAPI';
import { useAuth } from '../../contexts/AuthContext';
import { getButtonGradient } from '../../constants/theme';
import { useTheme } from '../../contexts/ThemeContext';
import { SeriesCard } from '../../components/SeriesCard';
import { useGridColumns } from '../../hooks/useGridColumns';
import SeriesContextMenu from '../../components/SeriesContextMenu';
import GenreTagContextMenu, { ChipType } from '../../components/GenreTagContextMenu';
import BulkEditModal from '../../components/BulkEditModal';
import { useSeriesContextMenu } from '../../hooks/useSeriesContextMenu';
import { useSeriesSearch } from '../../hooks/useSeriesSearch';
import SearchBar, { FILTER_BAR_INSET } from '../../components/SearchBar';
import { Typography, Spacing, Radius } from '../../constants/theme';
import { storage } from '../../services/storage';
import { STORAGE_KEYS } from '../../constants/config';
import { FilterDropdown, FilterPill, FilterKind } from '../../components/FilterDropdowns';
import { FilterRowNoLabel } from '../../components/FilterComponents';
import { Ionicons } from '@expo/vector-icons';
import { PWAInstallBanner } from '../../components/PWAInstallBanner';
import { useCoverVersion } from '../../services/coverVersion';
import { groupSeriesVariants } from '../../services/seriesGrouping';
import { toast } from '../../services/feedback';
import TabHeader from '../../components/TabHeader';
import { ContinueSection, ContinueItem } from '../../components/ContinueSection';

// ── Create Genre/Tag modal ────────────────────────────────────────────────────

function CreateChipModal({ visible, type, allSeries, onClose, onCreated }: {
  visible: boolean;
  type: ChipType;
  allSeries: Series[];
  onClose: () => void;
  onCreated: (name: string) => void;
}) {
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [seriesSearch, setSeriesSearch] = useState('');
  const [selectedSeriesId, setSelectedSeriesId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Server-side series search — allSeries only contains the currently
  // loaded page, so the whole library must be queried to find every book.
  const serverSeries = useSeriesSearch(seriesSearch, visible, 50);

  function reset() {
    setName('');
    setSeriesSearch('');
    setSelectedSeriesId(null);
    setSaving(false);
    setError('');
  }

  function handleClose() {
    reset();
    onClose();
  }

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) { setError('Please enter a name.'); return; }
    if (!selectedSeriesId) { setError('Please pick a series to assign it to.'); return; }
    setSaving(true);
    setError('');
    try {
      const meta = await kavitaAPI.getSeriesMetadata(selectedSeriesId);
      if (!meta) throw new Error('Could not load series metadata.');
      if (type === 'genre') {
        meta.genres = [...meta.genres, { id: 0, title: trimmed }];
      } else {
        meta.tags = [...meta.tags, { id: 0, title: trimmed }];
      }
      await kavitaAPI.updateSeriesMetadata(meta);
      onCreated(trimmed);
      handleClose();
    } catch (e: any) {
      setError(e?.message ?? 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  // Prefer server results (whole library); fall back to filtering the
  // loaded page when the search endpoint is unavailable.
  const filteredSeries = (serverSeries ?? allSeries
    .filter(s => s.name.toLowerCase().includes(seriesSearch.toLowerCase())))
    .slice(0, 50);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}
          activeOpacity={1}
          onPress={handleClose}
        />
        <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: Spacing.xl, paddingBottom: 40, gap: Spacing.md }}>
          <Text style={{ fontSize: Typography.md, fontWeight: Typography.bold, color: colors.textPrimary }}>
            New {type === 'genre' ? 'Genre' : 'Tag'}
          </Text>

          <TextInput
            style={{
              backgroundColor: colors.background,
              borderWidth: 1, borderColor: colors.border,
              borderRadius: Radius.md,
              paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
              fontSize: Typography.base, color: colors.textPrimary,
            }}
            value={name}
            onChangeText={setName}
            placeholder={`${type === 'genre' ? 'Genre' : 'Tag'} name…`}
            placeholderTextColor={colors.textMuted}
            autoFocus
          />

          <Text style={{ fontSize: Typography.sm, color: colors.textSecondary }}>
            Assign to a series (required):
          </Text>
          <TextInput
            style={{
              backgroundColor: colors.background,
              borderWidth: 1, borderColor: colors.border,
              borderRadius: Radius.md,
              paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
              fontSize: Typography.sm, color: colors.textPrimary,
            }}
            value={seriesSearch}
            onChangeText={setSeriesSearch}
            placeholder="Search series…"
            placeholderTextColor={colors.textMuted}
          />
          <ScrollView style={{ maxHeight: 180 }} keyboardShouldPersistTaps="handled">
            {filteredSeries.map(s => (
              <TouchableOpacity
                key={s.id}
                onPress={() => setSelectedSeriesId(s.id)}
                style={{
                  paddingVertical: Spacing.sm,
                  paddingHorizontal: Spacing.md,
                  borderRadius: Radius.md,
                  backgroundColor: selectedSeriesId === s.id ? colors.accentSoft : 'transparent',
                  marginBottom: 2,
                }}
                activeOpacity={0.75}
              >
                <Text style={{ fontSize: Typography.sm, color: selectedSeriesId === s.id ? colors.accent : colors.textSecondary, fontWeight: selectedSeriesId === s.id ? Typography.semibold : Typography.regular }}>
                  {s.localizedName || s.name}
                </Text>
              </TouchableOpacity>
            ))}
            {filteredSeries.length === 0 && (
              <Text style={{ fontSize: Typography.sm, color: colors.textMuted, fontStyle: 'italic', padding: Spacing.md }}>No series found.</Text>
            )}
          </ScrollView>

          {error ? <Text style={{ fontSize: Typography.sm, color: colors.error }}>{error}</Text> : null}

          <TouchableOpacity
            style={{ backgroundColor: colors.accent, borderRadius: Radius.md, paddingVertical: Spacing.md, alignItems: 'center', opacity: saving ? 0.6 : 1 }}
            onPress={handleCreate}
            disabled={saving}
            activeOpacity={0.8}
          >
            {saving
              ? <ActivityIndicator color={colors.textOnAccent} />
              : <Text style={{ fontSize: Typography.base, fontWeight: Typography.bold, color: colors.textOnAccent }}>Create {type === 'genre' ? 'Genre' : 'Tag'}</Text>
            }
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Setup prompt ──────────────────────────────────────────────────────────────

function SetupPrompt() {
  const router = useRouter();
  const { colors, uiAnimationsEnabled } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xl, paddingBottom: 60 }}>
      <Animated.View 
        entering={uiAnimationsEnabled ? FadeInDown.delay(100).springify() : undefined}
        style={{ alignItems: 'center' }}
      >
        <Ionicons name="book-outline" size={64} color={colors.accent} style={{ marginBottom: 24 }} />
        <Text style={{ fontSize: Typography.xxl, fontWeight: Typography.bold, color: colors.textPrimary, fontFamily: Typography.serif, textAlign: 'center', marginBottom: Spacing.md }}>
          Welcome to Folio
        </Text>
        <Text style={{ fontSize: Typography.base, color: colors.textSecondary, textAlign: 'center', lineHeight: 22, marginBottom: Spacing.xl }}>
          To get started, connect your Kavita server. You'll need your server URL and API key.
        </Text>
      </Animated.View>

      <Animated.View 
        entering={uiAnimationsEnabled ? FadeInDown.delay(200).springify() : undefined}
        style={{ alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: Radius.md, borderWidth: 1, borderColor: colors.border, padding: Spacing.lg, marginBottom: Spacing.xl, gap: Spacing.sm }}
      >
        {[
          ['1. Open ', 'Settings', ' (bottom right)'],
          ['2. Tap ', 'Kavita Server'],
          ['3. Enter your server URL and API key'],
          ['4. Tap ', 'Save & Test'],
        ].map((parts, i) => (
          <Text key={i} style={{ fontSize: Typography.base, color: colors.textSecondary, lineHeight: 22 }}>
            {parts[0]}{parts[1] ? <Text style={{ color: colors.textPrimary, fontWeight: Typography.semibold }}>{parts[1]}</Text> : null}{parts[2] ?? ''}
          </Text>
        ))}
      </Animated.View>

      <Animated.View entering={uiAnimationsEnabled ? FadeInUp.delay(300).springify() : undefined}>
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accent, borderRadius: Radius.md, paddingVertical: Spacing.base, paddingHorizontal: Spacing.xl, marginBottom: Spacing.md }}
          onPress={() => router.push('/(tabs)/settings')}
          activeOpacity={0.8}
        >
          <Ionicons name="settings-outline" size={18} color={colors.textOnAccent} style={{ marginRight: 8 }} />
          <Text style={{ color: colors.textOnAccent, fontSize: Typography.md, fontWeight: Typography.bold }}>Go to Settings</Text>
        </TouchableOpacity>
        <Text style={{ fontSize: Typography.sm, color: colors.textMuted, textAlign: 'center', lineHeight: 18 }}>
          Find your API key in Kavita → User Settings → Security
        </Text>
      </Animated.View>
    </View>
  );
}

export default function EbooksScreen() {
  const router = useRouter();
  // Re-render Continue Reading covers after an upload (URLs carry per-series tokens).
  useCoverVersion();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { colors } = useTheme();
  const { numColumns, cardWidth } = useGridColumns();
  const { ctx: ctxMenu, openMenu, closeMenu, openDetail } = useSeriesContextMenu();

  const [chipMenu, setChipMenu] = useState<{
    visible: boolean;
    itemId: number | null;
    itemTitle: string;
    itemType: ChipType | null;
    position: { x: number; y: number };
  }>({ visible: false, itemId: null, itemTitle: '', itemType: null, position: { x: 0, y: 0 } });

  function openChipMenu(item: { id: number; title?: string }, type: ChipType, x: number, y: number) {
    setChipMenu({ visible: true, itemId: item.id, itemTitle: item.title ?? '', itemType: type, position: { x, y } });
  }

  function closeChipMenu() {
    setChipMenu(prev => ({ ...prev, visible: false }));
  }

  const [createChipModal, setCreateChipModal] = useState<{ visible: boolean; type: ChipType }>({
    visible: false, type: 'genre',
  });

  const [genres, setGenres] = useState<Genre[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [authors, setAuthors] = useState<{ id: number; title: string }[]>([]);

  const [selectedGenreIds, setSelectedGenreIds] = useState<number[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const [selectedCollectionIds, setSelectedCollectionIds] = useState<number[]>([]);
  const [selectedAuthorIds, setSelectedAuthorIds] = useState<number[]>([]);

  const [recentSeries, setRecentSeries] = useState<Series[]>([]);
  const [recentSeriesLoaded, setRecentSeriesLoaded] = useState(false);
  const [series, setSeries] = useState<Series[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  // Seed from the API singleton so the count survives tab remounts without blinking
  const [totalSeries, setTotalSeries] = useState<number | null>(() => kavitaAPI.getLastSeriesTotal());
  const [librariesReady, setLibrariesReady] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Debounce the search box so each keystroke doesn't hit the API
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  const [loading, setLoading] = useState(true);
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [coverVersion, setCoverVersion] = useState(0); // Increment to force cover refresh after upload

  const [libraries, setLibraries] = useState<any[]>([]);
  const [selectedLibraryIds, setSelectedLibraryIds] = useState<number[]>([]);
  const [openChipRow, setOpenChipRow] = useState<'genre' | 'tag' | null>(null);
  const [showContinueReading, setShowContinueReading] = useState(true);
  const [continueSectionMinimized, setContinueSectionMinimized] = useState(false);

  // Multi-select state for bulk editing
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);

  const filterKey = `${selectedGenreIds.join(',')}|${selectedTagIds.join(',')}|${selectedCollectionIds.join(',')}|${selectedAuthorIds.join(',')}|${selectedLibraryIds.join(',')}|${searchQuery}`;
  const prevFilterKey = useRef(filterKey);
  const flatListRef = useRef<FlatList<Series> | null>(null);
  const scrollPositionRef = useRef(0);
  
  // Cache for metadata to avoid redundant fetches
  const metadataCacheRef = useRef<{
    libraryId: string | null;
    libraries: any[];
    genres: Genre[];
    tags: Tag[];
    collections: Collection[];
    timestamp: number;
  } | null>(null);

  // Series IDs whose metadata has already been fetched for author extraction —
  // prevents re-requesting every loaded series on each pagination append.
  const authorSeriesFetchedRef = useRef<Set<number>>(new Set());

  // Monotonic sequence for in-flight fetches. Mount, focus, and every
  // create/remove/add action can overlap fetchMetadata/fetchSeries calls;
  // without a guard the slowest *response* wins instead of the newest request,
  // which is how a just-removed genre could be resurrected by a stale fetch.
  const metadataFetchSeqRef = useRef(0);
  const seriesFetchSeqRef = useRef(0);

  // Load persistent cache on mount (but NOT libraries — those are always fetched fresh)
  useEffect(() => {
    const loadPersistentCache = async () => {
      try {
        const cached = await storage.getItem(STORAGE_KEYS.KAVITA.METADATA_CACHE);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && Date.now() - parsed.timestamp < 30 * 60 * 1000) { // 30 min TTL
            metadataCacheRef.current = parsed;
            // Libraries are loaded fresh via getLibraries() below — do NOT load from cache
            if (parsed.genres?.length > 0) setGenres(parsed.genres);
            if (parsed.tags?.length > 0) setTags(parsed.tags);
            if (parsed.collections?.length > 0) setCollections(parsed.collections);
          }
        }
      } catch { /* ignore */ }
    };
    loadPersistentCache();
  }, []);

  // Helper to filter items in parallel batches (much faster than sequential).
  // If a fetcher throws, keep the item rather than hiding it — a genre/tag that
  // exists on items should never disappear just because a count query failed.
  const filterWithSeries = async <T extends { id: number }>(
    items: T[],
    fetcher: (id: number) => Promise<{ length: number }>
  ): Promise<T[]> => {
    const batchSize = 8; // Check 8 items in parallel
    const results: (T | null)[] = [];

    for (let i = 0; i < items.length; i += batchSize) {
      const batch = items.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async (item) => {
          try {
            const series = await fetcher(item.id);
            return series.length > 0 ? item : null;
          } catch {
            return item;
          }
        })
      );
      results.push(...batchResults);
    }

    return results.filter((item): item is T => item !== null);
  };

  const fetchMetadata = useCallback(async (force = false) => {
    // Multi-select libraries: metadata lists scope to a single library only
    // when exactly one is picked; collections match series in ANY selected lib.
    const libKey = selectedLibraryIds.join(',');
    const libSet = new Set(selectedLibraryIds);
    const singleLibId = selectedLibraryIds.length === 1 ? selectedLibraryIds[0] : undefined;

    // Skip if we have cached data for this library and it's less than 5 minutes old
    const now = Date.now();
    const cache = metadataCacheRef.current;
    if (!force && cache && cache.libraryId === libKey && (now - cache.timestamp) < 5 * 60 * 1000) {
      // Use cached data
      setGenres(cache.genres);
      setTags(cache.tags);
      setCollections(cache.collections);
      return;
    }

    const seq = ++metadataFetchSeqRef.current;
    const isLatest = () => seq === metadataFetchSeqRef.current;

    // Fire each request independently so each section renders as soon as its own data arrives.
    // Genres and tags come straight from Kavita for the selected library; collections are
    // still filtered to those that have series in the selected library.
    // The three groups are independent — fetch them concurrently instead of
    // serializing three full filterWithSeries fan-outs on every reload.
    const [fetchedGenres, fetchedTags, fetchedCollections] = await Promise.all([
      (async (): Promise<Genre[] | null> => {
        try {
          const allGenres = await kavitaAPI.getGenres(singleLibId, { throwOnError: true });
          if (isLatest()) setGenres(allGenres);
          return allGenres;
        } catch { return null; }
      })(),
      (async (): Promise<Tag[] | null> => {
        try {
          const allTags = await kavitaAPI.getTags(singleLibId, { throwOnError: true });
          if (isLatest()) setTags(allTags);
          return allTags;
        } catch { return null; }
      })(),
      (async (): Promise<Collection[] | null> => {
        try {
          const allCollections = await kavitaAPI.getCollections({ throwOnError: true });
          if (libSet.size === 0) {
            if (isLatest()) setCollections(allCollections);
            return allCollections;
          }
          // Filter to only collections that have series in a selected library
          const collectionsWithSeries = await filterWithSeries(
            allCollections,
            (id) => kavitaAPI.getSeriesForCollection(id).then(series =>
              series.some(s => libSet.has(s.libraryId)) ? { length: 1 } : { length: 0 }
            )
          );
          if (isLatest()) setCollections(collectionsWithSeries);
          return collectionsWithSeries;
        } catch { return null; }
      })(),
    ]);

    // A newer fetchMetadata started while this one was in flight — its results
    // are already stale, so don't let them overwrite state or the cache.
    if (!isLatest()) {
      console.log('[fetchMetadata] discarding stale response (seq', seq, ')');
      return;
    }

    // Update cache (use current libraries from state). Sections that failed
    // keep their previous cached values so a transient outage can't wipe chips.
    // If EVERY section failed, skip the cache write entirely — refreshing the
    // timestamp with stale data would keep cache-hits serving it for 5 minutes.
    const prevCache = metadataCacheRef.current;
    const anySucceeded = fetchedGenres !== null || fetchedTags !== null || fetchedCollections !== null;
    if (anySucceeded) {
      const newCache = {
        libraryId: libKey,
        libraries: libraries.length > 0 ? libraries : [],
        genres: fetchedGenres ?? prevCache?.genres ?? [],
        tags: fetchedTags ?? prevCache?.tags ?? [],
        collections: fetchedCollections ?? prevCache?.collections ?? [],
        timestamp: now,
      };
      metadataCacheRef.current = newCache;
      // Persist cache
      storage.setItem(STORAGE_KEYS.KAVITA.METADATA_CACHE, JSON.stringify(newCache)).catch(() => {});
    }
    // Load cached continue reading data first (instant)
    storage.getItem(STORAGE_KEYS.KAVITA.ON_DECK_CACHE)
      .then((cached: string | null) => {
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setRecentSeries(parsed.slice(0, 5));
              setRecentSeriesLoaded(true);
            }
          } catch {
            // Failed to parse cached data
          }
        }
      })
      .catch(() => {});
    
    // Fetch fresh continue reading data in background
    kavitaAPI.getOnDeckSeries()
      .then(value => {
        const arr: any[] = Array.isArray(value) ? value : (value as any)?.items ?? [];
        const recent = arr.slice(0, 5);
        setRecentSeries(recent);
        setRecentSeriesLoaded(true);
        // Cache for next time
        storage.setItem(STORAGE_KEYS.KAVITA.ON_DECK_CACHE, JSON.stringify(arr))
          .catch(() => {});
      })
      .catch(() => {});
    
    kavitaAPI.getLibraries()
      .then(libs => {
        setLibraries(libs);
        setLibrariesReady(true);
        if (libs.length > 0 && selectedLibraryIds.length === 0) {
          setSelectedLibraryIds(libs.map(l => l.id));
        }
      })
      .catch(() => setLibrariesReady(true));
  }, [selectedLibraryIds]);

  // Refresh metadata (genres, tags, on-deck) silently whenever this tab regains focus.
  // Use cache if available (false = allow cache) for instant rendering
  useFocusEffect(
    useCallback(() => {
      if (!kavitaAPI.hasCredentials()) return;
      fetchMetadata(false); // false = use cache if available
      // Refresh the continue reading setting in case it changed
      setShowContinueReading(kavitaAPI.isProgressTrackingEnabled());
      // Don't force cover refresh on every focus - only when explicitly needed
      // setCoverVersion(v => v + 1);
    }, [fetchMetadata])
  );

  const fetchSeries = useCallback(async (pageNum: number, reset: boolean) => {
    const seq = ++seriesFetchSeqRef.current;
    const isLatest = () => seq === seriesFetchSeqRef.current;
    setSeriesLoading(true);
    // Only reset-fetches clear the total — continuation pages may lack the
    // pagination header and would otherwise wipe a good total mid-scroll.
    if (reset) kavitaAPI.clearLastSeriesTotal();
    try {
      const pageSize = 30;
      let raw: Series[] = [];
      if (searchQuery) {
        raw = (await kavitaAPI.searchSeries(searchQuery, pageNum, pageSize)) ?? [];
      } else {
        raw = await kavitaAPI.getSeriesFiltered({
          libraryIds: selectedLibraryIds.length ? selectedLibraryIds : undefined,
          collectionIds: selectedCollectionIds.length ? selectedCollectionIds : undefined,
          genreIds: selectedGenreIds.length ? selectedGenreIds : undefined,
          tagIds: selectedTagIds.length ? selectedTagIds : undefined,
          authorIds: selectedAuthorIds.length ? selectedAuthorIds : undefined,
        }, pageNum, pageSize);
      }
      if (!isLatest()) {
        console.log('[fetchSeries] discarding stale response (seq', seq, ')');
        return;
      }
      if (reset) {
        setSeries(raw);
      } else {
        setSeries(prev => [...prev, ...raw]);
      }
      setHasMore(raw.length === pageSize);
      setPage(pageNum);
      setTotalSeries(prev => {
        const t = kavitaAPI.getLastSeriesTotal();
        // Continuation pages without a pagination header keep the last known
        // total rather than falling back to the loaded-item count.
        return t !== null ? t : (reset ? null : prev);
      });
    } catch {
      // Failed to fetch series
    } finally {
      if (isLatest()) {
        setSeriesLoading(false);
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [selectedGenreIds, selectedTagIds, selectedLibraryIds, selectedCollectionIds, selectedAuthorIds, searchQuery]);

  function selectLibrary(idRaw: string | number | null) {
    const id = idRaw === null ? null : Number(idRaw);
    // Header library picker stays single-select; the dropdowns handle multi.
    setSelectedLibraryIds(id === null ? [] : [id]);
    // Note: fetchSeries is triggered by filterKey effect, no need to call manually
  }

  // Multi-select toggle helpers for the filter dropdowns
  const FILTER_SETTERS: Record<FilterKind, React.Dispatch<React.SetStateAction<number[]>>> = {
    library: setSelectedLibraryIds,
    collection: setSelectedCollectionIds,
    genre: setSelectedGenreIds,
    tag: setSelectedTagIds,
    author: setSelectedAuthorIds,
  };

  function toggleFilterId(kind: FilterKind, idRaw: string | number) {
    const id = Number(idRaw);
    FILTER_SETTERS[kind](prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  }

  function clearFilterKind(kind: FilterKind) {
    FILTER_SETTERS[kind]([]);
  }

  // Edit mode for the genre/tag chip rows (× badges → context menu)
  const [chipEditing, setChipEditing] = useState(false);

  useEffect(() => {
    // Wait for async auth initialization before checking credentials
    if (authLoading) return;
    if (!isAuthenticated || !kavitaAPI.hasCredentials()) {
      setLoading(false);
      return;
    }
    if (!librariesReady) {
      // Wait for the library list so the auto-selected default library is
      // already active — avoids a wasted "all series" fetch (and count flash)
      // before the library-scoped fetch replaces it.
      fetchMetadata(true);
      return;
    }
    fetchMetadata(true); // true = force fresh fetch on initial mount
    fetchSeries(0, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, authLoading, librariesReady]);

  useEffect(() => {
    if (filterKey === prevFilterKey.current) return;
    prevFilterKey.current = filterKey;
    // Save scroll position before clearing data
    const currentScroll = scrollPositionRef.current;
    setSeries([]);
    setPage(0);
    setHasMore(true);
    fetchSeries(0, true).then(() => {
      // Restore scroll position after data loads
      setTimeout(() => {
        if (flatListRef.current && currentScroll > 0) {
          flatListRef.current.scrollToOffset({ offset: currentScroll, animated: false });
        }
      }, 100);
    });
  }, [filterKey]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchMetadata(true); // true = force fresh fetch on manual refresh
    fetchSeries(0, true);
  };

  // Extract authors from loaded series metadata
  useEffect(() => {
    const extractAuthorsFromSeries = async () => {
      if (series.length === 0) return;

      // Only fetch metadata for series not seen before — pagination appends and
      // filter changes would otherwise re-request every loaded series each time.
      const pending = series.filter(s => !authorSeriesFetchedRef.current.has(s.id));
      if (pending.length === 0) return;
      pending.forEach(s => authorSeriesFetchedRef.current.add(s.id));

      const authorMap = new Map<number, string>();

      // Fetch metadata for series to extract writers
      // Process in batches to avoid too many concurrent requests
      const batchSize = 5;
      for (let i = 0; i < pending.length; i += batchSize) {
        const batch = pending.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (s) => {
            try {
              const metadata = await kavitaAPI.getSeriesMetadata(s.id);
              if (metadata?.writers) {
                metadata.writers.forEach(writer => {
                  if (writer.id && writer.name) {
                    authorMap.set(writer.id, writer.name);
                  }
                });
              }
            } catch {
              // Skip series with no metadata
            }
          })
        );
      }

      const authorItems = Array.from(authorMap.entries())
        .map(([id, title]) => ({ id, title }))
        .sort((a, b) => a.title.localeCompare(b.title));

      if (authorItems.length === 0) return;
      // Merge with existing authors rather than replacing — earlier batches may
      // have already contributed writers for other series.
      setAuthors(prev => {
        const merged = new Map(prev.map(a => [a.id, a.title]));
        authorItems.forEach(a => merged.set(a.id, a.title));
        return Array.from(merged.entries())
          .map(([id, title]) => ({ id, title }))
          .sort((a, b) => a.title.localeCompare(b.title));
      });
    };

    extractAuthorsFromSeries();
  }, [series]);

  function loadMore() {
    if (!hasMore || seriesLoading) return;
    fetchSeries(page + 1, false);
  }

  // Esc key handler to exit selection mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isSelectionMode) {
        exitSelectionMode();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isSelectionMode]);

  // Multi-select handlers
  const toggleSelection = (id: string | number) => {
    setSelectedIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      return newSet;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(series.map(s => s.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const exitSelectionMode = () => {
    setIsSelectionMode(false);
    clearSelection();
  };

  // A grid card may represent several Kavita series (EPUB + PDF of the same
  // book). Toggling selects every member so bulk edits hit all of them.
  type DisplaySeries = Series & { siblingIds?: (number | string)[] };
  const toggleGroupSelection = useCallback((item: DisplaySeries) => {
    const ids = [item.id, ...(item.siblingIds ?? [])];
    setSelectedIds(prev => {
      const next = new Set(prev);
      const allSelected = ids.every(id => next.has(id));
      ids.forEach(id => { if (allSelected) next.delete(id); else next.add(id); });
      return next;
    });
  }, []);

  const hasActiveFilter = selectedGenreIds.length > 0 || selectedTagIds.length > 0 ||
    selectedCollectionIds.length > 0 || selectedAuthorIds.length > 0 || selectedLibraryIds.length > 0;
  // Header title/library picker still shows a single library — the first selected.
  const primaryLibraryId = selectedLibraryIds[0] ?? null;

  // Merge format-variant series (EPUB+PDF of the same book) into single cards
  const displaySeries = useMemo(
    () => groupSeriesVariants(series as DisplaySeries[]),
    [series]
  );

  // Memoized renderItem to prevent unnecessary re-renders while scrolling
  const renderSeriesCard = useCallback(({ item }: { item: DisplaySeries }) => (
    <View style={{ position: 'relative' }}>
      <SeriesCard
        series={item as any}
        onPress={() => {
          if (isSelectionMode) {
            toggleGroupSelection(item);
          } else {
            const sib = item.siblingIds?.length ? `?siblings=${item.siblingIds.join(',')}` : '';
            router.push(`/series/${item.id}${sib}`);
          }
        }}
        onContextMenu={(id, name, x, y) => {
          if (isSelectionMode) {
            // In selection mode, right-click opens bulk edit if items selected
            if (selectedIds.size > 0) {
              setShowBulkEditModal(true);
            }
          } else {
            openMenu(id, name, x, y, 'kavita', item.siblingIds);
          }
        }}
        cardWidth={cardWidth}
        coverVersion={coverVersion}
      />
      {isSelectionMode && (
        <TouchableOpacity
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            zIndex: 10,
            padding: 4,
          }}
          onPress={() => toggleGroupSelection(item)}
          activeOpacity={0.8}
        >
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: colors.accent,
              backgroundColor: selectedIds.has(item.id) ? colors.accent : 'transparent',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            {selectedIds.has(item.id) && (
              <Text style={{ color: colors.textOnAccent, fontSize: 14, fontWeight: 'bold' }}>✓</Text>
            )}
          </View>
        </TouchableOpacity>
      )}
    </View>
  ), [isSelectionMode, router, toggleGroupSelection, selectedIds, openMenu, cardWidth, colors.accent, colors.textOnAccent, coverVersion]);

  // No authLoading gate here: the shell (header, search, filters, skeleton)
  // renders immediately and the fetch effect below waits for auth itself.
  // Gating the whole screen on auth init left users staring at a bare spinner
  // for the full credential+login round-trip on every reload.

  // Only block on missing credentials once the first fetch has settled —
  // otherwise the setup prompt could flash while credentials initialize.
  if (!kavitaAPI.hasCredentials() && !loading) {
    return <SetupPrompt />;
  }

  return (
    <View style={{
      flex: 1,
      zIndex: 1,
      backgroundColor: Platform.OS === 'web' ? 'rgba(5, 6, 15, 0.15)' : colors.background,
    } as any}>
      <PWAInstallBanner />
      <TabHeader
        title={primaryLibraryId ? libraries.find(l => l.id === primaryLibraryId)?.name || 'Ebooks' : 'Ebooks'}
        count={totalSeries ?? series.length}
        countLabel="series"
        hasMore={totalSeries === null ? hasMore : false}
        serverName="Kavita"
        libraries={libraries}
        selectedLibraryId={primaryLibraryId}
        onSelectLibrary={selectLibrary}
      />

      <SearchBar
        value={searchInput}
        onChangeText={setSearchInput}
        placeholder="Search series…"
        inset={FILTER_BAR_INSET}
      />

      {/* Filter bar: dropdowns for library/collection/author, chip rows for genre/tag */}
      <View style={{
        marginBottom: Spacing.sm,
        backgroundColor: Platform.OS === 'web' ? `${colors.background}90` : colors.surface,
        paddingVertical: Spacing.xs,
        ...(Platform.OS === 'web' && {
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          border: `1px solid ${colors.border}40`,
          borderRadius: Radius.md,
          boxShadow: '0 4px 30px rgba(0, 0, 0, 0.2)',
        } as any),
      }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.sm, gap: Spacing.xs }}
        >
          <FilterDropdown
            kind="library"
            items={libraries}
            selectedIds={selectedLibraryIds}
            onToggle={(id) => toggleFilterId('library', id)}
            onClear={() => clearFilterKind('library')}
          />
          <FilterDropdown
            kind="collection"
            items={collections}
            selectedIds={selectedCollectionIds}
            onToggle={(id) => toggleFilterId('collection', id)}
            onClear={() => clearFilterKind('collection')}
          />
          <FilterPill
            label={`Genre${selectedGenreIds.length > 0 ? ` (${selectedGenreIds.length})` : ''}`}
            icon={openChipRow === 'genre' ? 'chevron-up' : 'chevron-down'}
            active={openChipRow === 'genre' || selectedGenreIds.length > 0}
            onPress={() => setOpenChipRow(r => r === 'genre' ? null : 'genre')}
          />
          <FilterPill
            label={`Tag${selectedTagIds.length > 0 ? ` (${selectedTagIds.length})` : ''}`}
            icon={openChipRow === 'tag' ? 'chevron-up' : 'chevron-down'}
            active={openChipRow === 'tag' || selectedTagIds.length > 0}
            onPress={() => setOpenChipRow(r => r === 'tag' ? null : 'tag')}
          />
          <FilterPill
            label={chipEditing ? 'Done' : 'Edit'}
            icon={chipEditing ? 'checkmark-done-outline' : 'create-outline'}
            active={chipEditing}
            ghost={!chipEditing}
            onPress={() => setChipEditing(e => !e)}
          />
          {hasActiveFilter && (
            <FilterPill label="Reset" icon="arrow-undo-outline" ghost onPress={() => {
              setSelectedLibraryIds([]);
              setSelectedGenreIds([]);
              setSelectedAuthorIds([]);
              setSelectedTagIds([]);
              setSelectedCollectionIds([]);
              setSearchInput('');
              setSearchQuery('');
            }} />
          )}
          {isSelectionMode && (
            <FilterPill
              label="Done"
              icon="close-outline"
              active
              ghost
              onPress={exitSelectionMode}
            />
          )}
          {!isSelectionMode && (
            <FilterPill
              label="Select"
              icon="checkmark-circle-outline"
              ghost
              onPress={() => setIsSelectionMode(true)}
            />
          )}
        </ScrollView>
        {openChipRow === 'genre' && (
        <FilterRowNoLabel
          label="Genre"
          items={genres}
          selectedId={selectedGenreIds[0] ?? null}
          onSelect={(id) => {
            if (id === null) { clearFilterKind('genre'); return; }
            const n = Number(id);
            setSelectedGenreIds(prev => prev.length === 1 && prev[0] === n ? [] : [n]);
          }}
          onContextMenu={(item, x, y) => openChipMenu({ id: Number(item.id), title: item.title }, 'genre', x, y)}
          extraChip={{ label: '+', onPress: () => setCreateChipModal({ visible: true, type: 'genre' }) }}
          editing={chipEditing}
        />
        )}
        {openChipRow === 'tag' && (
        <FilterRowNoLabel
          label="Tag"
          items={tags}
          selectedId={selectedTagIds[0] ?? null}
          onSelect={(id) => {
            if (id === null) { clearFilterKind('tag'); return; }
            const n = Number(id);
            setSelectedTagIds(prev => prev.length === 1 && prev[0] === n ? [] : [n]);
          }}
          onContextMenu={(item, x, y) => openChipMenu({ id: Number(item.id), title: item.title }, 'tag', x, y)}
          extraChip={{ label: '+', onPress: () => setCreateChipModal({ visible: true, type: 'tag' }) }}
          editing={chipEditing}
        />
        )}
      </View>
      
      {/* Continue Reading Section - outside scroll area */}
      {showContinueReading && (
        <View style={{ marginHorizontal: Spacing.base }}>
          <ContinueSection
            title="Continue Reading"
            minimized={continueSectionMinimized}
            items={recentSeries.map((s: any): ContinueItem => ({
              id: s.seriesId || s.id,
              title: s.localizedName || s.name,
              subtitle: s.libraryName,
              coverUrl: kavitaAPI.getSeriesCoverUrl(s.seriesId || s.id),
              progress: s.pages > 0 ? (s.pagesRead / s.pages) * 100 : 0,
            }))}
            onPressItem={(item) => router.push(`/series/${item.id}`)}
            onContextMenu={(item, x, y) => openMenu(Number(item.id), item.title, x, y)}
          />
        </View>
      )}

      <View style={{ flex: 1, marginHorizontal: Spacing.base }}>
        <FlatList
          ref={flatListRef}
          key={numColumns}
          data={displaySeries}
          keyExtractor={(item) => item.id.toString()}
          numColumns={numColumns}
          contentContainerStyle={{ paddingBottom: 80, backgroundColor: 'transparent' }}
          columnWrapperStyle={{ paddingHorizontal: Spacing.base, gap: Spacing.sm, marginBottom: Spacing.sm }}
        onScroll={(e) => { 
          scrollPositionRef.current = e.nativeEvent.contentOffset.y;
          // Minimize continue section when scrolling starts
          if (e.nativeEvent.contentOffset.y > 10 && !continueSectionMinimized) {
            setContinueSectionMinimized(true);
          } else if (e.nativeEvent.contentOffset.y <= 10 && continueSectionMinimized) {
            setContinueSectionMinimized(false);
          }
        }}
        scrollEventThrottle={100}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.3}
        ListHeaderComponent={
          seriesLoading && recentSeries.length > 0 ? <ActivityIndicator color={colors.accent} /> : null
        }
        ListEmptyComponent={
          (seriesLoading || loading) && series.length === 0 ? (
            // Skeleton grid — same footprint as real cards so layout doesn't jump
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: Spacing.base, gap: Spacing.sm }}>
              {Array.from({ length: (numColumns || 3) * 3 }).map((_, i) => (
                <View key={i} style={{
                  width: cardWidth,
                  height: Math.round(cardWidth * 1.55),
                  backgroundColor: colors.surface,
                  borderRadius: Radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  opacity: 0.6,
                }} />
              ))}
            </View>
          ) : !seriesLoading && !loading ? (
            <View style={{ alignItems: 'center', paddingTop: 40, paddingHorizontal: Spacing.xl, gap: Spacing.md }}>
              <Ionicons name="library-outline" size={48} color={colors.textMuted} />
              <Text style={{ fontSize: Typography.xl, fontWeight: Typography.bold, color: colors.textPrimary }}>No series found</Text>
              <Text style={{ fontSize: Typography.base, color: colors.textSecondary, textAlign: 'center', lineHeight: 22 }}>
                {hasActiveFilter
                  ? 'Try different filters or clear them to see all series.'
                  : 'Your Kavita library appears to be empty. Try scanning for new files.'}
              </Text>
              {!hasActiveFilter && (
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accent, borderRadius: Radius.md, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, marginTop: Spacing.sm }}
                  onPress={async () => {
                    try {
                      if (selectedLibraryIds.length === 1) {
                        await kavitaAPI.scanLibrary(selectedLibraryIds[0]);
                      } else {
                        await kavitaAPI.scanAllLibraries();
                      }
                      toast('Scan started — new books will appear shortly', 'success');
                      // Refresh after a short delay to let scan start
                      setTimeout(() => onRefresh(), 2000);
                    } catch (e: any) {
                      toast(e?.message || 'Scan failed', 'error');
                    }
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons name="refresh-outline" size={18} color={colors.textOnAccent} style={{ marginRight: 8 }} />
                  <Text style={{ color: colors.textOnAccent, fontSize: Typography.base, fontWeight: Typography.bold }}>Scan Library</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null
        }
        renderItem={renderSeriesCard}
      />
      </View>

      {/* Selection Toolbar */}
      {isSelectionMode && (
        <View style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: colors.surface,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          padding: Spacing.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          zIndex: 100,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
            <Text style={{ color: colors.textPrimary, fontWeight: Typography.semibold }}>
              {selectedIds.size} selected
            </Text>
            <TouchableOpacity onPress={selectAll}>
              <Text style={{ color: colors.accent, fontSize: Typography.sm }}>Select All</Text>
            </TouchableOpacity>
            {selectedIds.size > 0 && (
              <TouchableOpacity onPress={clearSelection}>
                <Text style={{ color: colors.textMuted, fontSize: Typography.sm }}>Clear</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
            {selectedIds.size > 0 && (
              <TouchableOpacity
                style={{
                  paddingHorizontal: Spacing.lg,
                  paddingVertical: Spacing.sm,
                  borderRadius: Radius.md,
                  backgroundColor: colors.accent,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                }}
                onPress={() => setShowBulkEditModal(true)}
              >
                <Ionicons name="pencil" size={16} color={colors.textOnAccent} />
                <Text style={{ color: colors.textOnAccent, fontWeight: Typography.semibold }}>
                  Edit {selectedIds.size} Series
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* Add padding at bottom when selection mode is active */}
      {isSelectionMode && <View style={{ height: 80 }} />}

      <SeriesContextMenu
        visible={ctxMenu.visible}
        seriesId={ctxMenu.seriesId}
        seriesName={ctxMenu.seriesName}
        position={ctxMenu.position}
        onClose={closeMenu}
        onOpenDetail={openDetail}
        onRenamed={(newName) => {
          // localizedName is the display override Kavita stores; update both
          // the grid and the continue-reading row so the new name shows
          // without waiting for a refetch.
          const ids = new Set<number | string>(
            [ctxMenu.seriesId, ...(ctxMenu.siblingIds ?? [])]
              .filter((v): v is number | string => v != null)
          );
          setSeries(prev => prev.map(s => ids.has(s.id) ? { ...s, localizedName: newName } : s));
          setRecentSeries(prev => prev.map(s => {
            const sid = (s as any).seriesId ?? s.id;
            return ids.has(sid) ? { ...s, localizedName: newName } : s;
          }));
        }}
        extraSeriesIds={ctxMenu.siblingIds}
      />

      <BulkEditModal
        visible={showBulkEditModal}
        seriesIds={Array.from(selectedIds)}
        allGenres={genres}
        allTags={tags}
        allCollections={collections}
        allAuthors={authors}
        onClose={() => setShowBulkEditModal(false)}
        onComplete={() => {
          clearSelection();
          exitSelectionMode();
          fetchMetadata(true);
          fetchSeries(0, true);
        }}
      />

      <GenreTagContextMenu
        visible={chipMenu.visible}
        itemId={chipMenu.itemId}
        itemTitle={chipMenu.itemTitle}
        itemType={chipMenu.itemType}
        position={chipMenu.position}
        onClose={closeChipMenu}
        onRemoved={() => { 
          // Optimistically remove from local state using chipMenu.itemId
          const id = chipMenu.itemId;
          if (id == null) return;
          if (chipMenu.itemType === 'genre') {
            setGenres(prev => prev.filter(g => g.id !== id));
            setSelectedGenreIds(prev => prev.filter(x => x !== id));
          } else if (chipMenu.itemType === 'author') {
            setAuthors(prev => prev.filter(a => a.id !== id));
            setSelectedAuthorIds(prev => prev.filter(x => x !== id));
          } else {
            setTags(prev => prev.filter(t => t.id !== id));
            setSelectedTagIds(prev => prev.filter(x => x !== id));
          }
          closeChipMenu(); 
          fetchMetadata(true); 
          fetchSeries(0, true); 
        }}
        onAdded={() => {
          // Refresh to show updated counts
          fetchMetadata(true);
          fetchSeries(0, true);
        }}
        allSeries={series.map(s => ({ id: s.id, name: s.localizedName || s.name }))}
      />

      <CreateChipModal
        visible={createChipModal.visible}
        type={createChipModal.type}
        allSeries={series}
        onClose={() => setCreateChipModal(prev => ({ ...prev, visible: false }))}
        onCreated={(name) => { 
          // Optimistically add to local state with a temporary ID
          const tempId = Date.now();
          if (createChipModal.type === 'genre') {
            setGenres(prev => [...prev, { id: tempId, title: name } as Genre]);
          } else {
            setTags(prev => [...prev, { id: tempId, title: name } as Tag]);
          }
          // Force a fresh metadata fetch so the temp id is replaced with the
          // server-assigned id and the new genre/tag appears reliably.
          fetchMetadata(true); 
          fetchSeries(0, true); 
        }}
      />
    </View>
  );
}
