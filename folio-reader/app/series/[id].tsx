import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
  TextInput,
  Alert,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '@/contexts/ThemeContext';
import { Typography, Spacing, Radius, type ColorScheme, getGenreChipColors } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';

// Hooks & Services
import { useLibraryItem } from '@/hooks/useLibraryItem';
import { kavitaAPI, pickBestFile, BookTocEntry } from '@/services/kavitaAPI';
import { LibraryVolume, LibraryChapter, LibrarySeriesDetail } from '@/services/LibraryProvider';
import { useAudioPlayer } from '@/contexts/AudioPlayerContext';
import { absAPI, ABSLibraryItem } from '@/services/audiobookshelfAPI';
import { LibraryFactory } from '@/services/LibraryFactory';
import { isKavitaSentinel, realNumber, KAVITA_SPECIAL_VOLUME } from '@/services/kavitaSentinels';
import { groupChaptersForDisplay, formatBadge, flattenTocEntries, type ChapterRef, type ChapterRow } from '@/services/chapterGrouping';
import { normalizeSeriesName } from '@/services/seriesGrouping';
import { goBack } from '@/services/navigation';

// Modular Components
import { CoverPickerModal } from '@/components/modals/CoverPickerModal';
import { MetadataSearchModal } from '@/components/modals/MetadataSearchModal';
import { EditMetadataModal } from '@/components/modals/EditMetadataModal';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Numeric sort key for a chapter — prefers server ordering fields over parsing `number`. */
function chapterOrderKey(ch: LibraryChapter): number {
  if (typeof ch.sortOrder === 'number' && !Number.isNaN(ch.sortOrder)) return ch.sortOrder;
  if (typeof ch.minNumber === 'number' && !Number.isNaN(ch.minNumber)) return ch.minNumber;
  const parsed = parseFloat(String(ch.number));
  return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
}

/** Flatten volumes into a chapter list, sorted within each volume (server order preserved). */
export function flatChapters(volumes: LibraryVolume[]) {
  const result: { chapter: LibraryChapter; volume: LibraryVolume }[] = [];
  volumes.forEach((vol) => {
    const sorted = [...(vol.chapters || [])].sort((a, b) => {
      // Specials (prologues, extras) always sort last within a volume
      if (!!a.isSpecial !== !!b.isSpecial) return a.isSpecial ? 1 : -1;
      const d = chapterOrderKey(a) - chapterOrderKey(b);
      if (d !== 0) return d;
      return String(a.title || '').localeCompare(String(b.title || ''));
    });
    sorted.forEach((ch) => result.push({ chapter: ch, volume: vol }));
  });
  return result;
}

/** Human-readable chapter label: title, else range, else normalized number.
 *  Kavita's ±100000 placeholders are never shown. */
export function chapterLabel(chapter: LibraryChapter): string {
  const title = chapter.title?.trim();
  if (title && !isKavitaSentinel(title)) return title;
  const range = chapter.range?.trim();
  if (range && !isKavitaSentinel(range) && !range.split('-').some(isKavitaSentinel)) return `Chapters ${range}`;
  const num = realNumber(chapter.number);
  return num != null ? `Chapter ${num}` : 'Chapter';
}

/** Display label for a chapter's size — word count for reflowable formats
 *  (Kavita's EPUB/MOBI page counts are word-estimates, not real pagination). */
function chapterSizeLabel(chapter: LibraryChapter): string | null {
  const reflowable = chapter.format === 3 || chapter.format === 9; // Epub / AZW3-MOBI
  const wc = chapter.wordCount ?? 0;
  if (reflowable && wc > 0) {
    return wc >= 1000 ? `~${Math.round(wc / 1000)}k words` : `${wc} words`;
  }
  return chapter.pages > 0 && !isKavitaSentinel(chapter.pages) ? `${chapter.pages} pages` : null;
}

/** Volume header text — null for Kavita's loose-files volume (-100000);
 *  "Specials" for its specials volume (100000). */
function volumeLabel(volume: LibraryVolume): string | null {
  const name = volume.name?.trim();
  const isSpecials = Number(volume.number) === KAVITA_SPECIAL_VOLUME || Number(name) === KAVITA_SPECIAL_VOLUME;
  if (isSpecials) return 'Specials';
  if (name && !isKavitaSentinel(name) && !/^-\d+(\.\d+)?$/.test(name)) return name;
  const n = realNumber(volume.number);
  return n != null ? `Volume ${n}` : null;
}

/** Progress fraction for resume/row display — EPUBs with pages=0 count as
 *  "opened" once any progress is recorded. */
