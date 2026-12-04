import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, FlatList, Image, TouchableOpacity,
  ActivityIndicator, RefreshControl, DeviceEventEmitter, Platform, ScrollView, useWindowDimensions
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LibraryFactory } from '../../services/LibraryFactory';
import { LibraryItem } from '../../services/LibraryProvider';
import { absAPI } from '../../services/audiobookshelfAPI';
import { useAudioPlayer } from '../../contexts/AudioPlayerContext';
import { Colors, Typography, Spacing, Radius } from '../../constants/theme';
import TabHeader from '../../components/TabHeader';
import { useTheme } from '../../contexts/ThemeContext';
import GenreTagContextMenu, { ChipType } from '../../components/GenreTagContextMenu';
import SeriesContextMenu from '../../components/SeriesContextMenu';
import { useSeriesContextMenu } from '../../hooks/useSeriesContextMenu';
import { ContinueSection, ContinueItem } from '../../components/ContinueSection';
import { AudiobookCard } from '../../components/AudiobookCard';
import { FilterDropdown, FilterPill } from '../../components/FilterDropdowns';
import { FilterRowNoLabel } from '../../components/FilterComponents';
import { useGridColumns } from '../../hooks/useGridColumns';
import SearchBar, { FILTER_BAR_INSET } from '../../components/SearchBar';
import ABSBulkEditModal from '../../components/ABSBulkEditModal';

interface FilterItem {
  id: string;
  title: string;
}

