/**
 * ABSBulkEditModal
 * Adds tags and/or genres to multiple Audiobookshelf items at once.
 * ABS stores tags/genres as plain strings in media metadata.
 */
import React, { useState } from 'react';
import {
  Modal, View, Text, StyleSheet, TouchableOpacity,
  ActivityIndicator, ScrollView, TextInput, Platform,
} from 'react-native';
import { absAPI } from '../services/audiobookshelfAPI';
import { LibraryItem } from '../services/LibraryProvider';
import { Typography, Spacing, Radius } from '../constants/theme';
import { useTheme } from '../contexts/ThemeContext';
import { Ionicons } from '@expo/vector-icons';

interface FilterItem {
  id: string;
  title: string;
}

interface Props {
  visible: boolean;
  items: LibraryItem[];
  allGenres: FilterItem[];
  allTags: FilterItem[];
  onClose: () => void;
  onComplete: (applied: { kind: Kind; names: string[] }) => void;
}

type Kind = 'tags' | 'genres';

export default function ABSBulkEditModal({ visible, items, allGenres, allTags, onClose, onComplete }: Props) {
  const { colors } = useTheme();
  const [kind, setKind] = useState<Kind>('tags');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  const chips = kind === 'tags' ? allTags : allGenres;

  function toggle(name: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  }

  function addNew() {
    const t = newName.trim();
    if (!t) return;
    if ([...chips.map(c => c.title), ...selected].some(x => x.toLowerCase() === t.toLowerCase())) {
      setError(`"${t}" already exists.`);
      return;
    }
    setSelected(prev => new Set(prev).add(t));
    setNewName('');
    setError('');
  }

  async function apply() {
    if (selected.size === 0 || items.length === 0) return;
    setSaving(true);
    setError('');
    setProgress(0);
    const names = Array.from(selected);
    let done = 0;
    try {
      for (const item of items) {
        try {
          const full = await absAPI.getLibraryItem(String(item.id));
          const meta = full.media?.metadata ?? {};
          const field = kind === 'tags' ? 'tags' : 'genres';
          // ABS tags live at media.tags (older items: media.metadata.tags);
          // genres under metadata.genres. updateMetadata replaces the arrays,
          // so merge with existing values.
          const current: string[] = kind === 'tags'
            ? (full.media?.tags ?? meta.tags ?? [])
            : (meta.genres ?? []);
          const merged = Array.from(new Set([...current, ...names]));
          if (kind === 'tags') {
            await absAPI.updateMetadata(String(item.id), { tags: merged });
          } else {
            await absAPI.updateMetadata(String(item.id), { genres: merged });
          }
        } catch (e) {
          console.error(`[ABSBulkEdit] failed for item ${item.id}:`, e);
        }
        done++;
        setProgress(done / items.length);
      }
      onComplete({ kind, names });
      onClose();
    } catch (e: any) {
      setError(e?.message ?? 'Failed to apply changes');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={!saving ? onClose : undefined}>
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.6)' }]}>
        <View style={[styles.content, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              Add {kind === 'tags' ? 'Tags' : 'Genres'} ({items.length} items)
            </Text>
            {!saving && (
              <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          <View style={[styles.tabs, { borderBottomColor: colors.border }]}>
            {(['tags', 'genres'] as const).map(k => (
              <TouchableOpacity
                key={k}
                style={[styles.tab, { borderBottomColor: kind === k ? colors.accent : 'transparent' }]}
                onPress={() => { setKind(k); setSelected(new Set()); setNewName(''); }}
              >
                <Text style={{
                  fontSize: 14,
                  color: kind === k ? colors.accent : colors.textSecondary,
                  fontWeight: kind === k ? Typography.bold : Typography.medium,
                }}>
                  {k === 'tags' ? 'Tags' : 'Genres'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={{ flexDirection: 'row', gap: Spacing.sm, padding: Spacing.md, paddingBottom: 0 }}>
            <TextInput
              style={{
                flex: 1,
                backgroundColor: colors.background,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: Radius.md,
                paddingHorizontal: Spacing.md,
                paddingVertical: Spacing.xs,
                fontSize: 13,
                color: colors.textPrimary,
              }}
              value={newName}
              onChangeText={setNewName}
              onSubmitEditing={addNew}
              placeholder={`New ${kind === 'tags' ? 'tag' : 'genre'} name…`}
              placeholderTextColor={colors.textMuted}
              returnKeyType="done"
            />
            <TouchableOpacity
              onPress={addNew}
              disabled={!newName.trim()}
              style={{
                paddingHorizontal: Spacing.md,
                paddingVertical: Spacing.xs,
                borderRadius: Radius.md,
                backgroundColor: newName.trim() ? colors.accent : colors.border,
              }}
            >
              <Text style={{ color: newName.trim() ? colors.textOnAccent : colors.textMuted, fontWeight: Typography.semibold, fontSize: 13 }}>Add</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scrollArea} contentContainerStyle={styles.chipsContainer}>
            {chips.map(c => {
              const on = selected.has(c.title);
              return (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => toggle(c.title)}
                  style={{
                    backgroundColor: on ? colors.accentSoft : colors.background,
                    borderRadius: Radius.full,
                    paddingHorizontal: Spacing.md,
                    paddingVertical: Spacing.xs,
                    borderWidth: 1,
                    borderColor: on ? colors.accent : colors.border,
                  }}
                >
                  <Text style={{ fontSize: 12, color: on ? colors.accent : colors.textSecondary }}>{c.title}</Text>
                </TouchableOpacity>
              );
            })}
            {Array.from(selected).filter(s => !chips.some(c => c.title === s)).map(name => (
              <TouchableOpacity
                key={`new-${name}`}
                onPress={() => toggle(name)}
                style={{
                  backgroundColor: colors.accentSoft,
                  borderRadius: Radius.full,
                  paddingHorizontal: Spacing.md,
                  paddingVertical: Spacing.xs,
                  borderWidth: 1,
                  borderColor: colors.accent,
                }}
              >
                <Text style={{ fontSize: 12, color: colors.accent }}>{name} ✦</Text>
              </TouchableOpacity>
            ))}
            {chips.length === 0 && selected.size === 0 && (
              <Text style={{ color: colors.textMuted, fontStyle: 'italic' }}>No {kind} yet — create one above.</Text>
            )}
          </ScrollView>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          {saving && (
            <View style={{ padding: Spacing.md, alignItems: 'center' }}>
              <ActivityIndicator color={colors.accent} />
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: Spacing.xs }}>
                {Math.round(progress * 100)}%
              </Text>
            </View>
          )}

          <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
            <TouchableOpacity style={[styles.cancelButton, { borderColor: colors.border }]} onPress={onClose} disabled={saving}>
              <Text style={{ color: colors.textSecondary }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveButton, { backgroundColor: colors.accent, opacity: saving || selected.size === 0 ? 0.6 : 1 }]}
              onPress={apply}
              disabled={saving || selected.size === 0}
            >
              {saving
                ? <ActivityIndicator size="small" color={colors.textOnAccent} />
                : <Text style={{ color: colors.textOnAccent, fontWeight: Typography.bold }}>Apply to {items.length}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: Spacing.lg },
  content: {
    width: Platform.OS === 'web' ? 480 : '100%',
    maxWidth: '100%',
    maxHeight: '80%',
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, borderBottomWidth: 1,
  },
  title: { fontSize: Typography.base, fontWeight: Typography.bold },
  tabs: { flexDirection: 'row', borderBottomWidth: 1 },
  tab: { flex: 1, paddingVertical: Spacing.md, alignItems: 'center', borderBottomWidth: 2 },
  scrollArea: { maxHeight: 300 },
  chipsContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, padding: Spacing.md },
  errorText: { color: '#ff4444', fontSize: 12, textAlign: 'center', padding: Spacing.sm },
  footer: {
    flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.md,
    padding: Spacing.md, borderTopWidth: 1,
  },
  cancelButton: { paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm, borderRadius: Radius.md, borderWidth: 1 },
  saveButton: { paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm, borderRadius: Radius.md, minWidth: 120, alignItems: 'center' },
});
