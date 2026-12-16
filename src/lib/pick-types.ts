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
  startedAt: string | null;
}

export interface PickQueueItem {
  id: string;
  songId: string;
  title: string;
  artist: string;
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
  state?: PickMeState;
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
