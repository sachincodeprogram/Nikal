import * as Notifications from "expo-notifications";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { api } from "../api/client";
import { connectSocket } from "../api/socket";
import { useAuth } from "./AuthContext";

// Unread chat messages, for the red dots: in total, per role (My Bookings is
// where the user is a passenger, My Published Rides where they drive) and per
// booking (the chat button on each card).
type Counts = { total: number; asPassenger: number; asDriver: number; byBooking: Record<string, number> };

const EMPTY: Counts = { total: 0, asPassenger: 0, asDriver: 0, byBooking: {} };

type UnreadValue = Counts & {
  refresh: () => void;
  // A chat screen opened (bookingId) or closed (null). Its messages are read.
  setOpenChat: (bookingId: string | null) => void;
  // A message arrived in the open chat: it is read too.
  markRead: (bookingId: string) => void;
};

const UnreadContext = createContext<UnreadValue>({
  ...EMPTY,
  refresh: () => {},
  setOpenChat: () => {},
  markRead: () => {},
});

export function UnreadProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [counts, setCounts] = useState<Counts>(EMPTY);
  const openChat = useRef<string | null>(null);

  const refresh = useCallback(() => {
    if (!user) return;
    api
      .get<Counts>("/messages/unread")
      .then(({ data }) => {
        // The chat on screen is read, even if the server hasn't caught up.
        const open = openChat.current;
        setCounts(open && data.byBooking[open] ? clear(data, open) : data);
      })
      .catch(() => {});
  }, [user]);

  const markRead = useCallback(
    (bookingId: string) => {
      setCounts((c) => (c.byBooking[bookingId] ? clear(c, bookingId) : c));
      api
        .post(`/messages/${bookingId}/read`)
        .then(refresh) // exact role totals come from the server
        .catch(() => {});
    },
    [refresh]
  );

  const setOpenChat = useCallback(
    (bookingId: string | null) => {
      openChat.current = bookingId;
      if (bookingId) markRead(bookingId);
    },
    [markRead]
  );

  useEffect(() => {
    if (!user) {
      setCounts(EMPTY);
      return;
    }
    refresh();

    // Live: the server tells us the moment a message arrives.
    let active = true;
    let socket: Awaited<ReturnType<typeof connectSocket>> | null = null;
    connectSocket().then((s) => {
      if (!active) {
        s.disconnect();
        return;
      }
      socket = s;
      s.on("message:unread", refresh);
      s.on("connect", refresh); // catch up after a reconnect
    });

    // Back from the background, or a push arrived: the socket may have slept.
    const appSub = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    const pushSub = Notifications.addNotificationReceivedListener(refresh);

    return () => {
      active = false;
      socket?.disconnect();
      appSub.remove();
      pushSub.remove();
    };
  }, [user, refresh]);

  const value = useMemo(() => ({ ...counts, refresh, setOpenChat, markRead }), [counts, refresh, setOpenChat, markRead]);
  return <UnreadContext.Provider value={value}>{children}</UnreadContext.Provider>;
}

// Counts with one booking's messages taken off the per-booking and overall
// numbers. The role totals are corrected by the refresh that follows.
function clear(c: Counts, bookingId: string): Counts {
  const n = c.byBooking[bookingId] ?? 0;
  const byBooking = { ...c.byBooking };
  delete byBooking[bookingId];
  return { ...c, total: Math.max(0, c.total - n), byBooking };
}

export function useUnread() {
  return useContext(UnreadContext);
}
