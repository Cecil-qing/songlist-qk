import type { PickSource } from '$lib/pick-types';

export const PICK_TITLE_MAX_LENGTH = 30;
export const DANMAKU_RAW_TEXT_MAX_LENGTH = 200;

/** 歌名文字归一化：去首尾空格、全角空格转半角、连续空格合并 */
export const normalizePickTitle = (value: string) =>
  String(value ?? '')
    .replace(/\u3000/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

/** 同歌/已唱按歌名文字比较用的 key（与数据库 pick_title_key 对齐） */
export const pickTitleKey = (title: string) => normalizePickTitle(title).toLowerCase();

export type ParsedDanmakuCommand =
  | { ok: true; title: string }
  | { ok: false; code: 'format_invalid' | 'empty_title' | 'title_too_long'; message: string };

/**
 * 弹幕指令解析（与方案一致）：
 * - 点歌 七里香 ✅
 * - （点歌 七里香） / (点歌 七里香) ✅
 * - 点歌七里香 / （点歌七里香） ❌（必须“点歌”后有空格）
 * - 只认以“点歌”开头；其余内容全部作为歌名
 */
export const parseDanmakuCommand = (rawText: string): ParsedDanmakuCommand => {
  const raw = String(rawText ?? '').trim();

  if (!raw) {
    return { ok: false, code: 'format_invalid', message: '需要“点歌 歌名”格式' };
  }

  const bracketMatch = raw.match(/^[（(]([\s\S]*)[）)]$/);
  const inner = (bracketMatch ? bracketMatch[1] : raw).trim();

  if (!inner.startsWith('点歌')) {
    return { ok: false, code: 'format_invalid', message: '需要“点歌 歌名”格式' };
  }

  const commandMatch = inner.match(/^点歌[ \t\u3000]+([\s\S]*)$/);

  if (!commandMatch) {
    return { ok: false, code: 'format_invalid', message: '需要“点歌 歌名”格式（点歌后要有空格）' };
  }

  const title = normalizePickTitle(commandMatch[1]);

  if (!title) {
    return { ok: false, code: 'empty_title', message: '歌名为空' };
  }

  if ([...title].length > PICK_TITLE_MAX_LENGTH) {
    return { ok: false, code: 'title_too_long', message: `歌名超过 ${PICK_TITLE_MAX_LENGTH} 个字符` };
  }

  return { ok: true, title };
};

export const pickSourceLabels: Record<PickSource, string> = {
  web: '点歌台网页',
  danmaku: 'B站弹幕'
};

/** 点歌人展示名：网页点歌显示“点歌台”，弹幕点歌显示 B 站昵称 */
export const getPickRequesterName = (source: PickSource | string | null | undefined, requesterName?: string | null) => {
  if (source === 'danmaku') {
    const name = String(requesterName ?? '').trim();

    return name || 'B站用户';
  }

  return '点歌台';
};

export const pickEventResultLabels: Record<string, string> = {
  enqueued: '已入队',
  duplicate_msg: '重复弹幕',
  song_in_queue: '同歌已在队列',
  song_played_recently: '刚唱过（10 分钟内）',
  cooldown: '用户冷却中',
  queue_full: '队列已满',
  closed: '未开播',
  format_invalid: '格式不符',
  empty_title: '歌名为空',
  title_too_long: '歌名超长',
  bad_request: '请求无效',
  server_error: '服务异常'
};
