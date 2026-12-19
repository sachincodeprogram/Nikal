import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useEffect, useRef, useState } from "react";
import {
  FlatList,
  Keyboard,
  Platform,
  ScrollView,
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
import { CallButton, BookingContact, fetchContact, useContactActions } from "../components/ContactActions";
import { LockIcon, SendIcon } from "../components/icons";
import { useAuth } from "../context/AuthContext";
import { useUnread } from "../context/UnreadContext";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, spacing } from "../theme";
import { KeyboardLift } from "../components/KeyboardAware";
import { Message } from "../types";

type Props = NativeStackScreenProps<RootStackParamList, "Chat">;

const QUICK_REPLIES = [
  "Main pickup point par hoon",
  "5 min me pahunch raha hoon",
  "Thoda late ho raha hoon",
  "Aap kahan ho?",
  "Theek hai, dhanyavaad",
];

export default function ChatScreen({ route, navigation }: Props) {
  const { bookingId, otherUserName } = route.params;
  const { user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  // Shown when the other side is driving and won't be able to reply.
  const [notice, setNotice] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const listRef = useRef<FlatList>(null);
  const insets = useSafeAreaInsets();
  // How far the chat starts below the top of the screen (status bar +
  // header): the keyboard lift needs it, or the input ends up under the keyboard.
  const rootRef = useRef<View>(null);
  const [topOffset, setTopOffset] = useState(0);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const { setOpenChat, markRead } = useUnread();
  // Chat and calls are open only while the booking is confirmed.
  const [contact, setContact] = useState<BookingContact | null>(null);
  // Already in the chat: "Send a message instead" just closes the sheet.
  const contactActions = useContactActions(() => {});
  const closed = contact ? !contact.canContact : false;

  useEffect(() => {
    let active = true;
    fetchContact(bookingId)
      .then((c) => active && setContact(c))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bookingId]);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        contact?.canContact ? (
          <CallButton
            tinted
            onPress={() => contactActions.call(bookingId, otherUserName)}
            loading={contactActions.loadingId === bookingId}
          />
        ) : null,
    });
  }, [navigation, contact?.canContact, contactActions.loadingId, bookingId, otherUserName]);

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
      socket.on("chat:notice", (n: { bookingId: string; text: string; closed?: boolean }) => {
        if (n.bookingId !== bookingId) return;
        if (n.closed) fetchContact(bookingId).then(setContact).catch(() => {});
        else setNotice(n.text);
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

  function send(quick?: string) {
    const trimmed = (quick ?? text).trim();
    if (!trimmed || !socketRef.current || closed) return;
    socketRef.current.emit("message:send", { bookingId, text: trimmed });
    if (!quick) setText("");
  }

  return (
    <View
      ref={rootRef}
      style={styles.screen}
      onLayout={() => rootRef.current?.measureInWindow((_x, y) => setTopOffset(y))}
    >
    <KeyboardLift style={styles.screen} keyboardVerticalOffset={topOffset}>
      <FlatList
        ref={listRef}
        style={styles.list}
        contentContainerStyle={[styles.listContent, messages.length === 0 && styles.listContentEmpty]}
        data={messages}
        keyExtractor={(m) => m._id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          !loading ? (
            <Text style={styles.emptyText}>
              {closed
                ? "Is booking par koi message nahi hua."
                : `${otherUserName ?? "Unhe"} ko message karo. Neeche ke jhatpat jawab se ek tap me bhej sakte ho.`}
            </Text>
          ) : null
        }
        renderItem={({ item }) => {
          const mine = item.from === user?._id;
          return (
            <View style={[styles.bubbleRow, mine && styles.bubbleRowMine]}>
              <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>{item.text}</Text>
                <Text style={[styles.bubbleTime, mine && styles.bubbleTimeMine]}>
                  {new Date(item.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                </Text>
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

      {closed ? (
        <View style={[styles.closedBar, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
          <LockIcon size={15} color={colors.ink500} />
          <Text style={styles.closedText}>{contact?.reason}</Text>
        </View>
      ) : (
        <>
        {/* One-tap messages for the moments that matter on a trip. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.quickBar}
          contentContainerStyle={styles.quickRow}
        >
          {QUICK_REPLIES.map((q) => (
            <TouchableOpacity key={q} style={styles.quickChip} onPress={() => send(q)} activeOpacity={0.75}>
              <Text style={styles.quickText}>{q}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <View style={[styles.inputRow, { borderTopWidth: 0 }, { paddingBottom: keyboardOpen ? spacing.md : Math.max(insets.bottom, spacing.lg) }]}>
          <TextInput
            style={styles.input}
            placeholder="Message likho…"
            placeholderTextColor={colors.ink300}
            value={text}
            onChangeText={setText}
            multiline
          />
          <TouchableOpacity style={[styles.sendButton, !text.trim() && styles.sendDisabled]} onPress={() => send()} disabled={!text.trim()}>
            <SendIcon size={17} color={colors.white} />
          </TouchableOpacity>
        </View>
        </>
      )}
      {contactActions.sheet}
    </KeyboardLift>
    </View>
  );
}

const styles = StyleSheet.create({
  closedBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  closedText: { flex: 1, fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink500 },
  sendDisabled: { opacity: 0.5 },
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
  bubbleTime: { fontFamily: fonts.semibold, fontSize: 10.5, color: colors.ink400, marginTop: 3, alignSelf: "flex-end" },
  bubbleTimeMine: { color: "rgba(255,255,255,0.75)" },
  quickBar: { flexGrow: 0, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  quickRow: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  quickChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.accentTint,
    borderWidth: 1,
    borderColor: colors.accentTint2,
  },
  quickText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark },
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