function chapterPct(chapter: LibraryChapter): number {
  return chapter.pages > 0
    ? chapter.pagesRead / chapter.pages
    : (chapter.pagesRead > 0 ? 1 : 0);
}

/** Row progress = best progress across format variants (finishing the book in
 *  any format counts as done). */
function rowPct(row: ChapterRow): number {
  return Math.max(...row.variants.map(v => chapterPct(v.chapter)));
}

/** Pick first unfinished row, or the last row if everything is done. */
function pickResumeRow(rows: ChapterRow[]): ChapterRow | null {
  if (rows.length === 0) return null;
  for (const row of rows) {
    if (rowPct(row) < 1) return row;
  }
  return rows[rows.length - 1];
}

// ── Description renderer — HTML on web, plain text on native ──────────────────

function DescriptionText({ html, expanded, style }: { html: string; expanded: boolean; style: any }) {
  if (Platform.OS === 'web') {
    return (
      <div
        style={{
          fontSize: style.fontSize ?? 15,
          lineHeight: typeof style.lineHeight === 'number' ? `${style.lineHeight}px` : '1.55',
          color: style.color,
          overflow: 'hidden',
          ...(expanded ? {} : {
            display: '-webkit-box',
            WebkitLineClamp: 4,
            WebkitBoxOrient: 'vertical',
          }),
        } as any}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  const plain = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return <Text style={style} numberOfLines={expanded ? undefined : 4}>{plain}</Text>;
}

// ── Main Screen ────────────────────────────────────────────────────────────────

export default function SeriesDetailScreen() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { id, type = 'kavita', siblings } = useLocalSearchParams<{ id: string; type: 'kavita' | 'abs'; siblings?: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 700;

  const { data: detail, loading, error, provider, refresh } = useLibraryItem(id, type);

  const [editVisible, setEditVisible] = useState(false);
  const [coverPickerVisible, setCoverPickerVisible] = useState(false);
  const [metaSearchVisible, setMetaSearchVisible] = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [coverKey, setCoverKey] = useState(0);
  const [matchingAudiobook, setMatchingAudiobook] = useState<ABSLibraryItem | null>(null);
  const [searchingAudiobook, setSearchingAudiobook] = useState(false);
  const [tocEntries, setTocEntries] = useState<BookTocEntry[] | null>(null);
  const [tocLoading, setTocLoading] = useState(false);
  const [siblingDetails, setSiblingDetails] = useState<LibrarySeriesDetail[]>([]);
  const { play } = useAudioPlayer();

  // Inline editing state
  const [editingTitle, setEditingTitle] = useState(false);
  const [editingAuthor, setEditingAuthor] = useState(false);
  const [editTitleValue, setEditTitleValue] = useState('');
  const [editAuthorValue, setEditAuthorValue] = useState('');
  const [saving, setSaving] = useState(false);

  // Format-variant sibling series (EPUB vs PDF of the same book are separate
  // Kavita series). Ids come from the grid's `siblings` param, or are
  // discovered by name+library when the page is opened another way.
  useEffect(() => {
    if (type !== 'kavita' || !detail) {
      setSiblingDetails([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        let ids = (siblings ?? '').split(',').map(s => s.trim()).filter(Boolean);
        if (ids.length === 0) {
          const found = await kavitaAPI.searchSeriesByName(detail.name, 0, 50);
          const norm = normalizeSeriesName(detail.name);
          ids = (found ?? [])
            .filter(s => s.id !== Number(id) && s.libraryId === detail.libraryId
              && normalizeSeriesName(s.name) === norm)
            .map(s => String(s.id));
        }
        const details = await Promise.all(
          ids.slice(0, 10).map(sid =>
            provider.getSeriesDetail(sid).catch(() => null)
          )
        );
        if (!cancelled) setSiblingDetails(details.filter((d): d is LibrarySeriesDetail => !!d));
      } catch {
        if (!cancelled) setSiblingDetails([]);
      }
    })();
    return () => { cancelled = true; };
  }, [type, detail?.id, detail?.name, detail?.libraryId, siblings, provider]);

  // Chapters from this series plus any format-variant siblings, tagged with
  // their owning series so the reader opens the right one.
  const chapterRefs = useMemo<ChapterRef[]>(() => {
    if (!detail?.volumes) return [];
    const own = flatChapters(detail.volumes).map(r => ({ ...r, seriesId: detail.id }));
    const sib = siblingDetails.flatMap(sd =>
      flatChapters(sd.volumes ?? []).map(r => ({ ...r, seriesId: sd.id }))
    );
    return [...own, ...sib];
  }, [detail, siblingDetails]);

  // Collapse identical-file duplicates and merge format variants (epub+pdf…)
  const rows = useMemo(
    () => groupChaptersForDisplay(chapterRefs, { mergeAcrossVolumes: siblingDetails.length > 0 }),
    [chapterRefs, siblingDetails.length]
  );

  // For single-book series, fetch TOC to show actual chapters
  // PDFs have actual page counts (100+), EPUBs typically have 0-1 pages per chapter
  useEffect(() => {
    if (type !== 'kavita' || rows.length !== 1) {
      setTocEntries(null);
      return;
    }

    // Only EPUBs have a jumpable outline — PDF page anchors aren't supported
    // by the PDF reader, so don't fetch a TOC that can't be used.
    const epubRef = rows[0].variants.find(v => v.chapter.format === 3);
    if (!epubRef) {
      setTocEntries(null);
      return;
    }
    const chapterId = epubRef.chapter.id;
    if (!chapterId || tocLoading) return;

    setTocLoading(true);
    kavitaAPI.getBookToc(Number(chapterId))
      .then(toc => {
        if (toc && toc.length > 0) {
          setTocEntries(toc);
        } else {
          setTocEntries(null);
        }
      })
      .catch(() => setTocEntries(null))
      .finally(() => setTocLoading(false));
  }, [rows, type]);
  const resumeRow = useMemo(() => pickResumeRow(rows), [rows]);
  // Flattened TOC for single-file books — real chapters instead of one file row
  const flatToc = useMemo(() => flattenTocEntries(tocEntries), [tocEntries]);
  // Total words across rows; per row take the max across format variants so
  // EPUB+PDF of the same book isn't double-counted.
  const totalWords = useMemo(() => rows.reduce((sum, row) =>
    sum + Math.max(...row.variants.map(v => v.chapter.wordCount ?? 0)), 0), [rows]);
  // The variant "Read" opens by default: whichever has the most progress.
  // On a fresh book (no progress anywhere) prefer EPUB — the reflowable
  // reader beats the PDF iframe.
  const resume = useMemo<ChapterRef | null>(() => {
    if (!resumeRow) return null;
    const best = resumeRow.variants.reduce((a, b) =>
      chapterPct(a.chapter) >= chapterPct(b.chapter) ? a : b
    );
    if (chapterPct(best.chapter) === 0) {
      const epub = resumeRow.variants.find(v => v.chapter.format === 3);
      if (epub) return epub;
    }
    return best;
  }, [resumeRow]);

  // Format chips select which variant "Read" opens — they don't navigate.
  const [formatPick, setFormatPick] = useState<number | string | null>(null);
  const readTarget = useMemo<ChapterRef | null>(() => {
    if (!resumeRow) return null;
    return resumeRow.variants.find(v => v.chapter.id === formatPick) ?? resume;
  }, [resumeRow, formatPick, resume]);

  const overallProgress = useMemo(() => {
    const volumes = [
      ...(detail?.volumes ?? []),
      ...siblingDetails.flatMap(s => s.volumes ?? []),
    ];
    const totalPages = volumes.reduce((s, v) => s + (v.pages || 0), 0);
    const pagesRead = volumes.reduce((s, v) => s + (v.pagesRead || 0), 0);
    return totalPages > 0 ? Math.round((pagesRead / totalPages) * 100) : 0;
  }, [detail, siblingDetails]);

  const coverUrl = useMemo(() => {
    if (!detail) return '';
    
    // Pass true to enable cache busting with timestamp, then append v= for coverKey
    return provider.getCoverUrl(detail.id, true) + `&v=${coverKey}`;
  }, [detail, provider, coverKey]);

  const authors = detail?.authorName || '';
  const displayName = detail?.localizedName || detail?.name || '';

  // Search for matching audiobook when viewing an ebook
  useEffect(() => {
    if (type === 'kavita' && detail?.name) {
      setSearchingAudiobook(true);
      const absProvider = LibraryFactory.getProvider('abs');
      absProvider.search(detail.name).then(results => {
        // Look for exact or close match
        const match = results.find(r => 
          r.title.toLowerCase() === detail.name!.toLowerCase() ||
          r.title.toLowerCase().includes(detail.name!.toLowerCase())
        );
        if (match) {
          // Fetch full item details
          absAPI.getLibraryItem(String(match.id)).then(item => {
            setMatchingAudiobook(item);
          }).catch(() => setMatchingAudiobook(null));
        } else {
          setMatchingAudiobook(null);
        }
        setSearchingAudiobook(false);
      }).catch(() => {
        setMatchingAudiobook(null);
        setSearchingAudiobook(false);
      });
    }
  }, [type, detail?.name, detail?.id]);

  const handlePlayAudiobook = async () => {
    if (!matchingAudiobook) return;
    try {
      await play(matchingAudiobook);
    } catch (e) {
      console.error('Failed to play audiobook:', e);
    }
  };

  function openChapter(ref: ChapterRef) {
    const { chapter, volume } = ref;
    const navParams = {
      chapterId: chapter.id,
      volumeId: volume.id,
      seriesId: ref.seriesId ?? id,
      libraryId: detail?.libraryId,
      title: displayName,
    };

    // Route to correct reader based on format:
    // 1 = Archive/CBZ/CBR, 3 = EPUB, 4 = PDF
    let pathname: string;
    if (chapter.format === 4) {
      pathname = '/reader/pdf';
    } else if (chapter.format === 1) {
      pathname = '/reader/image';
    } else {
      pathname = '/reader/epub';
    }
    router.push({ pathname, params: navParams });
  }

  function handleRead() {
    if (readTarget) {
      openChapter(readTarget);
    }
  }

  if (loading && !detail) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  if (error || !detail) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>{error || 'Could not load series.'}</Text>
        <TouchableOpacity onPress={() => goBack(router, '/(tabs)/ebooks')}>
          <Text style={styles.backLink}>&larr; Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header with back button - matches ebook reader style */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => goBack(router, '/(tabs)/ebooks')}>
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.headerTitle} numberOfLines={1}>{displayName}</Text>
        </View>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={isLargeScreen ? styles.heroRow : styles.heroSmall}>
          {/* Cover Section */}
          <View style={(isLargeScreen ? styles.coverSidebarWrap : styles.coverSmallWrap) as any}>
            <TouchableOpacity onPress={() => setCoverPickerVisible(true)} activeOpacity={0.85}>
              <Image 
                key={coverKey} 
                source={{ uri: coverUrl }} 
                style={isLargeScreen ? styles.coverSidebar : styles.coverSmall} 
                resizeMode="cover"
              />
              <View style={styles.coverEditOverlay}>
                <Ionicons name="camera-outline" size={16} color="#fff" />
              </View>
            </TouchableOpacity>
          </View>

          {/* Metadata & Description Section */}
          <View style={[styles.metaBlock, isLargeScreen && styles.metaBlockLarge]}>
            {/* Inline Editable Title */}
            {editingTitle ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
                <TextInput
                  style={[styles.seriesTitle, { flex: 1, backgroundColor: colors.surface, borderRadius: Radius.md, paddingHorizontal: Spacing.sm }]} 
                  value={editTitleValue}
                  onChangeText={setEditTitleValue}
                  autoFocus
                  onBlur={() => setEditingTitle(false)}
                  onSubmitEditing={async () => {
                    if (!detail || editTitleValue.trim() === displayName) {
                      setEditingTitle(false);
                      return;
                    }
                    setSaving(true);
                    try {
                      await provider.updateSeriesMetadata({
                        id: detail.id,
                        name: editTitleValue.trim(),
                        localizedName: editTitleValue.trim(),
                      });
                      refresh();
                      setEditingTitle(false);
                    } catch (e: any) {
                      Alert.alert('Error', e?.message || 'Failed to update title');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  editable={!saving}
                />
                <TouchableOpacity 
                  onPress={async () => {
                    if (!detail || editTitleValue.trim() === displayName) {
                      setEditingTitle(false);
                      return;
                    }
                    setSaving(true);
                    try {
                      await provider.updateSeriesMetadata({
                        id: detail.id,
                        name: editTitleValue.trim(),
                        localizedName: editTitleValue.trim(),
                      });
                      refresh();
                      setEditingTitle(false);
                    } catch (e: any) {
                      Alert.alert('Error', e?.message || 'Failed to update title');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  disabled={saving}
                >
                  <Ionicons name="checkmark" size={20} color={colors.accent} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { setEditTitleValue(displayName); setEditingTitle(false); }}>
                  <Ionicons name="close" size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity onPress={() => { setEditTitleValue(displayName); setEditingTitle(true); }} activeOpacity={0.7}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.xs }}>
                  <Text style={styles.seriesTitle}>{displayName}</Text>
                  <Ionicons name="pencil" size={14} color={colors.textMuted} />
                </View>
              </TouchableOpacity>
            )}

            {/* Inline Editable Author */}
            {editingAuthor ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.xs }}>
                <TextInput
                  style={[styles.authorText, { flex: 1, backgroundColor: colors.surface, borderRadius: Radius.md, paddingHorizontal: Spacing.sm, color: colors.textPrimary }]} 
                  value={editAuthorValue}
                  onChangeText={setEditAuthorValue}
                  autoFocus
                  onBlur={() => setEditingAuthor(false)}
                  onSubmitEditing={async () => {
                    if (!detail || editAuthorValue.trim() === (authors || '')) {
                      setEditingAuthor(false);
                      return;
                    }
                    setSaving(true);
                    try {
                      await provider.updateSeriesMetadata({
                        id: detail.id,
                        authorName: editAuthorValue.trim(),
                      });
                      refresh();
                      setEditingAuthor(false);
                    } catch (e: any) {
                      Alert.alert('Error', e?.message || 'Failed to update author');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  editable={!saving}
                  placeholder="Author name..."
                  placeholderTextColor={colors.textMuted}
                />
                <TouchableOpacity 
                  onPress={async () => {
                    if (!detail || editAuthorValue.trim() === (authors || '')) {
                      setEditingAuthor(false);
                      return;
                    }
                    setSaving(true);
                    try {
                      await provider.updateSeriesMetadata({
                        id: detail.id,
                        authorName: editAuthorValue.trim(),
                      });
                      refresh();
                      setEditingAuthor(false);
                    } catch (e: any) {
                      Alert.alert('Error', e?.message || 'Failed to update author');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  disabled={saving}
                >
                  <Ionicons name="checkmark" size={18} color={colors.accent} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { setEditAuthorValue(authors || ''); setEditingAuthor(false); }}>
                  <Ionicons name="close" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity onPress={() => { setEditAuthorValue(authors || ''); setEditingAuthor(true); }} activeOpacity={0.7}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.xs }}>
                  <Text style={styles.authorText}>{authors || 'No author'}</Text>
                  <Ionicons name="pencil" size={12} color={colors.textMuted} />
                </View>
              </TouchableOpacity>
            )}

            {/* Primary Action Buttons - Moved to top of description column */}
            <View style={styles.readButtonContainer}>
              <TouchableOpacity style={styles.readButton} onPress={handleRead} activeOpacity={0.85}>
                <Ionicons name="book" size={20} color={colors.textOnAccent} style={{ marginRight: 8 }} />
                <Text style={styles.readButtonText}>
                  {overallProgress > 0 && overallProgress < 100 ? 'Continue Reading' : 'Read'}
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity style={styles.editBtn} onPress={() => setEditVisible(true)} activeOpacity={0.85}>
                <Ionicons name="create-outline" size={20} color={colors.accent} />
              </TouchableOpacity>
              
              <TouchableOpacity style={styles.editBtn} onPress={() => setMetaSearchVisible(true)} activeOpacity={0.85}>
                <Ionicons name="globe-outline" size={20} color={colors.accent} />
              </TouchableOpacity>
            </View>

            {/* Format picker — shown when the resume position has multiple
                formats (e.g. EPUB + PDF of the same book) */}
            {resumeRow && resumeRow.variants.length > 1 && (
              <View style={styles.formatRow}>
                <Text style={styles.formatRowLabel}>Format:</Text>
                {resumeRow.variants.map((v) => {
                  const badge = formatBadge(v.chapter);
                  if (!badge) return null;
                  const active = readTarget?.chapter.id === v.chapter.id;
                  return (
                    <TouchableOpacity
                      key={v.chapter.id}
                      style={[styles.formatChip, active && styles.formatChipActive]}
                      onPress={() => setFormatPick(v.chapter.id)}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.formatChipText, active && styles.formatChipTextActive]}>{badge}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Audiobook Available Banner */}
            {matchingAudiobook && (
              <TouchableOpacity 
                style={[styles.audiobookBanner, { backgroundColor: colors.accent + '15', borderColor: colors.accent }]} 
                onPress={handlePlayAudiobook}
                activeOpacity={0.85}
              >
                <View style={styles.audiobookBannerContent}>
                  <Ionicons name="play-circle" size={28} color={colors.accent} />
                  <View style={styles.audiobookBannerText}>
                    <Text style={[styles.audiobookBannerTitle, { color: colors.accent }]}>
                      Audiobook Available
                    </Text>
                    <Text style={[styles.audiobookBannerSubtitle, { color: colors.textSecondary }]}>
                      Click to play in mini player
                    </Text>
                  </View>
                  <Ionicons name="headset" size={20} color={colors.accent} />
                </View>
              </TouchableOpacity>
            )}

            {/* Genres & Tags */}
            {((detail.genres?.length || 0) > 0 || (detail.tags?.length || 0) > 0) && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {detail.genres?.map((g: any) => {
                  const chipColors = getGenreChipColors(g.title);
                  return (
                    <View key={`g-${g.id}`} style={[styles.metaChip, {
                      backgroundColor: chipColors.gradientStart,
                      borderColor: chipColors.borderColor,
                    }]}>
                      <Text style={[styles.metaChipText, { color: chipColors.textColor }]}>{g.title}</Text>
                    </View>
                  );
                })}
                {detail.tags?.map((t: any) => {
                  const chipColors = getGenreChipColors(t.title);
                  return (
                    <View key={`t-${t.id}`} style={[styles.metaChip, {
                      backgroundColor: chipColors.gradientEnd,
                      borderColor: chipColors.borderColor,
                    }]}>
                      <Text style={[styles.metaChipText, { color: chipColors.textColor }]}>{t.title}</Text>
                    </View>
                  );
                })}
              </ScrollView>
            )}

            {/* Description */}
            <TouchableOpacity onPress={() => setSummaryExpanded(v => !v)} activeOpacity={0.8}>
              <DescriptionText 
                html={detail.summary || detail.description || ''} 
                expanded={summaryExpanded} 
                style={styles.summary} 
              />
              {((detail.summary || detail.description)?.length ?? 0) > 200 && (
                <Text style={styles.summaryToggle}>{summaryExpanded ? 'Show less' : 'Read more'}</Text>
              )}
            </TouchableOpacity>

            {/* Progress */}
            {overallProgress > 0 && (
              <View style={styles.progressRow}>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${overallProgress}%` }]} />
                </View>
                <Text style={styles.progressPct}>{overallProgress}%</Text>
              </View>
            )}

            {/* Word count */}
            {totalWords > 0 && (
              <Text style={styles.wordCount}>
                {totalWords.toLocaleString()} words
              </Text>
            )}
          </View>
        </View>

        {/* Chapters Section */}
        <View style={styles.chaptersSection}>
          <Text style={styles.chaptersHeader}>Chapters</Text>
          {tocLoading ? (
            <ActivityIndicator color={colors.accent} />
          ) : flatToc.length > 0 ? (
            // Real chapter list for single-file books — jump to the section
            flatToc.map((entry, index) => (
              <TouchableOpacity
                key={`toc-${index}`}
                style={[styles.chapterRow, { paddingLeft: Spacing.md + entry.depth * Spacing.lg }]}
                onPress={() => {
                  const ref = rows[0].variants.find(v => v.chapter.format === 3) ?? rows[0].primary;
                  const { chapter, volume } = ref;
                  router.push({
                    pathname: '/reader/epub',
                    params: {
                      chapterId: chapter.id,
                      volumeId: volume.id,
                      seriesId: ref.seriesId ?? id,
                      title: displayName,
                      page: entry.page,
                    }
                  });
                }}
                activeOpacity={0.75}
              >
                <View style={styles.chapterLeft}>
                  <Text style={styles.chapterNum} numberOfLines={1}>{entry.title}</Text>
                </View>
                <View style={styles.chapterRight}>
                  <Ionicons name="play-circle-outline" size={20} color={colors.textMuted} />
                </View>
              </TouchableOpacity>
            ))
          ) : rows.length === 0 ? (
            <Text style={styles.noChapters}>No chapters found.</Text>
          ) : (
            // Group display rows by volume for proper comic book structure
            (() => {
              const volumeGroups = new Map<string | number, { volume: LibraryVolume; rows: ChapterRow[] }>();
              rows.forEach((row) => {
                const volume = row.primary.volume;
                if (!volumeGroups.has(volume.id)) {
                  volumeGroups.set(volume.id, { volume, rows: [] });
                }
                volumeGroups.get(volume.id)!.rows.push(row);
              });

              // Sort volumes by number
              const sortedVolumes = Array.from(volumeGroups.values()).sort((a, b) =>
                Number(a.volume.number) - Number(b.volume.number)
              );

              return sortedVolumes.map(({ volume, rows: volumeRows }) => {
                const volLabel = volumeLabel(volume);
                return (
                <View key={volume.id}>
                  {/* Volume Header - only for real volume names/numbers */}
                  {volLabel && (
                    <View style={{
                      backgroundColor: colors.surface,
                      paddingVertical: Spacing.sm,
                      paddingHorizontal: Spacing.md,
                      marginTop: Spacing.md,
                      marginBottom: Spacing.xs,
                      borderRadius: Radius.md,
                      borderLeftWidth: 3,
                      borderLeftColor: colors.accent,
                    }}>
                      <Text style={{
                        fontSize: Typography.sm,
                        fontWeight: Typography.semibold,
                        color: colors.textPrimary,
                      }}>
                        {volLabel}
                      </Text>
                    </View>
                  )}
                  {/* Rows in this volume */}
                  {volumeRows.map((row) => {
                    const { chapter: primaryChapter } = row.primary;
                    const chProgress = rowPct(row) * 100;
                    const chLabel = chapterLabel(primaryChapter);
                    const chSize = chapterSizeLabel(primaryChapter);

                    return (
                      <TouchableOpacity
                        key={row.key}
                        style={styles.chapterRow}
                        onPress={() => openChapter(row.primary)}
                        activeOpacity={0.75}
                      >
                        <View style={styles.chapterLeft}>
                          <Text style={styles.chapterNum}>{chLabel}</Text>
                          <View style={styles.chapterMeta}>
                            {chSize && (
                              <Text style={styles.chapterPages}>{chSize}</Text>
                            )}
                          </View>
                          {row.variants.length > 1 && (
                            <View style={styles.formatBadgeRow}>
                              {row.variants.map((v) => (
                                <TouchableOpacity
                                  key={v.chapter.id}
                                  style={styles.formatBadge}
                                  onPress={() => openChapter(v)}
                                  activeOpacity={0.7}
                                >
                                  <Text style={styles.formatBadgeText}>{formatBadge(v.chapter)}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}
                        </View>
                        <View style={styles.chapterRight}>
                          {chProgress > 0 && chProgress < 100 ? (
                            <View style={styles.chapterProgressContainer}>
                              <View style={styles.chapterProgressTrack}>
                                <View style={[styles.chapterProgressFill, { width: `${chProgress}%` }]} />
                              </View>
                              <Text style={styles.chapterProgressText}>{Math.round(chProgress)}%</Text>
                            </View>
                          ) : chProgress >= 100 ? (
                            <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                          ) : (
                            <Ionicons name="play-circle-outline" size={20} color={colors.textMuted} />
                          )}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                );
              });
            })()
          )}
        </View>
      </ScrollView>

      {/* Modals */}
      <EditMetadataModal
        visible={editVisible}
        seriesId={id}
        seriesName={displayName}
        providerType={type}
        onClose={() => setEditVisible(false)}
        onSaved={refresh}
      />
      <CoverPickerModal
        visible={coverPickerVisible}
        seriesId={id}
        seriesName={displayName}
        authorName={authors}
        providerType={type}
        onClose={() => setCoverPickerVisible(false)}
        onSaved={() => { setCoverKey(k => k + 1); refresh(); }}
      />
      <MetadataSearchModal
        visible={metaSearchVisible}
        seriesId={id}
        seriesName={displayName}
        providerType={type}
        onClose={() => setMetaSearchVisible(false)}
        onApplied={() => { setCoverKey(k => k + 1); refresh(); }}
      />
    </View>
  );
}

function makeStyles(c: ColorScheme) {
  return {
    container: { flex: 1, backgroundColor: 'transparent' },
    centered: { flex: 1, backgroundColor: 'transparent', justifyContent: 'center' as const, alignItems: 'center' as const, gap: Spacing.md },
    scroll: { paddingBottom: 60 },
    header: { flexDirection: 'row' as const, alignItems: 'center' as const, padding: 10, paddingTop: 48, borderBottomWidth: 1, borderBottomColor: c.border },
    headerTitle: { color: c.textPrimary, textAlign: 'center' as const, fontWeight: 'bold' as const, fontSize: 14, flex: 1 },
    heroSmall: { alignItems: 'center' as const },
    heroRow: { flexDirection: 'row' as const, paddingTop: Spacing.xl, paddingHorizontal: Spacing.xl, gap: Spacing.xl, alignItems: 'flex-start' as const },
    coverSidebarWrap: { width: 200, borderRadius: Radius.md, overflow: 'hidden' as const, flexShrink: 0, position: 'relative' as const },
    coverSidebar: { width: 200, height: 280, borderRadius: Radius.md },
    coverSmallWrap: { width: '100%', alignItems: 'center' as const, paddingTop: Spacing.lg, paddingBottom: Spacing.lg, backgroundColor: c.surface + '88', position: 'relative' as const },
    coverSmall: { width: 140, height: 200, borderRadius: Radius.md },
    coverEditOverlay: { position: 'absolute' as const, bottom: 6, right: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: Radius.full, width: 28, height: 28, justifyContent: 'center' as const, alignItems: 'center' as const },
    metaBlock: { padding: Spacing.base, paddingTop: Spacing.md, gap: Spacing.md },
    metaBlockLarge: { flex: 1, paddingTop: 0 },
    seriesTitle: { fontSize: Typography.xxl, fontWeight: Typography.bold as any, color: c.textPrimary, fontFamily: Typography.serif, lineHeight: 34 },
    authorText: { fontSize: Typography.md, color: c.accent, fontWeight: Typography.semibold as any, marginTop: -Spacing.xs },
    chipScroll: { flexGrow: 0 },
    metaChip: { borderRadius: Radius.full, paddingHorizontal: Spacing.md, paddingVertical: 4, marginRight: Spacing.xs, borderWidth: 1 },
    metaChipText: { fontSize: Typography.xs, fontWeight: Typography.medium as any },
    summary: { fontSize: Typography.base, color: c.textSecondary, lineHeight: 23 },
    summaryToggle: { fontSize: Typography.sm, color: c.accent, marginTop: 4 },
    progressRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: Spacing.sm },
    progressTrack: { flex: 1, height: 4, backgroundColor: c.progressTrack, borderRadius: Radius.full, overflow: 'hidden' as const },
    progressFill: { height: '100%' as any, backgroundColor: c.accent },
    progressPct: { fontSize: Typography.sm, color: c.textSecondary },
    wordCount: { fontSize: Typography.sm, color: c.textSecondary, marginTop: Spacing.xs },
    readButtonContainer: { flexDirection: 'row' as const, gap: Spacing.sm, marginTop: Spacing.sm },
    readButton: { flex: 1, flexDirection: 'row' as const, backgroundColor: c.accent, borderRadius: Radius.md, paddingVertical: Spacing.base + 2, alignItems: 'center' as const, justifyContent: 'center' as const },
    readButtonText: { fontSize: Typography.md, fontWeight: Typography.bold as any, color: c.textOnAccent },
    editBtn: { width: 52, backgroundColor: c.surface, borderRadius: Radius.md, borderWidth: 1, borderColor: c.border, alignItems: 'center' as const, justifyContent: 'center' as const },
    formatRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: Spacing.sm, marginTop: Spacing.sm, flexWrap: 'wrap' as const },
    formatRowLabel: { fontSize: Typography.sm, color: c.textSecondary },
    formatChip: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs, borderRadius: Radius.full, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
    formatChipActive: { borderColor: c.accent, backgroundColor: c.accentSoft },
    formatChipText: { fontSize: Typography.sm, fontWeight: Typography.medium as any, color: c.textSecondary },
    formatChipTextActive: { color: c.accent },
    chaptersSection: { paddingHorizontal: Spacing.base, paddingTop: Spacing.xl, gap: 2 },
    chaptersHeader: { fontSize: Typography.lg, fontWeight: Typography.bold as any, color: c.textPrimary, marginBottom: Spacing.md },
    noChapters: { fontSize: Typography.base, color: c.textMuted },
    chapterRow: { flexDirection: 'row' as const, alignItems: 'center' as const, paddingVertical: Spacing.md, borderBottomWidth: 1, borderBottomColor: c.border },
    chapterLeft: { flex: 1, gap: 3 },
    chapterNum: { fontSize: Typography.base, color: c.textPrimary, fontWeight: Typography.medium as any },
    chapterMeta: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: Spacing.sm },
    chapterPages: { fontSize: Typography.sm, color: c.textMuted },
    chapterRight: { alignItems: 'flex-end' as const, paddingLeft: Spacing.md },
    chapterProgressContainer: { alignItems: 'flex-end' as const, gap: 3 },
    chapterProgressTrack: { width: 60, height: 4, backgroundColor: c.progressTrack, borderRadius: Radius.full, overflow: 'hidden' as const },
    chapterProgressFill: { height: '100%' as any, backgroundColor: c.accent },
    chapterProgressText: { fontSize: 10, color: c.textSecondary },
    formatBadgeRow: { flexDirection: 'row' as const, gap: Spacing.xs, marginTop: 4 },
    formatBadge: { borderRadius: Radius.full, borderWidth: 1, borderColor: c.border, paddingHorizontal: Spacing.sm, paddingVertical: 2 },
    formatBadgeText: { fontSize: Typography.xs, color: c.textSecondary, fontWeight: Typography.semibold as any },
    errorText: { fontSize: Typography.lg, color: c.textSecondary },
    backLink: { fontSize: Typography.base, color: c.accent, marginTop: Spacing.md },
    audiobookBanner: { marginTop: Spacing.md, borderRadius: Radius.md, borderWidth: 1, padding: Spacing.base },
    audiobookBannerContent: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: Spacing.md },
    audiobookBannerText: { flex: 1 },
    audiobookBannerTitle: { fontSize: Typography.sm, fontWeight: Typography.semibold as any },
    audiobookBannerSubtitle: { fontSize: Typography.xs, marginTop: 2 },
  };
}
