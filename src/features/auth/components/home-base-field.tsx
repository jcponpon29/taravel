import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  searchHomeBaseLocations,
  type HomeBaseSuggestion,
} from '@/features/auth/location-suggestions';
import { POPULAR_HOME_BASES } from '@/features/auth/passport-utils';
import { useTheme } from '@/hooks/use-theme';

export interface HomeBaseFieldProps {
  label?: string;
  placeholder?: string;
  helperText?: string;
  value: string;
  error?: string;
  showQuickPicks?: boolean;
  onChangeText: (value: string) => void;
  onBlur?: () => void;
}

export function HomeBaseField({
  label = 'Home base',
  placeholder = 'Search your city (e.g. Caloocan City)',
  helperText,
  value,
  error,
  showQuickPicks = true,
  onChangeText,
  onBlur,
}: HomeBaseFieldProps) {
  const theme = useTheme();
  const [isFocused, setIsFocused] = useState(false);
  const [dismissedQuery, setDismissedQuery] = useState<string | null>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

  const clearBlurTimer = () => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  };

  const trimmed = value.trim();

  const suggestions = useMemo(
    () => searchHomeBaseLocations(trimmed, 6),
    [trimmed]
  );

  const hasExactSuggestionMatch = useMemo(
    () =>
      suggestions.some(
        (item) => item.name.toLowerCase() === trimmed.toLowerCase()
      ),
    [suggestions, trimmed]
  );

  const showDropdown =
    isFocused &&
    trimmed.length > 0 &&
    dismissedQuery !== trimmed &&
    (suggestions.length > 0 || trimmed.length >= 2);

  const borderColor = error
    ? theme.error
    : isFocused
      ? theme.primary
      : theme.border;

  const handleSelectSuggestion = (item: HomeBaseSuggestion) => {
    clearBlurTimer();
    setDismissedQuery(item.name);
    onChangeText(item.name);
  };

  const handleSelectCustom = () => {
    clearBlurTimer();
    setDismissedQuery(trimmed);
    onChangeText(trimmed);
  };

  const handleQuickPick = (city: string) => {
    clearBlurTimer();
    setDismissedQuery(city);
    onChangeText(city);
  };

  return (
    <View style={styles.container}>
      <ThemedText type="smallBold" style={styles.label}>
        {label}
      </ThemedText>

      <View
        style={[
          styles.inputWrapper,
          {
            backgroundColor: theme.inputBackground,
            borderColor,
          },
        ]}>
        <Ionicons
          name="location-outline"
          size={18}
          color={isFocused ? theme.primary : theme.textSecondary}
          style={styles.leadingIcon}
        />

        <TextInput
          accessibilityLabel={label}
          placeholder={placeholder}
          placeholderTextColor={theme.textSecondary}
          autoCapitalize="words"
          autoCorrect={false}
          value={value}
          onFocus={() => {
            clearBlurTimer();
            setIsFocused(true);
            setDismissedQuery(null);
          }}
          onBlur={() => {
            clearBlurTimer();
            blurTimerRef.current = setTimeout(() => {
              setIsFocused(false);
              onBlur?.();
            }, 160);
          }}
          onChangeText={(next) => {
            setDismissedQuery(null);
            onChangeText(next);
          }}
          style={[styles.input, { color: theme.text }]}
        />

        {value.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear home base"
            hitSlop={8}
            onPress={() => {
              setDismissedQuery(null);
              onChangeText('');
            }}
            style={styles.clearBtn}>
            <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
          </Pressable>
        )}
      </View>

      {showDropdown && (
        <View
          accessibilityRole="list"
          accessibilityLabel="Closest location suggestions"
          style={[
            styles.dropdown,
            {
              backgroundColor: theme.surfaceCard,
              borderColor: theme.border,
            },
          ]}>
          <View
            style={[
              styles.dropdownHeader,
              {
                backgroundColor: theme.passportBg,
                borderBottomColor: theme.border,
              },
            ]}>
            <Ionicons name="compass-outline" size={13} color={theme.primary} />
            <ThemedText style={[styles.dropdownHeaderText, { color: theme.passportInk }]}>
              Closest locations
            </ThemedText>
          </View>

          {suggestions.map((item, index) => {
            const isSelected = item.name.toLowerCase() === trimmed.toLowerCase();
            const isLast = index === suggestions.length - 1 && (hasExactSuggestionMatch || trimmed.length < 2);
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`Select ${item.name}, ${item.subtitle}`}
                accessibilityState={{ selected: isSelected }}
                onPress={() => handleSelectSuggestion(item)}
                style={({ pressed }) => [
                  styles.suggestionRow,
                  !isLast && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: theme.border,
                  },
                  (pressed || isSelected) && {
                    backgroundColor: theme.passportBg,
                  },
                ]}>
                <View
                  style={[
                    styles.pinBadge,
                    {
                      backgroundColor: isSelected ? theme.primary : theme.pillMuted,
                    },
                  ]}>
                  <Ionicons
                    name="location"
                    size={13}
                    color={isSelected ? theme.primaryText : theme.primary}
                  />
                </View>

                <View style={styles.suggestionTextWrap}>
                  <ThemedText
                    numberOfLines={1}
                    style={[
                      styles.suggestionName,
                      { color: isSelected ? theme.primary : theme.text },
                    ]}>
                    {item.name}
                  </ThemedText>
                  <ThemedText
                    numberOfLines={1}
                    style={[styles.suggestionSubtitle, { color: theme.textSecondary }]}>
                    {item.subtitle}
                  </ThemedText>
                </View>

                {isSelected && (
                  <Ionicons name="checkmark-circle" size={18} color={theme.primary} />
                )}
              </Pressable>
            );
          })}

          {!hasExactSuggestionMatch && trimmed.length >= 2 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Use custom location ${trimmed}`}
              onPress={handleSelectCustom}
              style={({ pressed }) => [
                styles.suggestionRow,
                pressed && { backgroundColor: theme.passportBg },
              ]}>
              <View style={[styles.pinBadge, { backgroundColor: theme.pillMuted }]}>
                <Ionicons name="add" size={14} color={theme.primary} />
              </View>
              <View style={styles.suggestionTextWrap}>
                <ThemedText numberOfLines={1} style={[styles.suggestionName, { color: theme.primary }]}>
                  Use &ldquo;{trimmed}&rdquo;
                </ThemedText>
                <ThemedText style={[styles.suggestionSubtitle, { color: theme.textSecondary }]}>
                  Set as your custom home base
                </ThemedText>
              </View>
            </Pressable>
          )}
        </View>
      )}

      {error ? (
        <ThemedText accessibilityRole="alert" type="small" style={{ color: theme.error }}>
          {error}
        </ThemedText>
      ) : helperText ? (
        <ThemedText type="small" themeColor="textSecondary">
          {helperText}
        </ThemedText>
      ) : null}

      {showQuickPicks && (
        <View style={styles.chipWrap}>
          {POPULAR_HOME_BASES.map((city) => {
            const selected = trimmed.toLowerCase() === city.toLowerCase();
            return (
              <Pressable
                key={city}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => handleQuickPick(city)}
                style={[
                  styles.quickChip,
                  {
                    backgroundColor: selected ? theme.primary : theme.pillMuted,
                    borderColor: selected ? theme.primary : theme.border,
                  },
                ]}>
                <ThemedText
                  style={[
                    styles.quickChipText,
                    { color: selected ? theme.primaryText : theme.text },
                  ]}>
                  {city}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.one + 2,
  },
  label: {
    marginBottom: 2,
  },
  inputWrapper: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  leadingIcon: {
    marginRight: Spacing.two,
  },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: Spacing.two,
  },
  clearBtn: {
    paddingLeft: Spacing.two,
    paddingVertical: Spacing.one,
  },
  dropdown: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#0A3B82',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.1,
        shadowRadius: 14,
      },
      android: {
        elevation: 4,
      },
      web: {
        boxShadow: '0px 8px 20px rgba(10, 59, 130, 0.1)',
      },
    }),
  },
  dropdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.three,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dropdownHeaderText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
  },
  pinBadge: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionTextWrap: {
    flex: 1,
    gap: 1,
  },
  suggestionName: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  suggestionSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
