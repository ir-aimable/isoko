import React from 'react';
import { StyleProp, StyleSheet, Text as RNText, TextInput as RNTextInput, TextStyle } from 'react-native';
import { fontFor } from '../theme';

// Poppins ships one font file per weight. Android ignores fontWeight for custom
// fonts, so each style's fontWeight is turned into the matching Poppins file.
export function poppins(style: StyleProp<TextStyle>): TextStyle {
  const flat = StyleSheet.flatten(style) ?? {};
  if (flat.fontFamily) return flat;
  const { fontWeight, ...rest } = flat;
  return { ...rest, fontFamily: fontFor(fontWeight) };
}

// React 19 passes `ref` through as a normal prop, so no forwardRef is needed.
export function Text({ style, ...props }: React.ComponentProps<typeof RNText>) {
  return <RNText {...props} style={poppins(style)} />;
}

export function TextInput({ style, ...props }: React.ComponentProps<typeof RNTextInput>) {
  return <RNTextInput {...props} style={poppins(style)} />;
}
