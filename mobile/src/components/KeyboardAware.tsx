import React from "react";
import type { ScrollViewProps } from "react-native";
import {
  KeyboardAvoidingView as KCAvoidingView,
  KeyboardAwareScrollView,
  type KeyboardAvoidingViewProps,
  type KeyboardAwareScrollViewProps,
} from "react-native-keyboard-controller";

// Space kept between the field being typed in and the top of the keyboard.
export const KEYBOARD_GAP = 24;

// A ScrollView that scrolls the focused input up so it stays visible just
// above the keyboard. Use it for every screen with text inputs.
export function KeyboardScroll(props: KeyboardAwareScrollViewProps) {
  return <KeyboardAwareScrollView bottomOffset={KEYBOARD_GAP} keyboardShouldPersistTaps="handled" {...props} />;
}

// For FlatList / SectionList: renderScrollComponent={keyboardAwareScroll}
export const keyboardAwareScroll = (props: ScrollViewProps) => <KeyboardScroll {...props} />;

// Lifts sheets / footers above the keyboard on both Android and iOS
// (React Native's own KeyboardAvoidingView does nothing on edge-to-edge Android).
export function KeyboardLift({ behavior = "padding", ...props }: KeyboardAvoidingViewProps) {
  return <KCAvoidingView behavior={behavior} {...props} />;
}
