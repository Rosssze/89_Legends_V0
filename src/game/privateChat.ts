export const PRIVATE_CHAT_QUICK_PHRASES = [
  '好牌！',
  '唔好補！',
  '補啦！',
  '勁！',
  '😂',
  '🔥',
] as const;

export const PRIVATE_CHAT_MAX_LENGTH = 100;
export const PRIVATE_CHAT_MAX_HISTORY = 50;
export const PRIVATE_CHAT_RATE_LIMIT_MS = 1000;

export const AI_CHAT_REPLIES = [
  'Nice hand!',
  '唔好補啦！',
  '好牌！',
  '勁喎！',
  '呢鋪有睇頭！',
  '搏唔搏好呢？😂',
  '加油！🔥',
  '睇定啲先！',
] as const;

export interface PrivateChatMessage {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  message: string;
  timestamp: number;
}

const QUICK_PHRASE_SET = new Set<string>(PRIVATE_CHAT_QUICK_PHRASES);

const HAND_IN_PROGRESS_PHASES = new Set<string>([
  'dealing',
  'player_turns',
  'banker_turn',
]);

export function isHandInProgressPhase(phase: string): boolean {
  return HAND_IN_PROGRESS_PHASES.has(phase);
}

export function isQuickPhrase(message: string): boolean {
  return QUICK_PHRASE_SET.has(message);
}

const UNICODE_SUIT_PATTERN =
  /(?:10|[2-9]|[ajqk])\s*[♠♥♦♣♤♡♢♧]|[♠♥♦♣♤♡♢♧]\s*(?:10|[2-9]|[ajqk])/i;

const EN_RANK_THEN_SUIT_PATTERN =
  /(?:^|[^a-z0-9])(?:10|[2-9]|[ajqk]|ace|king|queen|jack|ten)\s*(?:of\s+)?(?:spades?|hearts?|diamonds?|clubs?)\b/i;

const EN_SUIT_THEN_RANK_PATTERN =
  /\b(?:spades?|hearts?|diamonds?|clubs?)\s*(?:10|[2-9]|[ajqk]|ace|king|queen|jack|ten)(?:$|[^a-z0-9])/i;

const ZH_CARD_PATTERN =
  /(?:黑桃|葵扇|紅心|红心|紅桃|红桃|方塊|方块|階磚|阶砖|梅花|草花)\s*(?:10|[2-9]|[ajqk]|[二三四五六七八九十煙烟公囡勾])|(?:10|[2-9]|[ajqk]|[二三四五六七八九十煙烟公囡勾])\s*(?:黑桃|葵扇|紅心|红心|紅桃|红桃|方塊|方块|階磚|阶砖|梅花|草花)/i;

export function containsCardInfo(message: string): boolean {
  return (
    UNICODE_SUIT_PATTERN.test(message) ||
    EN_RANK_THEN_SUIT_PATTERN.test(message) ||
    EN_SUIT_THEN_RANK_PATTERN.test(message) ||
    ZH_CARD_PATTERN.test(message)
  );
}

export type ChatValidationResult =
  | { ok: true; message: string }
  | {
      ok: false;
      code: 'EMPTY' | 'TOO_LONG' | 'CARD_INFO_BLOCKED' | 'QUICK_PHRASE_ONLY';
      error: string;
    };

export function validatePrivateChatMessage(
  rawMessage: string,
  phase: string
): ChatValidationResult {
  const trimmed = rawMessage.trim();
  if (!trimmed) {
    return { ok: false, code: 'EMPTY', error: 'Message cannot be empty.' };
  }
  if (trimmed.length > PRIVATE_CHAT_MAX_LENGTH) {
    return {
      ok: false,
      code: 'TOO_LONG',
      error: `Message must be ${PRIVATE_CHAT_MAX_LENGTH} characters or less.`,
    };
  }
  if (isHandInProgressPhase(phase)) {
    if (containsCardInfo(trimmed)) {
      return {
        ok: false,
        code: 'CARD_INFO_BLOCKED',
        error: 'Card ranks/suits cannot be sent during a hand.',
      };
    }
    if (!isQuickPhrase(trimmed)) {
      return {
        ok: false,
        code: 'QUICK_PHRASE_ONLY',
        error: '開牌期間只可以用短句',
      };
    }
  }
  return { ok: true, message: trimmed };
}

export function appendCappedMessage(
  existing: PrivateChatMessage[] | undefined,
  nextMsg: PrivateChatMessage
): PrivateChatMessage[] {
  const list = existing ? [...existing, nextMsg] : [nextMsg];
  if (list.length > PRIVATE_CHAT_MAX_HISTORY) {
    return list.slice(list.length - PRIVATE_CHAT_MAX_HISTORY);
  }
  return list;
}

export function pickAiChatReply(phase: string): string {
  if (isHandInProgressPhase(phase)) {
    const handReplies = ['好牌！', '唔好補！', '補啦！', '勁！', '😂', '🔥'];
    return handReplies[Math.floor(Math.random() * handReplies.length)];
  }
  return AI_CHAT_REPLIES[Math.floor(Math.random() * AI_CHAT_REPLIES.length)];
}
