import React from 'react';
import { View, TextInput, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Typography, Spacing, Radius } from '../constants/theme';

interface Props {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  /** Left/right margin; defaults to the screen gutter. */
  inset?: number;
}

/** Left inset that lines the search bar up with the first filter dropdown
 *  (filter bar content padding plus its 1px web border). */
export const FILTER_BAR_INSET = Spacing.sm + (Platform.OS === 'web' ? 1 : 0);

/** Shared search input used by the ebooks and audiobooks tabs. */
export default function SearchBar({ value, onChangeText, placeholder = 'Search…', inset = Spacing.base }: Props) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: inset,
        marginBottom: Spacing.xs,
        backgroundColor: Platform.OS === 'web' ? `${colors.surface}CC` : colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: Radius.md,
        paddingHorizontal: Spacing.sm,
        gap: Spacing.xs,
      }}
    >
      <Ionicons name="search" size={16} color={colors.textMuted} />
      <TextInput
        style={{
          flex: 1,
          paddingVertical: Spacing.xs,
          fontSize: Typography.sm,
          color: colors.textPrimary,
          ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
        }}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {value.length > 0 && (
        <TouchableOpacity onPress={() => onChangeText('')} hitSlop={8}>
          <Ionicons name="close-circle" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      )}
    </View>
  );
}
