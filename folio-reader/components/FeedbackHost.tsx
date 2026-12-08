import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Typography, Spacing, Radius } from '../constants/theme';
import {
  getFeedbackState,
  subscribeFeedback,
  dismissAlert,
  dismissToast,
  type ToastItem,
} from '../services/feedback';

const TOAST_MS = 2800;

function toastIcon(kind: ToastItem['kind']): { name: any; color: string } {
  switch (kind) {
    case 'success': return { name: 'checkmark-circle', color: '#4ade80' };
    case 'error': return { name: 'alert-circle', color: '#f87171' };
    default: return { name: 'information-circle', color: '#93c5fd' };
  }
}

function Toast({ item }: { item: ToastItem }) {
  const { colors } = useTheme();
  const icon = toastIcon(item.kind);
  useEffect(() => {
    const t = setTimeout(() => dismissToast(item.id), TOAST_MS);
    return () => clearTimeout(t);
  }, [item.id]);
  return (
    <TouchableOpacity
      style={[styles.toast, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
      onPress={() => dismissToast(item.id)}
      activeOpacity={0.85}
    >
      <Ionicons name={icon.name} size={18} color={icon.color} />
      <Text style={[styles.toastText, { color: colors.textPrimary }]} numberOfLines={3}>{item.message}</Text>
    </TouchableOpacity>
  );
}

/** Renders the app's alert dialogs and toasts. Mount once in the root layout. */
export default function FeedbackHost() {
  const { colors } = useTheme();
  const state = useSyncExternalStore(subscribeFeedback, getFeedbackState, getFeedbackState);
  const { alert: current } = state;

  return (
    <>
      {/* Modal alert / confirm */}
      <Modal
        visible={!!current}
        transparent
        animationType="fade"
        onRequestClose={() => dismissAlert()}
      >
        <View style={styles.backdrop}>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {current && (
              <>
                <Text style={[styles.title, { color: colors.textPrimary }]}>{current.title}</Text>
                {!!current.message && (
                  <Text style={[styles.message, { color: colors.textSecondary }]}>{current.message}</Text>
                )}
                <View style={styles.buttonRow}>
                  {current.buttons.map((b, i) => {
                    const isCancel = b.style === 'cancel';
                    const isDestructive = b.style === 'destructive';
                    return (
                      <TouchableOpacity
                        key={`${b.text}-${i}`}
                        style={[
                          styles.button,
                          isCancel && { backgroundColor: colors.background },
                          isDestructive && { backgroundColor: colors.error + '22' },
                          !isCancel && !isDestructive && { backgroundColor: colors.accent },
                        ]}
                        onPress={() => dismissAlert(i)}
                        activeOpacity={0.75}
                      >
                        <Text style={[
                          styles.buttonText,
                          { color: isCancel ? colors.textSecondary : isDestructive ? colors.error : colors.textOnAccent },
                        ]}>
                          {b.text}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Toasts */}
      <View style={styles.toastWrap} pointerEvents="box-none">
        {state.toasts.map(t => <Toast key={t.id} item={t} />)}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 8px 30px rgba(0,0,0,0.4)' } as any
      : { shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 20, elevation: 16 }),
  },
  title: { fontSize: Typography.lg, fontWeight: Typography.bold },
  message: { fontSize: Typography.base, lineHeight: 20 },
  buttonRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
  button: {
    flex: 1,
    borderRadius: Radius.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  buttonText: { fontSize: Typography.base, fontWeight: Typography.semibold },
  toastWrap: {
    position: 'absolute',
    left: 0, right: 0, bottom: 0,
    padding: Spacing.base,
    gap: Spacing.sm,
    alignItems: 'center',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    maxWidth: 480,
    width: '100%',
  },
  toastText: { flex: 1, fontSize: Typography.sm },
});
