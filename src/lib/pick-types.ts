export type PickSource = 'web' | 'danmaku';

export interface PickSettings {
  isOpen: boolean;
  cooldownSeconds: number;
  queueLimit: number;
  playedBlockMinutes: number;
}

export interface PickCurrent {
  id: string;
  songId: string;
  title: string;
  artist: string;
  /** 歌名文字归一化 key（同歌/已唱比较用） */
  titleKey: string;
  source: PickSource;
  /** 已按来源映射好的展示名：网页=点歌台，弹幕=B站昵称 */
  requesterName: string;
  startedAt: string | null;
}

export interface PickQueueItem {
  id: string;
  songId: string;
  title: string;
  artist: string;
  titleKey: string;
  source: PickSource;
  requesterName: string;
  position: number;
  createdAt: string;
}

export interface PickConsoleState {
  serverTime: string;
  isOpen: boolean;
  settings: PickSettings;
  current: PickCurrent | null;
  queue: PickQueueItem[];
  queueCount: number;
  queueLimit: number;
}

export interface PickPlayedBlock {
  songId: string;
  titleKey: string;
  until: string;
}

export interface PickMeState extends PickConsoleState {
  /** 当前请求 IP 的点歌冷却截止时间；null 表示可以点歌 */
  cooldownUntil: string | null;
  /** 已唱完、仍在 10 分钟保护期内的歌曲 */
  playedBlocks: PickPlayedBlock[];
}

export interface PickApiResult {
  ok: boolean;
  code?: string;
  message?: string;
  pickId?: string;
  position?: number;
  queueCount?: number;
  cooldownSeconds?: number;
  retryAfterSeconds?: number;
  removed?: number;
  title?: string;
  state?: PickMeState;
}

export interface PickDanmakuEvent {
  id: string;
  msgId: string;
  /** B站 UID 的 HMAC（仅内部/记录用，不展示原始 UID） */
  uidHash: string;
  uname: string;
  rawText: string;
  songTitle: string;
  resultCode: string;
  resultMessage: string;
  createdAt: string;
}

export interface PickDanmakuIngestResult {
  ok: boolean;
  code: string;
  message: string;
  pickId?: string;
  position?: number;
  queueCount?: number;
  retryAfterSeconds?: number;
}

export const pickAdminActions = [
  'open',
  'close',
  'start',
  'finish',
  'skip_current',
  'skip_queued',
  'clear_queue'
] as const;

export type PickAdminAction = (typeof pickAdminActions)[number];
