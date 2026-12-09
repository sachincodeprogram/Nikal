import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useEffect, useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Socket } from "socket.io-client";
import { api } from "../api/client";
import { connectSocket } from "../api/socket";
import { SendIcon } from "../components/icons";
import { useAuth } from "../context/AuthContext";
import { useUnread } from "../context/UnreadContext";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, spacing } from "../theme";
import { Message } from "../types";

type Props = NativeStackScreenProps<RootStackParamList, "Chat">;

export default function ChatScreen({ route }: Props) {
  const { bookingId } = route.params;
  const { user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  // Shown when the other side is driving and won't be able to reply.
  const [notice, setNotice] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const listRef = useRef<FlatList>(null);
  const insets = useSafeAreaInsets();
  const { setOpenChat, markRead } = useUnread();

  // While this chat is on screen its messages count as read.
  useEffect(() => {
    setOpenChat(bookingId);
    return () => setOpenChat(null);
  }, [bookingId, setOpenChat]);

  useEffect(() => {
    let active = true;

    api
      .get(`/messages/${bookingId}`)
      .then(({ data }) => active && setMessages(data))
      .finally(() => active && setLoading(false));

    connectSocket().then((socket) => {
      if (!active) {
        socket.disconnect();
        return;
      }
      socketRef.current = socket;
      socket.emit("booking:join", bookingId);
      socket.on("message:new", (message: Message) => {
        if (message.bookingId === bookingId) {
          setMessages((prev) => [...prev, message]);
          if (message.from !== user?._id) markRead(bookingId);
        }
      });
      socket.on("chat:notice", (n: { bookingId: string; text: string }) => {
        if (n.bookingId === bookingId) setNotice(n.text);
      });
    });

    return () => {
      active = false;
      socketRef.current?.disconnect();
    };
  }, [bookingId]);

  useEffect(() => {
    if (messages.length) listRef.current?.scrollToEnd({ animated: true });
  }, [messages.length]);

  function send() {
    const trimmed = text.trim();
    if (!trimmed || !socketRef.current) return;
    socketRef.current.emit("message:send", { bookingId, text: trimmed });
    setText("");
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={insets.top}
    >
      <FlatList
        ref={listRef}
        style={styles.list}
        contentContainerStyle={[styles.listContent, messages.length === 0 && styles.listContentEmpty]}
        data={messages}
        keyExtractor={(m) => m._id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          !loading ? <Text style={styles.emptyText}>Abhi koi message nahi hai — "Namaste" bolke shuru karein!</Text> : null
        }
        renderItem={({ item }) => {
          const mine = item.from === user?._id;
          return (
            <View style={[styles.bubbleRow, mine && styles.bubbleRowMine]}>
              <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>{item.text}</Text>
              </View>
            </View>
          );
        }}
      />

      {notice && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      )}

      <View style={[styles.inputRow, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <TextInput
          style={styles.input}
          placeholder="Message likhein..."
          placeholderTextColor={colors.ink300}
          value={text}
          onChangeText={setText}
        />
        <TouchableOpacity style={styles.sendButton} onPress={send} disabled={!text.trim()}>
          <SendIcon size={17} color={colors.white} />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  notice: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.amberTint,
  },
  noticeText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.amberDark },
  screen: { flex: 1, backgroundColor: colors.bg },
  list: { flex: 1 },
  listContent: { padding: spacing.lg, gap: spacing.sm },
  listContentEmpty: { flexGrow: 1, justifyContent: "center" },
  emptyText: {
    textAlign: "center",
    fontFamily: fonts.semibold,
    color: colors.ink500,
    fontSize: 13,
    paddingHorizontal: spacing.xxl,
  },
  bubbleRow: { flexDirection: "row", justifyContent: "flex-start" },
  bubbleRowMine: { justifyContent: "flex-end" },
  bubble: { maxWidth: "78%", paddingVertical: 10, paddingHorizontal: 14, borderRadius: radii.lg },
  bubbleTheirs: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  bubbleMine: { backgroundColor: colors.accent, borderBottomRightRadius: 4 },
  bubbleText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink900 },
  bubbleTextMine: { color: colors.white },
  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  input: {
    flex: 1,
    maxHeight: 100,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.ink900,
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
});
