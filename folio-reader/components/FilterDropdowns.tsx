import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  TextInput,
  ScrollView,
  Platform,
  GestureResponderEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Typography, Spacing, Radius } from '../constants/theme';

export type FilterKind = 'library' | 'collection' | 'genre' | 'tag' | 'author';

interface NamedItem {
  id: string | number;
  title?: string;
  name?: string;
  label?: string;
}

export interface FilterDropdownsProps<T extends NamedItem> {
  libraries: T[];
  genres: T[];
  authors: T[];
  tags: T[];
  collections: T[];
  selectedLibraryIds: (string | number)[];
  selectedCollectionIds: (string | number)[];
  selectedGenreIds: (string | number)[];
  selectedTagIds: (string | number)[];
  selectedAuthorIds: (string | number)[];
  /** Called when an item is tapped. Parent decides toggle vs replace semantics. */
  onToggle: (kind: FilterKind, id: string | number) => void;
  onClearKind: (kind: FilterKind) => void;
  onClearAll?: () => void;
  /** Kinds that behave as single-select (tap replaces, tap-selected clears). */
  singleSelectKinds?: Partial<Record<FilterKind, boolean>>;
  hideLibrary?: boolean;
  isSelectionMode?: boolean;
  onToggleSelection?: () => void;
  /** Right-click (web) / long-press (native) on genre/tag/author rows. */
  onItemContextMenu?: (item: T, kind: 'genre' | 'tag' | 'author', x: number, y: number) => void;
  /** Show a "+ New …" row at the bottom of genre/tag dropdowns. */
  onCreateItem?: (kind: 'genre' | 'tag') => void;
}

const KIND_META: Record<FilterKind, { label: string; icon: keyof typeof Ionicons.glyphMap; createKind?: 'genre' | 'tag' }> = {
  library: { label: 'Library', icon: 'library-outline' },
  collection: { label: 'Collection', icon: 'albums-outline' },
  genre: { label: 'Genre', icon: 'pricetags-outline', createKind: 'genre' },
  tag: { label: 'Tag', icon: 'pricetag-outline', createKind: 'tag' },
  author: { label: 'Author', icon: 'person-outline' },
};

function itemName(item: NamedItem): string {
  return item.title ?? item.name ?? item.label ?? String(item.id);
}

interface DropdownProps<T extends NamedItem> {
  kind: FilterKind;
  items: T[];
  selectedIds: (string | number)[];
  onToggle: (id: string | number) => void;
  onClear: () => void;
  onItemContextMenu?: (item: T, x: number, y: number) => void;
  onCreate?: () => void;
}

