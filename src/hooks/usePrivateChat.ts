import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import {
  PRIVATE_CHAT_RATE_LIMIT_MS,
  appendCappedMessage,
  pickAiChatReply,
  validatePrivateChatMessage,
  type PrivateChatMessage,
} from '../game/privateChat';
import { getSocket } from '../network/socketClient';

export interface ChatParticipant {
  id: string;
  name: string;
  role: 'banker' | 'player';
  isBot?: boolean;
}

interface UsePrivateChatOptions {
  mode: 'online' | 'solo';
  myPlayerId: string;
  myRole: 'banker' | 'player';
  phase: string;
  participants: ChatParticipant[];
}

export function usePrivateChat({
  mode,
  myPlayerId,
  myRole,
  phase,
  participants,
}: UsePrivateChatOptions) {
  const [activeTargetId, setActiveTargetId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<
    Record<string, PrivateChatMessage[]>
  >({});
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [mutedPlayers, setMutedPlayers] = useState<Record<string, boolean>>({});
  const [rateLimited, setRateLimited] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const activeTargetIdRef = useRef<string | null>(activeTargetId);
  const mutedPlayersRef = useRef<Record<string, boolean>>(mutedPlayers);
  const myRoleRef = useRef<'banker' | 'player'>(myRole);
  const phaseRef = useRef<string>(phase);
  const participantsRef = useRef<ChatParticipant[]>(participants);
  const lastSentAtRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    activeTargetIdRef.current = activeTargetId;
  }, [activeTargetId]);

  useEffect(() => {
    mutedPlayersRef.current = mutedPlayers;
  }, [mutedPlayers]);

  useEffect(() => {
    myRoleRef.current = myRole;
  }, [myRole]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  // Clear timers on unmount
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.length = 0;
    };
  }, []);

  // Clear conversations when a participant leaves the room
  const participantIdsKey = useMemo(
    () => participants.map((p) => p.id).sort().join(','),
    [participants]
  );

  useEffect(() => {
    const presentIds = new Set(participantsRef.current.map((p) => p.id));
    const t = window.setTimeout(() => {
      setConversations((prev) => {
        const next: Record<string, PrivateChatMessage[]> = {};
        let changed = false;
        for (const [id, msgs] of Object.entries(prev)) {
          if (presentIds.has(id)) {
            next[id] = msgs;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setUnreadCounts((prev) => {
        const next: Record<string, number> = {};
        let changed = false;
        for (const [id, count] of Object.entries(prev)) {
          if (presentIds.has(id)) {
            next[id] = count;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setActiveTargetId((prev) => (prev && !presentIds.has(prev) ? null : prev));
    }, 0);
    return () => window.clearTimeout(t);
  }, [participantIdsKey]);

  // When banker rotates onto current viewer, clear unread badges (banker cannot use private chat)
  useEffect(() => {
    if (myRole !== 'banker') return;
    const t = window.setTimeout(() => {
      setUnreadCounts({});
    }, 0);
    return () => window.clearTimeout(t);
  }, [myRole]);

  // Online Socket.IO listener for chat:private:receive
  useEffect(() => {
    if (mode !== 'online') return;
    const socket = getSocket();

    const onReceive = (payload: {
      fromPlayerId?: string;
      message?: string;
      timestamp?: number;
    }) => {
      const fromId = String(payload?.fromPlayerId ?? '').trim();
      const text = String(payload?.message ?? '');
      const ts = Number(payload?.timestamp) || Date.now();
      if (!fromId || !text) return;
      if (myRoleRef.current === 'banker') return;
      if (mutedPlayersRef.current[fromId]) return;

      const msg: PrivateChatMessage = {
        id: `rx-${ts}-${Math.random().toString(36).slice(2, 7)}`,
        fromPlayerId: fromId,
        toPlayerId: myPlayerId,
        message: text,
        timestamp: ts,
      };

      setConversations((prev) => ({
        ...prev,
        [fromId]: appendCappedMessage(prev[fromId], msg),
      }));

      if (activeTargetIdRef.current !== fromId) {
        setUnreadCounts((prev) => ({
          ...prev,
          [fromId]: (prev[fromId] ?? 0) + 1,
        }));
      }
      soundEngine.playChatNotification();
    };

    socket.on('chat:private:receive', onReceive);
    return () => {
      socket.off('chat:private:receive', onReceive);
    };
  }, [mode, myPlayerId]);

  const scheduleErrorClear = useCallback((msg: string) => {
    setErrorText(msg);
    const t = window.setTimeout(() => {
      setErrorText((curr) => (curr === msg ? null : curr));
    }, 2600);
    timersRef.current.push(t);
  }, []);

  const startRateLimitCooldown = useCallback((ms = PRIVATE_CHAT_RATE_LIMIT_MS) => {
    setRateLimited(true);
    const t = window.setTimeout(() => {
      setRateLimited(false);
    }, Math.max(150, ms));
    timersRef.current.push(t);
  }, []);

  const openChat = useCallback((targetId: string) => {
    soundEngine.playButtonClick();
    setErrorText(null);
    setActiveTargetId(targetId);
    setUnreadCounts((prev) => {
      if (!prev[targetId]) return prev;
      const next = { ...prev };
      delete next[targetId];
      return next;
    });
  }, []);

  const closeChat = useCallback(() => {
    setActiveTargetId(null);
    setErrorText(null);
  }, []);

  const toggleMute = useCallback((playerId: string) => {
    soundEngine.playButtonClick();
    setMutedPlayers((prev) => {
      const nextMuted = !prev[playerId];
      return { ...prev, [playerId]: nextMuted };
    });
    setUnreadCounts((prev) => {
      if (!prev[playerId]) return prev;
      const next = { ...prev };
      delete next[playerId];
      return next;
    });
  }, []);

  const clearAllChats = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current.length = 0;
    setActiveTargetId(null);
    setConversations({});
    setUnreadCounts({});
    setErrorText(null);
    setRateLimited(false);
  }, []);

  const sendMessage = useCallback(
    (toPlayerId: string, rawMessage: string): boolean => {
      const target = participantsRef.current.find((p) => p.id === toPlayerId);
      if (!target) {
        scheduleErrorClear('Recipient not found.');
        return false;
      }

      if (myRoleRef.current === 'banker' || target.role === 'banker') {
        scheduleErrorClear('Banker cannot send or receive private messages.');
        return false;
      }

      const now = Date.now();
      const elapsed = now - lastSentAtRef.current;
      if (elapsed < PRIVATE_CHAT_RATE_LIMIT_MS) {
        scheduleErrorClear('Please wait 1 second between messages.');
        startRateLimitCooldown(PRIVATE_CHAT_RATE_LIMIT_MS - elapsed);
        return false;
      }

      const validation = validatePrivateChatMessage(rawMessage, phaseRef.current);
      if (!validation.ok) {
        scheduleErrorClear(validation.error);
        return false;
      }

      setErrorText(null);
      lastSentAtRef.current = now;
      startRateLimitCooldown(PRIVATE_CHAT_RATE_LIMIT_MS);
      soundEngine.playButtonClick();

      if (mode === 'online') {
        getSocket().emit(
          'chat:private:send',
          { toPlayerId, message: validation.message },
          (res?: {
            ok: boolean;
            error?: string;
            retryAfterMs?: number;
            message?: string;
            timestamp?: number;
          }) => {
            if (!res) return;
            if (!res.ok) {
              scheduleErrorClear(res.error || 'Could not send message.');
              if (res.retryAfterMs && res.retryAfterMs > 0) {
                startRateLimitCooldown(res.retryAfterMs);
              }
              return;
            }
            const ts = res.timestamp || Date.now();
            const sentMsg: PrivateChatMessage = {
              id: `tx-${ts}-${Math.random().toString(36).slice(2, 7)}`,
              fromPlayerId: myPlayerId,
              toPlayerId,
              message: res.message || validation.message,
              timestamp: ts,
            };
            setConversations((prev) => ({
              ...prev,
              [toPlayerId]: appendCappedMessage(prev[toPlayerId], sentMsg),
            }));
          }
        );
        return true;
      }

      // Solo vs AI mode: record outgoing message & schedule AI canned reaction
      const sentMsg: PrivateChatMessage = {
        id: `tx-${now}-${Math.random().toString(36).slice(2, 7)}`,
        fromPlayerId: myPlayerId,
        toPlayerId,
        message: validation.message,
        timestamp: now,
      };
      setConversations((prev) => ({
        ...prev,
        [toPlayerId]: appendCappedMessage(prev[toPlayerId], sentMsg),
      }));

      const delayMs = 650 + Math.floor(Math.random() * 850);
      const replyTimer = window.setTimeout(() => {
        const latestTarget = participantsRef.current.find((p) => p.id === toPlayerId);
        if (!latestTarget) return;
        if (myRoleRef.current === 'banker' || latestTarget.role === 'banker') return;
        if (mutedPlayersRef.current[toPlayerId]) return;

        const replyTs = Date.now();
        const replyMsg: PrivateChatMessage = {
          id: `ai-${replyTs}-${Math.random().toString(36).slice(2, 7)}`,
          fromPlayerId: toPlayerId,
          toPlayerId: myPlayerId,
          message: pickAiChatReply(phaseRef.current),
          timestamp: replyTs,
        };
        setConversations((prev) => ({
          ...prev,
          [toPlayerId]: appendCappedMessage(prev[toPlayerId], replyMsg),
        }));
        if (activeTargetIdRef.current !== toPlayerId) {
          setUnreadCounts((prev) => ({
            ...prev,
            [toPlayerId]: (prev[toPlayerId] ?? 0) + 1,
          }));
        }
        soundEngine.playChatNotification();
      }, delayMs);
      timersRef.current.push(replyTimer);
      return true;
    },
    [mode, myPlayerId, scheduleErrorClear, startRateLimitCooldown]
  );

  const otherParticipants = useMemo(
    () => participants.filter((p) => p.id !== myPlayerId),
    [participants, myPlayerId]
  );

  const openDefaultChat = useCallback(() => {
    const others = participantsRef.current.filter((p) => p.id !== myPlayerId);
    if (others.length === 0) return;
    // Prefer someone with unread messages, then first non-banker player, then first opponent
    const preferred =
      others.find((p) => p.role !== 'banker' && (unreadCounts[p.id] ?? 0) > 0) ??
      others.find((p) => p.role !== 'banker') ??
      others[0];
    openChat(preferred.id);
  }, [myPlayerId, unreadCounts, openChat]);

  const totalUnreadCount = useMemo(
    () =>
      Object.entries(unreadCounts).reduce(
        (sum, [id, count]) => (mutedPlayers[id] ? sum : sum + count),
        0
      ),
    [unreadCounts, mutedPlayers]
  );

  const activeTarget = useMemo(
    () => participants.find((p) => p.id === activeTargetId) ?? null,
    [participants, activeTargetId]
  );

  const activeMessages = useMemo(
    () => (activeTargetId ? conversations[activeTargetId] ?? [] : []),
    [conversations, activeTargetId]
  );

  const canChatWith = useCallback(
    (targetRole: 'banker' | 'player') => myRole !== 'banker' && targetRole !== 'banker',
    [myRole]
  );

  return {
    activeTarget,
    activeMessages,
    otherParticipants,
    unreadCounts,
    totalUnreadCount,
    mutedPlayers,
    rateLimited,
    errorText,
    openChat,
    openDefaultChat,
    closeChat,
    toggleMute,
    sendMessage,
    clearAllChats,
    canChatWith,
  };
}