function formatDuration(seconds: number): string {
  if (!seconds) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export default function AudiobooksScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { nowPlaying, isPlaying, play, togglePlayPause } = useAudioPlayer();
  const { numColumns, cardWidth } = useGridColumns();
  const { ctx: ctxMenu, openMenu, closeMenu, openDetail } = useSeriesContextMenu();

  const [connected, setConnected] = useState(true);
  const [libraries, setLibraries] = useState<any[]>([]);
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [allItems, setAllItems] = useState<LibraryItem[]>([]); // For filtering
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);

  // Filter states
  const [genres, setGenres] = useState<FilterItem[]>([]);
  const [, setAuthors] = useState<FilterItem[]>([]);
  const [tags, setTags] = useState<FilterItem[]>([]);
  const [collections, setCollections] = useState<FilterItem[]>([]);
  const [selectedGenreIds, setSelectedGenreIds] = useState<string[]>([]);
  const [selectedAuthorIds, setSelectedAuthorIds] = useState<string[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedCollectionIds, setSelectedCollectionIds] = useState<string[]>([]);
  const [collectionItems, setCollectionItems] = useState<Set<string>>(new Set());
  const [openChipRow, setOpenChipRow] = useState<'genre' | 'tag' | null>(null);
  const [showContinueListening, setShowContinueListening] = useState(true);
  const [continueSectionMinimized, setContinueSectionMinimized] = useState(false);

  // Search + multi-select state
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const toggleSelection = useCallback((id: string | number) => {
    const sid = String(id);
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(sid)) next.delete(sid); else next.add(sid);
      return next;
    });
  }, []);

  const exitSelectionMode = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  // Chip context menu state
  const [chipMenu, setChipMenu] = useState<{
    visible: boolean;
    itemId: string | null;
    itemTitle: string;
    itemType: ChipType | null;
    position: { x: number; y: number };
  }>({ visible: false, itemId: null, itemTitle: '', itemType: null, position: { x: 0, y: 0 } });

  function openChipMenu(item: FilterItem, type: ChipType, x: number, y: number) {
    setChipMenu({ visible: true, itemId: item.id, itemTitle: item.title, itemType: type, position: { x, y } });
  }

  function closeChipMenu() {
    setChipMenu(prev => ({ ...prev, visible: false }));
  }

  // Extract unique genres, authors, and tags from items
  const extractFilters = useCallback((items: LibraryItem[]) => {
    const genreMap = new Map<string, string>();
    const authorMap = new Map<string, string>();
    const tagMap = new Map<string, string>();
    
    items.forEach(item => {
      // Extract genres from normalized provider fields (LibraryItem.genres/tags)
      const itemGenres = item.genres || [];
      itemGenres.forEach((g) => {
        const id = String(g.id);
        if (g.title && !genreMap.has(id)) {
          genreMap.set(id, g.title);
        }
      });

      // Extract tags from normalized provider fields
      const itemTags = item.tags || [];
      itemTags.forEach((t) => {
        const id = String(t.id);
        if (t.title && !tagMap.has(id)) {
          tagMap.set(id, t.title);
        }
      });
      
      // Extract author
      const author = item.author || (item as any).media?.metadata?.author;
      if (author && !authorMap.has(author)) {
        authorMap.set(author, author);
      }
    });
    
    const genreItems: FilterItem[] = Array.from(genreMap.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
    
    const authorItems: FilterItem[] = Array.from(authorMap.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
    
    const tagItems: FilterItem[] = Array.from(tagMap.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
    
    setGenres(genreItems);
    setAuthors(authorItems);
    setTags(tagItems);
  }, [])

  // Fetch collections from ABS
  const fetchCollections = useCallback(async () => {
    try {
      const absCollections = await absAPI.getCollections();
      const collectionItems: FilterItem[] = absCollections
        .map((c: any) => ({ id: c.id, title: c.name || c.title }))
        .sort((a: FilterItem, b: FilterItem) => a.title.localeCompare(b.title));
      setCollections(collectionItems);
    } catch {
      // Failed to fetch collections
    }
  }, []);

  // Fetch items in the selected collections (union across all selected ids)
  const fetchCollectionItems = useCallback(async (collectionIds: string[]) => {
    const itemIds = new Set<string>();
    await Promise.all(collectionIds.map(async (collectionId) => {
      try {
        const collection = await absAPI.getCollection(collectionId);
        // ABS returns items in .books or .items property
        const items = collection.books || collection.items || [];
        items.forEach((item: any) => {
          const id = item.id || item.libraryItemId;
          if (id) itemIds.add(String(id));
        });
      } catch { /* skip unreachable collection */ }
    }));
    setCollectionItems(itemIds);
  }, []);

  // Filter items based on selected filters
  const filterItems = useCallback((allItems: LibraryItem[]) => {
    let filtered = allItems;

    if (selectedCollectionIds.length > 0) {
      // When collections are selected, only show items in any of them
      filtered = filtered.filter(item => collectionItems.has(String(item.id)));
    }

    if (selectedGenreIds.length > 0) {
      const genreSet = new Set(selectedGenreIds);
      filtered = filtered.filter(item =>
        (item.genres || []).some(g => genreSet.has(String(g.id)))
      );
    }

    if (selectedTagIds.length > 0) {
      const tagSet = new Set(selectedTagIds);
      filtered = filtered.filter(item =>
        (item.tags || []).some(t => tagSet.has(String(t.id)))
      );
    }

    if (selectedAuthorIds.length > 0) {
      const authorSet = new Set(selectedAuthorIds);
      filtered = filtered.filter(item => {
        const author = item.author || (item as any).media?.metadata?.author;
        return author != null && authorSet.has(String(author));
      });
    }

    return filtered;
  }, [selectedGenreIds, selectedAuthorIds, selectedTagIds, selectedCollectionIds, collectionItems]);

  const fetchItems = useCallback(async (libraryId: string, pageNum: number, reset: boolean) => {
    try {
      if (searchQuery && reset) {
        // Server-side search across the whole ABS library
        const provider = LibraryFactory.getProvider('abs');
        const results = await (provider as any).searchLibraryItems(searchQuery);
        setAllItems(results);
        setItems(filterItems(results));
        extractFilters(results);
        setPage(0);
        setHasMore(false);
        return;
      }
      const provider = LibraryFactory.getProvider('abs');
      const data = await provider.getLibraryItems({ libraryId, page: pageNum, limit: 40 });
      
      if (reset) {
        setAllItems(data);
        setItems(filterItems(data));
        extractFilters(data);
      } else {
        // Use functional update to avoid dependency on allItems
        setAllItems(prev => {
          const newAllItems = [...prev, ...data];
          // Apply filters after state update
          setItems(filterItems(newAllItems));
          extractFilters(newAllItems);
          return newAllItems;
        });
      }
      setPage(pageNum);
      setHasMore(data.length === 40);
    } catch (e: any) {
      // Failed to fetch audiobook items
      const isNetworkError = !e.response && (e.code === 'ECONNABORTED' || e.message?.includes('Network Error') || e.message?.includes('timeout'));
      if (isNetworkError) {
        setNetworkError('Server unreachable. Check your connection or ABS server URL in Settings.');
      }
    } finally {
      setLoadingMore(false);
      setRefreshing(false);
      setLoading(false);
    }
  }, [extractFilters, filterItems, searchQuery]);

  // "All libraries" — ABS has no cross-library items endpoint, so merge each
  // library's first page client-side. Not paginated (hasMore stays false).
  const fetchAllItems = useCallback(async () => {
    try {
      const provider = LibraryFactory.getProvider('abs');
      const libs = await absAPI.getLibraries();
      const merged: any[] = [];
      for (const lib of libs) {
        const data = await provider.getLibraryItems({ libraryId: lib.id, page: 0, limit: 200 });
        if (Array.isArray(data)) merged.push(...data);
      }
      setAllItems(merged);
      setItems(filterItems(merged));
      extractFilters(merged);
      setPage(0);
      setHasMore(false);
    } catch {
      // Failed to fetch items across libraries
    } finally {
      setLoadingMore(false);
      setRefreshing(false);
      setLoading(false);
    }
  }, [extractFilters, filterItems]);

  const initialize = useCallback(async () => {
    setLoading(true);
    const provider = LibraryFactory.getProvider('abs');
    await provider.initialize();

    const isAuth = await provider.isAuthenticated();
    if (!isAuth) {
      setConnected(false);
      setLoading(false);
      return;
    }

    setConnected(true);
    try {
      // Libraries are still ABS specific for this tab's picker
      const { absAPI } = await import('../../services/audiobookshelfAPI');
      const libs = await absAPI.getLibraries();
      setLibraries(libs);

      const currentLib = selectedLibraryId && libs.some(l => l.id === selectedLibraryId)
        ? selectedLibraryId
        : libs[0]?.id ?? null;

      if (currentLib && currentLib !== selectedLibraryId) {
        setSelectedLibraryId(currentLib);
      }
      if (currentLib) {
        await fetchItems(currentLib, 0, true);
        // Fetch collections for the filter row
        fetchCollections();
      } else {
        setLoading(false);
      }
      setIsInitialized(true);
    } catch (err: any) {
      // Initialization error
      const isNetworkError = !err.response && (err.code === 'ECONNABORTED' || err.message?.includes('Network Error') || err.message?.includes('timeout'));
      if (isNetworkError) {
        setNetworkError('Server unreachable. Check your connection or ABS server URL in Settings.');
      }
      setConnected(false);
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Run only once on mount

  // Initial load on mount
  useEffect(() => {
    initialize();
  }, [initialize]);

  useFocusEffect(
    useCallback(() => {
      // Only refresh metadata on focus, don't reload everything
      setShowContinueListening(absAPI.isProgressTrackingEnabled());
    }, [isInitialized])
  );

  // Refresh when playback is stopped (to sync progress bars)
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('FOLIO_PLAYBACK_STOPPED', () => {
      if (selectedLibraryId) {
        fetchItems(selectedLibraryId, 0, true);
      } else {
        fetchAllItems();
      }
    });
    return () => sub.remove();
  }, [selectedLibraryId, fetchItems, fetchAllItems]);

  function onRefresh() {
    setNetworkError(null);
    setRefreshing(true);
    if (selectedLibraryId) {
      fetchItems(selectedLibraryId, 0, true);
    } else {
      fetchAllItems();
    }
  }

  function loadMore() {
    if (!hasMore || loadingMore || !selectedLibraryId) return;
    setLoadingMore(true);
    fetchItems(selectedLibraryId, page + 1, false);
  }

  // Multi-select toggle helpers for the filter dropdowns/chip rows
  const ABS_FILTER_SETTERS: Record<'collection' | 'genre' | 'tag' | 'author', React.Dispatch<React.SetStateAction<string[]>>> = {
    collection: setSelectedCollectionIds,
    genre: setSelectedGenreIds,
    tag: setSelectedTagIds,
    author: setSelectedAuthorIds,
  };

  function toggleAbsFilter(kind: 'collection' | 'genre' | 'tag' | 'author', idRaw: string | number) {
    const sid = String(idRaw);
    ABS_FILTER_SETTERS[kind](prev => prev.includes(sid) ? prev.filter(x => x !== sid) : [...prev, sid]);
  }

  function clearAbsFilter(kind: 'collection' | 'genre' | 'tag' | 'author') {
    ABS_FILTER_SETTERS[kind]([]);
  }

  // Edit mode for the genre/tag chip rows (× badges → context menu)
  const [chipEditing, setChipEditing] = useState(false);

  const hasActiveFilter = !!selectedLibraryId || selectedGenreIds.length > 0 || selectedAuthorIds.length > 0 ||
    selectedTagIds.length > 0 || selectedCollectionIds.length > 0;

  async function selectLibrary(idRaw: string | number | null) {
    const id = idRaw === null ? null : String(idRaw);
    if (id === selectedLibraryId) return;
    setSelectedLibraryId(id);
    setLoading(true);
    setItems([]);
    setAllItems([]);
    if (id) {
      await fetchItems(id, 0, true);
    } else {
      await fetchAllItems();
    }
  }

  // Apply filters when selection changes
  useEffect(() => {
    if (allItems.length > 0) {
      setItems(filterItems(allItems));
    }
  }, [selectedGenreIds, selectedAuthorIds, selectedTagIds, selectedCollectionIds, collectionItems, allItems, filterItems]);

  // Fetch collection items when collection selection changes
  useEffect(() => {
    if (selectedCollectionIds.length > 0) {
      fetchCollectionItems(selectedCollectionIds);
    } else {
      setCollectionItems(new Set());
    }
  }, [selectedCollectionIds, fetchCollectionItems]);

  // Continue listening: items with progress > 0 and < 100%
  const continueListening = useMemo(() => {
    const withProgress = allItems.filter(item => item.progress && item.progress > 0 && item.progress < 1)
      .sort((a, b) => (b.progress || 0) - (a.progress || 0))
      .slice(0, 10);
    console.log('[ContinueListening] Total items:', allItems.length, 'With progress:', withProgress.length, 'Sample progress values:', allItems.slice(0, 3).map(i => ({ title: i.title?.substring(0, 20), progress: i.progress })));
    return withProgress;
  }, [allItems]);

  // Show continue listening section if there are items with progress
  const shouldShowContinueListening = continueListening.length > 0;

  async function handlePlay(item: LibraryItem) {
    if (nowPlaying?.item.id === item.id) {
      await togglePlayPause();
    } else {
      // We need the full ABS item for the play context if possible, 
      // or the player should handle LibraryItem.
      // Currently play(item) expects ABSLibraryItem.
      // Let's check AudioPlayerContext.
      const { absAPI } = await import('../../services/audiobookshelfAPI');
      const fullItem = await absAPI.getLibraryItem(String(item.id));
      await play(fullItem);
    }
  }

  if (!connected && !loading) {
    return (
      <View style={[styles.notConfigured, { backgroundColor: colors.background }]}>
        <Ionicons name="headset-outline" size={64} color={colors.border} />
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Audiobookshelf not configured</Text>
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Add your server URL and API key in Settings → Audiobookshelf.</Text>
        <TouchableOpacity
          style={[styles.settingsBtn, { backgroundColor: colors.accent }]}
          onPress={() => router.push('/(tabs)/settings')}
        >
          <Text style={[styles.settingsBtnText, { color: colors.textOnAccent }]}>Go to Settings</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, {
      zIndex: 1,
      backgroundColor: Platform.OS === 'web' ? colors.overlay : colors.background,
    } as any]}>
      <TabHeader 
        title="Audiobooks" 
        count={items.length} 
        countLabel="items" 
        hasMore={hasMore} 
        serverName="Audiobookshelf"
      />

      <SearchBar
        value={searchInput}
        onChangeText={setSearchInput}
        placeholder="Search audiobooks…"
        inset={FILTER_BAR_INSET}
      />

      {networkError && items.length === 0 ? (
        <View style={[styles.centered, { padding: Spacing.xl }]}>
          <Ionicons name="cloud-offline-outline" size={64} color={colors.textMuted} />
          <Text style={{ color: colors.textSecondary, marginTop: Spacing.md, textAlign: 'center' }}>
            {networkError}
          </Text>
          <TouchableOpacity
            style={{
              marginTop: Spacing.lg,
              backgroundColor: colors.accent,
              paddingHorizontal: Spacing.xl,
              paddingVertical: Spacing.base,
              borderRadius: Radius.md,
            }}
            onPress={onRefresh}
          >
            <Text style={{ color: colors.background, fontWeight: '600' }}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.accent} size="large" />
        </View>
      ) : (
        <>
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
                selectedIds={selectedLibraryId ? [selectedLibraryId] : []}
                single
                onToggle={(id) => selectLibrary(String(id))}
                onClear={() => selectLibrary(null)}
              />
              <FilterDropdown
                kind="collection"
                items={collections}
                selectedIds={selectedCollectionIds}
                onToggle={(id) => toggleAbsFilter('collection', id)}
                onClear={() => clearAbsFilter('collection')}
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
                  selectLibrary(null);
                  setSelectedGenreIds([]);
                  setSelectedAuthorIds([]);
                  setSelectedTagIds([]);
                  setSelectedCollectionIds([]);
                  setSearchInput('');
                  setSearchQuery('');
                }} />
              )}
              {isSelectionMode ? (
                <FilterPill label="Done" icon="close-outline" active ghost onPress={exitSelectionMode} />
              ) : (
                <FilterPill label="Select" icon="checkmark-circle-outline" ghost onPress={() => setIsSelectionMode(true)} />
              )}
            </ScrollView>
            {openChipRow === 'genre' && (
            <FilterRowNoLabel
              label="Genre"
              items={genres}
              selectedId={selectedGenreIds[0] ?? null}
              onSelect={(id) => {
                if (id === null) { clearAbsFilter('genre'); return; }
                const s = String(id);
                setSelectedGenreIds(prev => prev.length === 1 && prev[0] === s ? [] : [s]);
              }}
              onContextMenu={(item, x, y) => openChipMenu(item, 'genre', x, y)}
              editing={chipEditing}
            />
            )}
            {openChipRow === 'tag' && (
            <FilterRowNoLabel
              label="Tag"
              items={tags}
              selectedId={selectedTagIds[0] ?? null}
              onSelect={(id) => {
                if (id === null) { clearAbsFilter('tag'); return; }
                const s = String(id);
                setSelectedTagIds(prev => prev.length === 1 && prev[0] === s ? [] : [s]);
              }}
              onContextMenu={(item, x, y) => openChipMenu(item, 'tag', x, y)}
              editing={chipEditing}
            />
            )}
          </View>

      {/* Continue Listening Section - outside scroll area */}
      {shouldShowContinueListening && (
        <View style={{ marginHorizontal: Spacing.base }}>
          <ContinueSection
            coverAspect={1}
            title="Continue Listening"
            minimized={continueSectionMinimized}
            items={continueListening.map((item): ContinueItem => ({
              id: item.id,
              title: item.title,
              subtitle: item.author,
              coverUrl: (LibraryFactory.getProvider('abs') as any).getCoverUrl?.(item.id) || '',
              progress: item.progress ? item.progress * 100 : 0,
            }))}
            onPressItem={(item) => router.push(`/audiobook/${item.id}`)}
          />
        </View>
      )}

        <View style={{ flex: 1, marginHorizontal: Spacing.base }}>
          <FlatList
            key={numColumns}
            data={items}
            keyExtractor={i => String(i.id)}
            numColumns={numColumns}
            contentContainerStyle={{ paddingBottom: 120, gap: Spacing.sm }}
            columnWrapperStyle={{ paddingHorizontal: Spacing.base, gap: Spacing.sm, marginBottom: Spacing.sm }}
          onScroll={(e) => {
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
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.accent} style={{ padding: Spacing.xl }} /> : null}
          ListHeaderComponent={null}
          ListEmptyComponent={
            <View style={[styles.centered, { gap: Spacing.md }]}>
              <Ionicons name="headset-outline" size={48} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>No audiobooks found</Text>
              <Text style={[styles.emptyText, { color: colors.textSecondary, textAlign: 'center' }]}>
                {selectedGenreIds.length > 0 || selectedAuthorIds.length > 0
                  ? 'Try clearing filters to see more results.'
                  : 'Your Audiobookshelf library appears to be empty. Try scanning for new files.'}
              </Text>
              {selectedGenreIds.length === 0 && selectedAuthorIds.length === 0 && (
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accent, borderRadius: Radius.md, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, marginTop: Spacing.sm }}
                  onPress={async () => {
                    try {
                      await absAPI.scanAllLibraries();
                      setTimeout(() => onRefresh(), 2000);
                    } catch {
                      // ABS Scan failed
                    }
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons name="refresh-outline" size={18} color={colors.textOnAccent} style={{ marginRight: 8 }} />
                  <Text style={{ color: colors.textOnAccent, fontSize: Typography.base, fontWeight: Typography.bold }}>Scan Library</Text>
                </TouchableOpacity>
              )}
            </View>
          }
          renderItem={({ item }: { item: LibraryItem }) => (
            <AudiobookCard
              item={item}
              cardWidth={cardWidth}
              onPress={() => {
                if (isSelectionMode) {
                  toggleSelection(item.id);
                } else {
                  router.push(`/audiobook/${item.id}`);
                }
              }}
              onPlay={() => { if (!isSelectionMode) handlePlay(item); }}
              isPlaying={isPlaying && nowPlaying?.item.id === item.id}
              onContextMenu={(id, title, x, y) => {
                if (isSelectionMode && selectedIds.size > 0) {
                  setShowBulkEditModal(true);
                } else {
                  openMenu(id, title, x, y, 'abs');
                }
              }}
            />
          )}
        />
        </View>
      </>
      )}

      {/* Selection toolbar */}
      {isSelectionMode && (
        <View style={{
          position: 'absolute',
          bottom: 0, left: 0, right: 0,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: Spacing.lg,
          paddingVertical: Spacing.md,
          backgroundColor: colors.surface,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        }}>
          <Text style={{ color: colors.textSecondary, fontSize: Typography.sm }}>
            {selectedIds.size} selected
          </Text>
          <View style={{ flexDirection: 'row', gap: Spacing.md }}>
            <TouchableOpacity onPress={() => setSelectedIds(new Set(items.map(i => String(i.id))))}>
              <Text style={{ color: colors.accent, fontWeight: Typography.semibold }}>All</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{
                backgroundColor: selectedIds.size > 0 ? colors.accent : colors.border,
                paddingHorizontal: Spacing.lg,
                paddingVertical: Spacing.sm,
                borderRadius: Radius.md,
                opacity: selectedIds.size > 0 ? 1 : 0.5,
              }}
              disabled={selectedIds.size === 0}
              onPress={() => setShowBulkEditModal(true)}
            >
              <Text style={{ color: colors.textOnAccent, fontWeight: Typography.semibold }}>
                Edit Tags/Genres
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
      {isSelectionMode && <View style={{ height: 80 }} />}

      <ABSBulkEditModal
        visible={showBulkEditModal}
        items={items.filter(i => selectedIds.has(String(i.id)))}
        allGenres={genres}
        allTags={tags}
        onClose={() => setShowBulkEditModal(false)}
        onComplete={({ kind, names }) => {
          // Merge applied labels into local state — avoids a full library reload
          const ids = new Set(selectedIds);
          const field = kind === 'tags' ? 'tags' : 'genres';
          const merge = (list: LibraryItem[]) => list.map(it => {
            if (!ids.has(String(it.id))) return it;
            const existing = it[field] ?? [];
            const additions = names
              .filter(n => !existing.some(x => x.title === n || x.id === n))
              .map(n => ({ id: n, title: n }));
            return additions.length ? { ...it, [field]: [...existing, ...additions] } : it;
          });
          const merged = merge(allItems);
          setAllItems(merged);
          setItems(filterItems(merged));
          extractFilters(merged);
          exitSelectionMode();
        }}
      />

      <GenreTagContextMenu
        visible={chipMenu.visible}
        provider="abs"
        itemId={chipMenu.itemId}
        itemTitle={chipMenu.itemTitle}
        itemType={chipMenu.itemType}
        position={chipMenu.position}
        onClose={closeChipMenu}
        onRemoved={() => {
          const id = chipMenu.itemId;
          if (id == null) return;
          if (chipMenu.itemType === 'genre') {
            setGenres(prev => prev.filter(g => g.id !== id));
            setSelectedGenreIds(prev => prev.filter(x => x !== id));
          } else {
            setTags(prev => prev.filter(t => t.id !== id));
            setSelectedTagIds(prev => prev.filter(x => x !== id));
          }
          closeChipMenu();
          if (selectedLibraryId) fetchItems(selectedLibraryId, 0, true);
        }}
        onAdded={() => {
          // Renamed: the old name no longer exists, so drop it from the filter.
          const id = chipMenu.itemId;
          if (chipMenu.itemType === 'genre') setSelectedGenreIds(prev => prev.filter(x => x !== id));
          else setSelectedTagIds(prev => prev.filter(x => x !== id));
          closeChipMenu();
          if (selectedLibraryId) fetchItems(selectedLibraryId, 0, true);
        }}
      />

      <SeriesContextMenu
        visible={ctxMenu.visible}
        seriesId={ctxMenu.seriesId}
        seriesName={ctxMenu.seriesName}
        position={ctxMenu.position}
        onClose={closeMenu}
        onOpenDetail={openDetail}
        provider={ctxMenu.provider}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 60,
    gap: Spacing.sm,
  },
  notConfigured: {
    flex: 1,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    gap: Spacing.md,
  },
  emptyTitle: {
    fontSize: Typography.lg,
    fontWeight: Typography.bold,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: Typography.base,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: Spacing.xl,
  },
  settingsBtn: {
    marginTop: Spacing.md,
    backgroundColor: Colors.accent,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: Radius.md,
  },
  settingsBtnText: {
    fontSize: Typography.base,
    fontWeight: Typography.bold,
    color: Colors.textOnAccent,
  },
  card: {
    borderRadius: Radius.md,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  // Web hover effect placeholder - real styling via CSS class
  cardHover: {} as any,
});
