import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface TextFieldProps extends TextInputProps {
  label: string;
  error?: string;
  helperText?: string;
  isPassword?: boolean;
}

export function TextField({
  label,
  error,
  helperText,
  isPassword = false,
  secureTextEntry,
  style,
  ...rest
}: TextFieldProps) {
  const theme = useTheme();
  const [isHidden, setIsHidden] = useState(isPassword);
  const [isFocused, setIsFocused] = useState(false);

  const shouldMask = isPassword ? isHidden : secureTextEntry;
  const borderColor = error
    ? theme.error
    : isFocused
      ? theme.primary
      : theme.border;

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
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={theme.textSecondary}
          secureTextEntry={shouldMask}
          onFocus={(event) => {
            setIsFocused(true);
            rest.onFocus?.(event);
          }}
          onBlur={(event) => {
            setIsFocused(false);
            rest.onBlur?.(event);
          }}
          style={[styles.input, { color: theme.text }, style]}
          {...rest}
        />

        {isPassword && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isHidden ? 'Show password' : 'Hide password'}
            hitSlop={8}
            onPress={() => setIsHidden((prev) => !prev)}
            style={styles.toggleButton}>
            <Ionicons
              name={isHidden ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={isFocused ? theme.primary : theme.textSecondary}
            />
          </Pressable>
        )}
      </View>

      {error ? (
        <ThemedText accessibilityRole="alert" type="small" style={{ color: theme.error }}>
          {error}
        </ThemedText>
      ) : helperText ? (
        <ThemedText type="small" themeColor="textSecondary">
          {helperText}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.one,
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
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: Spacing.two,
  },
  toggleButton: {
    paddingLeft: Spacing.two,
    paddingVertical: Spacing.one,
  },
});