function FilterDropdown<T extends NamedItem>({
  kind,
  items,
  selectedIds,
  onToggle,
  onClear,
  onItemContextMenu,
  onCreate,
}: DropdownProps<T>) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const meta = KIND_META[kind];

  const selectedSet = useMemo(() => new Set(selectedIds.map(String)), [selectedIds]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(i => itemName(i).toLowerCase().includes(q));
  }, [items, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: Spacing.md,
          paddingVertical: Spacing.xs,
          borderRadius: Radius.md,
          backgroundColor: selectedIds.length > 0 ? colors.accentSoft : colors.surface,
          borderWidth: 1,
          borderColor: selectedIds.length > 0 ? colors.accent : colors.border,
        }}
        activeOpacity={0.75}
      >
        <Ionicons name={meta.icon} size={15} color={selectedIds.length > 0 ? colors.accent : colors.textSecondary} />
        <Text style={{
          fontSize: Typography.sm,
          fontWeight: Typography.medium,
          color: selectedIds.length > 0 ? colors.accent : colors.textSecondary,
        }}>
          {meta.label}{selectedIds.length > 1 ? ` (${selectedIds.length})` : ''}
        </Text>
        <Ionicons name="chevron-down" size={12} color={selectedIds.length > 0 ? colors.accent : colors.textSecondary} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: Spacing.lg }} activeOpacity={1} onPress={close}>
          <TouchableOpacity activeOpacity={1} onPress={() => {}} style={{
            width: '100%',
            maxWidth: 420,
            maxHeight: '70%',
            backgroundColor: colors.surface,
            borderRadius: Radius.lg,
            borderWidth: 1,
            borderColor: colors.border,
            overflow: 'hidden',
          }}>
            {/* Header */}
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: Spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Text style={{ flex: 1, fontSize: Typography.base, fontWeight: Typography.semibold, color: colors.textPrimary }}>
                {meta.label}
                {selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
              </Text>
              {selectedIds.length > 0 && (
                <TouchableOpacity onPress={onClear} style={{ marginRight: Spacing.sm }}>
                  <Text style={{ fontSize: Typography.sm, color: colors.accent }}>Clear</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={close}>
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Search */}
            {items.length > 8 && (
              <View style={{ paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder={`Search ${meta.label.toLowerCase()}…`}
                  placeholderTextColor={colors.textMuted}
                  style={{
                    backgroundColor: colors.background,
                    borderRadius: Radius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    paddingHorizontal: Spacing.md,
                    paddingVertical: Spacing.sm,
                    color: colors.textPrimary,
                    fontSize: Typography.sm,
                  }}
                />
              </View>
            )}

            {/* Items */}
            <ScrollView keyboardShouldPersistTaps="handled">
              {filtered.length === 0 ? (
                <Text style={{ padding: Spacing.lg, color: colors.textMuted, fontSize: Typography.sm, textAlign: 'center' }}>
                  {query ? 'No matches' : 'None available'}
                </Text>
              ) : (
                filtered.map(item => {
                  const selected = selectedSet.has(String(item.id));
                  return (
                    <TouchableOpacity
                      key={String(item.id)}
                      onPress={() => onToggle(item.id)}
                      onLongPress={onItemContextMenu ? (e: GestureResponderEvent) =>
                        onItemContextMenu(item, e.nativeEvent.pageX, e.nativeEvent.pageY) : undefined}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingHorizontal: Spacing.md,
                        paddingVertical: Spacing.sm,
                        gap: Spacing.sm,
                        backgroundColor: selected ? colors.accentSoft : 'transparent',
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={selected ? 'checkbox' : 'square-outline'}
                        size={18}
                        color={selected ? colors.accent : colors.textMuted}
                      />
                      <Text
                        style={{
                          flex: 1,
                          fontSize: Typography.sm,
                          color: selected ? colors.accent : colors.textPrimary,
                          fontWeight: selected ? Typography.medium : Typography.regular,
                        }}
                        numberOfLines={1}
                      >
                        {itemName(item)}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              )}
              {onCreate && (kind === 'genre' || kind === 'tag') && (
                <TouchableOpacity
                  onPress={() => { close(); onCreate(); }}
                  style={{ flexDirection: 'row', alignItems: 'center', padding: Spacing.md, gap: Spacing.sm }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="add-circle-outline" size={18} color={colors.accent} />
                  <Text style={{ fontSize: Typography.sm, color: colors.accent }}>New {meta.label.toLowerCase()}</Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </>
  );
}

export function FilterDropdowns<T extends NamedItem>({
  libraries,
  genres,
  authors,
  tags,
  collections,
  selectedLibraryIds,
  selectedCollectionIds,
  selectedGenreIds,
  selectedTagIds,
  selectedAuthorIds,
  onToggle,
  onClearKind,
  onClearAll,
  singleSelectKinds,
  hideLibrary = false,
  isSelectionMode = false,
  onToggleSelection,
  onItemContextMenu,
  onCreateItem,
}: FilterDropdownsProps<T>) {
  const { colors } = useTheme();

  const cfg = (kind: FilterKind) => ({
    selectedIds: {
      library: selectedLibraryIds,
      collection: selectedCollectionIds,
      genre: selectedGenreIds,
      tag: selectedTagIds,
      author: selectedAuthorIds,
    }[kind],
    items: {
      library: libraries,
      collection: collections,
      genre: genres,
      tag: tags,
      author: authors,
    }[kind] as T[],
    single: !!singleSelectKinds?.[kind],
  });

  const renderDropdown = (kind: FilterKind) => {
    const c = cfg(kind);
    const ctxKind = kind === 'genre' || kind === 'tag' || kind === 'author' ? kind : undefined;
    return (
      <FilterDropdown<T>
        key={kind}
        kind={kind}
        items={c.items}
        selectedIds={c.selectedIds}
        onClear={() => onClearKind(kind)}
        onToggle={(id) => {
          if (c.single) {
            // Radio semantics: tapping the selected item clears; otherwise replace.
            const sid = String(id);
            const already = c.selectedIds.some(s => String(s) === sid);
            if (already) {
              onClearKind(kind);
            } else {
              onToggle(kind, id);
            }
          } else {
            onToggle(kind, id);
          }
        }}
        onItemContextMenu={ctxKind && onItemContextMenu
          ? (item, x, y) => onItemContextMenu(item, ctxKind, x, y)
          : undefined}
        onCreate={onCreateItem && (kind === 'genre' || kind === 'tag') ? () => onCreateItem(kind) : undefined}
      />
    );
  };

  const totalSelected = selectedLibraryIds.length + selectedCollectionIds.length +
    selectedGenreIds.length + selectedTagIds.length + selectedAuthorIds.length;

  return (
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
        contentContainerStyle={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: Spacing.sm,
          gap: Spacing.xs,
        }}
      >
        {!hideLibrary && libraries.length > 0 && renderDropdown('library')}
        {renderDropdown('collection')}
        {renderDropdown('genre')}
        {renderDropdown('tag')}
        {renderDropdown('author')}
        {onClearAll && totalSelected > 0 && (
          <FilterPill icon="arrow-undo-outline" label="Reset" onPress={onClearAll} />
        )}
        {onToggleSelection && (
          <FilterPill
            icon={isSelectionMode ? 'close-outline' : 'checkmark-circle-outline'}
            label={isSelectionMode ? 'Done' : 'Select'}
            active={isSelectionMode}
            onPress={onToggleSelection}
          />
        )}
      </ScrollView>
    </View>
  );
}

function FilterPill({ label, icon, active = false, onPress }: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: Spacing.md,
        paddingVertical: Spacing.xs,
        borderRadius: Radius.md,
        backgroundColor: active ? colors.accentSoft : colors.surface,
        borderWidth: 1,
        borderColor: active ? colors.accent : colors.border,
      }}
      activeOpacity={0.75}
    >
      <Ionicons name={icon} size={16} color={active ? colors.accent : colors.textSecondary} />
      <Text style={{
        fontSize: Typography.sm,
        fontWeight: Typography.medium,
        color: active ? colors.accent : colors.textSecondary,
      }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}
