import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { SearchFactory } from '../../services/SearchFactory';
import { kavitaAPI } from '../../services/kavitaAPI';
import { absAPI } from '../../services/audiobookshelfAPI';
import { SeriesCard } from '../../components/SeriesCard';
import { ContinueSection, ContinueItem } from '../../components/ContinueSection';
import SeriesContextMenu from '../../components/SeriesContextMenu';
import { useSeriesContextMenu } from '../../hooks/useSeriesContextMenu';
import SearchBar from '../../components/SearchBar';
import { useCoverVersion } from '../../services/coverVersion';
import TabHeader from '../../components/TabHeader';
import { useGridColumns } from '../../hooks/useGridColumns';
import { useTheme } from '../../contexts/ThemeContext';
import { Typography, Spacing } from '../../constants/theme';
import { Ionicons } from '@expo/vector-icons';

export default function HomeScreen() {
  const router = useRouter();
  // Re-render Continue Reading covers after an upload (URLs carry per-series tokens).
  useCoverVersion();
  const { colors } = useTheme();
  const { numColumns, cardWidth } = useGridColumns();
  const { ctx: ctxMenu, openMenu, closeMenu, openDetail } = useSeriesContextMenu();

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [continueReading, setContinueReading] = useState<any[]>([]);
  const [continueListening, setContinueListening] = useState<any[]>([]);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadContinueRows = useCallback(async () => {
    // Continue Reading — Kavita on-deck series
    try {
      const value: any = await kavitaAPI.getOnDeckSeries();
      const arr: any[] = Array.isArray(value) ? value : (value as any)?.items ?? [];
      setContinueReading(arr.slice(0, 10));
    } catch {
      // leave previous state
    }

    // Continue Listening — ABS items with active progress
    try {
      const items = await absAPI.getInProgressItems(10);
      setContinueListening(items);
    } catch {
      // leave previous state
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadContinueRows();
    }, [loadContinueRows])
  );

  useEffect(() => {
    if (!searchQuery) {
      setResults([]);
      setSearched(false);
      setSearching(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    SearchFactory.globallySearch(searchQuery)
      .then(r => {
        if (searchSeqRef.current !== seq) return;
        setResults(r);
        setSearched(true);
      })
      .catch(() => {
        if (searchSeqRef.current !== seq) return;
        setResults([]);
        setSearched(true);
      })
      .finally(() => {
        if (searchSeqRef.current === seq) setSearching(false);
      });
  }, [searchQuery]);

  const readingItems: ContinueItem[] = continueReading.map((s: any) => ({
    id: s.seriesId || s.id,
    title: s.localizedName || s.name,
    subtitle: s.libraryName,
    coverUrl: kavitaAPI.getSeriesCoverUrl(s.seriesId || s.id),
    progress: s.pages > 0 ? (s.pagesRead / s.pages) * 100 : 0,
  }));

  const listeningItems: ContinueItem[] = continueListening.map((item: any) => ({
    id: item.id,
    title: item.media?.metadata?.title ?? 'Unknown',
    subtitle: item.media?.metadata?.authorName,
    coverUrl: absAPI.getCoverUrl(item.id),
    progress: (item.userMediaProgress?.progress ?? item.mediaProgress?.progress ?? 0) * 100,
  }));

  const handleOpenMenu = (seriesId: string | number, seriesName: string, x: number, y: number, provider: 'kavita' | 'abs' = 'kavita') => {
    const normalizedId = provider === 'kavita' && typeof seriesId === 'string'
      ? parseInt(seriesId, 10)
      : seriesId;
    if (normalizedId === null || normalizedId === undefined || normalizedId === '') return;
    openMenu(normalizedId, seriesName, x, y, provider);
  };

  const openItem = (item: any) => {
    router.push(item.provider === 'abs' ? `/audiobook/${item.id}` : `/series/${item.id}`);
  };

  const hasContinueRows = readingItems.length > 0 || listeningItems.length > 0;

  return (
    <View style={[styles.container, {
      backgroundColor: Platform.OS === 'web' ? 'rgba(5, 6, 15, 0.15)' : colors.background,
    } as any]}>
      <TabHeader
        title="Home"
        count={searched ? results.length : undefined}
        countLabel="results"
      />
      <View style={{ height: Spacing.md }} />

      <SearchBar
        value={searchInput}
        onChangeText={setSearchInput}
        placeholder="Search your whole library…"
      />
      <View style={{ height: Spacing.md }} />

      {searchQuery ? (
        <>
          {searching && (
            <View style={styles.centered}>
              <ActivityIndicator color={colors.accent} />
            </View>
          )}
          {!searching && searched && results.length === 0 && (
            <View style={styles.centered}>
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>No results</Text>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Try a different title, author, or genre.</Text>
            </View>
          )}
          <FlatList
            key={numColumns}
            data={results}
            keyExtractor={(item, index) => (item?.id || index).toString()}
            contentContainerStyle={styles.list}
            numColumns={numColumns}
            columnWrapperStyle={numColumns > 1 ? { gap: Spacing.sm } : undefined}
            renderItem={({ item }) => (
              <View style={{ flex: 1 }}>
                <SeriesCard
                  series={item}
                  onPress={() => openItem(item)}
                  onContextMenu={handleOpenMenu}
                  cardWidth={cardWidth}
                />
              </View>
            )}
          />
        </>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
          {readingItems.length > 0 && (
            <View style={{ marginHorizontal: Spacing.base }}>
              <ContinueSection
                title="Continue Reading"
                variant="tall"
                items={readingItems}
                onPressItem={(item) => router.push(`/series/${item.id}`)}
                onContextMenu={(item, x, y) => openMenu(Number(item.id), item.title, x, y, 'kavita')}
              />
            </View>
          )}
          {listeningItems.length > 0 && (
            <View style={{ marginHorizontal: Spacing.base }}>
              <ContinueSection
                title="Continue Listening"
                variant="tall"
                coverAspect={1}
                items={listeningItems}
                onPressItem={(item) => router.push(`/audiobook/${item.id}`)}
                onContextMenu={(item, x, y) => openMenu(item.id, item.title, x, y, 'abs')}
              />
            </View>
          )}
          {!hasContinueRows && (
            <View style={styles.centered}>
              <Ionicons name="home-outline" size={56} color={colors.border} />
              <Text style={[styles.emptyText, { color: colors.textSecondary, marginTop: Spacing.md, textAlign: 'center' }]}>
                Search above to find anything in your library, or jump to EBooks / Audiobooks.
              </Text>
            </View>
          )}
        </ScrollView>
      )}

      <SeriesContextMenu {...ctxMenu} onClose={closeMenu} onOpenDetail={openDetail} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingHorizontal: Spacing.base, paddingBottom: 100 },
  centered: { alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing.xxl, paddingHorizontal: Spacing.xl, gap: Spacing.sm },
  emptyTitle: { fontSize: Typography.xl, fontWeight: Typography.bold },
  emptyText: { fontSize: Typography.base, textAlign: 'center', lineHeight: 22 },
});
