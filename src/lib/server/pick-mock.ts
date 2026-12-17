import { randomUUID } from 'node:crypto';

import { getPickRequesterName, normalizePickTitle, pickTitleKey } from '$lib/danmaku';
import type {
  PickAdminAction,
  PickApiResult,
  PickCurrent,
  PickDanmakuEvent,
  PickMeState,
  PickPlayedBlock,
  PickQueueItem,
  PickSettings,
  PickSource
} from '$lib/pick-types';

/**
 * 仅本机开发用的内存点歌存储（PICK_MOCK=1 且 dev 模式才启用）。
 * 不写任何数据库；所有规则与线上 RPC 对齐，方便离线联调弹幕点歌/昵称展示。
 */
type PickStatus = 'queued' | 'playing' | 'played' | 'skipped';

type MockPick = {
  id: string;
  songId: string;
  title: string;
  artist: string;
  titleKey: string;
  source: PickSource;
  requesterName: string;
  identityHash: string;
  danmakuMsgId: string | null;
  status: PickStatus;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
};

type MockEvent = {
  id: string;
  msgId: string;
  uidHash: string;
  uname: string;
  rawText: string;
  songTitle: string;
  resultCode: string;
  resultMessage: string;
  createdAt: string;
};

type MockStore = {
  settings: PickSettings;
  picks: MockPick[];
  events: MockEvent[];
};

const STORE_KEY = '__songlist_pick_mock_store_v1';
const MINUTE_MS = 60 * 1000;

const createStore = (): MockStore => ({
  settings: { isOpen: false, cooldownSeconds: 120, queueLimit: 20, playedBlockMinutes: 10 },
  picks: [],
  events: []
});

const getStore = (): MockStore => {
  const holder = globalThis as unknown as Record<string, MockStore | undefined>;

  if (!holder[STORE_KEY]) {
    holder[STORE_KEY] = createStore();
  }

  return holder[STORE_KEY] as MockStore;
};

export const mockResetPickStore = () => {
  const holder = globalThis as unknown as Record<string, MockStore | undefined>;
  holder[STORE_KEY] = createStore();
};

const iso = (ms: number) => new Date(ms).toISOString();

const mapCurrent = (pick: MockPick): PickCurrent => ({
  id: pick.id,
  songId: pick.songId,
  title: pick.title,
  artist: pick.artist,
  titleKey: pick.titleKey,
  source: pick.source,
  requesterName: getPickRequesterName(pick.source, pick.requesterName),
  startedAt: iso(pick.startedAt ?? pick.createdAt)
});

const mapQueueItem = (pick: MockPick, position: number): PickQueueItem => ({
  id: pick.id,
  songId: pick.songId,
  title: pick.title,
  artist: pick.artist,
  titleKey: pick.titleKey,
  source: pick.source,
  requesterName: getPickRequesterName(pick.source, pick.requesterName),
  position,
  createdAt: iso(pick.createdAt)
});

const activeCount = (store: MockStore) =>
  store.picks.filter((pick) => pick.status === 'queued' || pick.status === 'playing').length;

const queuedCount = (store: MockStore) => store.picks.filter((pick) => pick.status === 'queued').length;

const latestByIdentity = (store: MockStore, identityHash: string) =>
  store.picks.filter((pick) => pick.identityHash === identityHash).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;

const playedBlockUntil = (store: MockStore, titleKey: string, now: number) => {
  if (store.settings.playedBlockMinutes <= 0) {
    return 0;
  }

  const blockMs = store.settings.playedBlockMinutes * MINUTE_MS;
  let latest = 0;

  for (const pick of store.picks) {
    if (pick.status !== 'played' || pick.titleKey !== titleKey || pick.finishedAt === null) {
      continue;
    }

    const until = pick.finishedAt + blockMs;

    if (until > now && until > latest) {
      latest = until;
    }
  }

  return latest;
};

const cooldownMessage = (remainingMs: number) => {
  const total = Math.max(1, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;

  return `还需等待 ${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

export const mockGetPickState = ({ ipHash = null }: { ipHash?: string | null } = {}): PickMeState => {
  const store = getStore();
  const now = Date.now();
  const active = store.picks
    .filter((pick) => pick.status === 'queued' || pick.status === 'playing')
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const playing = active.find((pick) => pick.status === 'playing') ?? null;
  const queued = active.filter((pick) => pick.status === 'queued');

  const current = playing ? mapCurrent(playing) : null;
  const queue = queued.map((pick, index) => mapQueueItem(pick, index + 1));
  const queueCount = queue.length + (current ? 1 : 0);

  const playedBlocks: PickPlayedBlock[] = [];
  const seen = new Set<string>();

  for (const pick of store.picks) {
    if (pick.status !== 'played' || pick.finishedAt === null || seen.has(pick.titleKey)) {
      continue;
    }

    const until = playedBlockUntil(store, pick.titleKey, now);

    if (until > 0) {
      seen.add(pick.titleKey);
      playedBlocks.push({ songId: pick.songId, titleKey: pick.titleKey, until: iso(until) });
    }
  }

  let cooldownUntil: string | null = null;

  if (ipHash && store.settings.cooldownSeconds > 0) {
    const latest = latestByIdentity(store, ipHash);

    if (latest) {
      const until = latest.createdAt + store.settings.cooldownSeconds * 1000;

      if (until > now) {
        cooldownUntil = iso(until);
      }
    }
  }

  return {
    serverTime: iso(now),
    isOpen: store.settings.isOpen,
    settings: { ...store.settings },
    current,
    queue,
    queueCount,
    queueLimit: store.settings.queueLimit,
    cooldownUntil,
    playedBlocks
  };
};

export const mockCreateWebPick = ({
  song,
  ipHash
}: {
  song: { id: string; title: string; artist: string };
  ipHash: string;
}): PickApiResult => {
  const store = getStore();
  const now = Date.now();
  const titleKey = pickTitleKey(song.title);

  if (!store.settings.isOpen) {
    return { ok: false, code: 'closed', message: '未开播，暂不接受点歌' };
  }

  if (
    store.picks.some(
      (pick) =>
        (pick.status === 'queued' || pick.status === 'playing') &&
        (pick.songId === song.id || pick.titleKey === titleKey)
    )
  ) {
    return { ok: false, code: 'song_in_queue', message: '这首歌已经在排队了' };
  }

  const playedUntil = playedBlockUntil(store, titleKey, now);

  if (playedUntil > 0) {
    const remaining = playedUntil - now;

    return {
      ok: false,
      code: 'song_played_recently',
      retryAfterSeconds: Math.max(1, Math.ceil(remaining / 1000)),
      message: `刚唱过，${Math.max(1, Math.ceil(remaining / 60000))} 分钟后再点`
    };
  }

  if (store.settings.cooldownSeconds > 0) {
    const latest = latestByIdentity(store, ipHash);

    if (latest) {
      const until = latest.createdAt + store.settings.cooldownSeconds * 1000;

      if (until > now) {
        const remaining = until - now;

        return {
          ok: false,
          code: 'cooldown',
          retryAfterSeconds: Math.max(1, Math.ceil(remaining / 1000)),
          message: cooldownMessage(remaining)
        };
      }
    }
  }

  if (activeCount(store) >= store.settings.queueLimit) {
    return { ok: false, code: 'queue_full', message: `队列已满（${store.settings.queueLimit} 首）` };
  }

  const queuedBefore = queuedCount(store);
  const activeBefore = activeCount(store);
  const pick: MockPick = {
    id: randomUUID(),
    songId: song.id,
    title: song.title,
    artist: song.artist,
    titleKey,
    source: 'web',
    requesterName: '',
    identityHash: ipHash,
    danmakuMsgId: null,
    status: 'queued',
    createdAt: now,
    startedAt: null,
    finishedAt: null
  };
  store.picks.push(pick);

  return {
    ok: true,
    pickId: pick.id,
    position: queuedBefore + 1,
    queueCount: activeBefore + 1,
    cooldownSeconds: store.settings.cooldownSeconds,
    message: '已加入点歌队列'
  };
};

export const mockCreateDanmakuPick = ({
  title,
  requesterName,
  identityHash,
  msgId
}: {
  title: string;
  requesterName: string;
  identityHash: string;
  msgId: string;
}): PickApiResult => {
  const store = getStore();
  const now = Date.now();
  const normalizedTitle = normalizePickTitle(title);

  if (!normalizedTitle) {
    return { ok: false, code: 'empty_title', message: '歌名为空' };
  }

  if ([...normalizedTitle].length > 30) {
    return { ok: false, code: 'title_too_long', message: '歌名超过 30 个字符' };
  }

  if (store.picks.some((pick) => pick.danmakuMsgId === msgId)) {
    return { ok: false, code: 'duplicate_msg', message: '这条弹幕已经处理过了' };
  }

  if (!store.settings.isOpen) {
    return { ok: false, code: 'closed', message: '未开播，暂不接受点歌' };
  }

  const titleKey = pickTitleKey(normalizedTitle);

  if (store.picks.some((pick) => (pick.status === 'queued' || pick.status === 'playing') && pick.titleKey === titleKey)) {
    return { ok: false, code: 'song_in_queue', message: '这首歌已经在排队了' };
  }

  const playedUntil = playedBlockUntil(store, titleKey, now);

  if (playedUntil > 0) {
    const remaining = playedUntil - now;

    return {
      ok: false,
      code: 'song_played_recently',
      retryAfterSeconds: Math.max(1, Math.ceil(remaining / 1000)),
      message: `刚唱过，${Math.max(1, Math.ceil(remaining / 60000))} 分钟后再点`
    };
  }

  if (store.settings.cooldownSeconds > 0) {
    const latest = latestByIdentity(store, identityHash);

    if (latest) {
      const until = latest.createdAt + store.settings.cooldownSeconds * 1000;

      if (until > now) {
        const remaining = until - now;

        return {
          ok: false,
          code: 'cooldown',
          retryAfterSeconds: Math.max(1, Math.ceil(remaining / 1000)),
          message: cooldownMessage(remaining)
        };
      }
    }
  }

  if (activeCount(store) >= store.settings.queueLimit) {
    return { ok: false, code: 'queue_full', message: `队列已满（${store.settings.queueLimit} 首）` };
  }

  const queuedBefore = queuedCount(store);
  const activeBefore = activeCount(store);
  const name = String(requesterName ?? '').trim().slice(0, 64) || 'B站用户';
  const pick: MockPick = {
    id: randomUUID(),
    songId: '',
    title: normalizedTitle,
    artist: '',
    titleKey,
    source: 'danmaku',
    requesterName: name,
    identityHash,
    danmakuMsgId: msgId,
    status: 'queued',
    createdAt: now,
    startedAt: null,
    finishedAt: null
  };
  store.picks.push(pick);

  return {
    ok: true,
    pickId: pick.id,
    position: queuedBefore + 1,
    queueCount: activeBefore + 1,
    cooldownSeconds: store.settings.cooldownSeconds,
    title: normalizedTitle,
    message: '已加入点歌队列'
  };
};

const pickResultError = (code: string, message: string): PickApiResult => ({ ok: false, code, message });

export const mockRunAdminPickAction = (action: PickAdminAction, pickId: string | null = null): PickApiResult => {
  const store = getStore();
  const now = Date.now();

  if (action === 'open' || action === 'close') {
    store.settings.isOpen = action === 'open';

    return {
      ok: true,
      message: action === 'open' ? '直播点歌已开启' : '直播点歌已关闭：停止新点歌，已有队列保留'
    };
  }

  if (action === 'start') {
    if (store.picks.some((pick) => pick.status === 'playing')) {
      return pickResultError('already_playing', '当前已有正在播放的歌曲，请先点「已唱完」或「跳过」');
    }

    const candidate = pickId
      ? store.picks.find((pick) => pick.id === pickId && pick.status === 'queued')
      : store.picks
          .filter((pick) => pick.status === 'queued')
          .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0];

    if (!candidate) {
      return pickResultError('not_queued', '队列里没有可开始的歌曲');
    }

    candidate.status = 'playing';
    candidate.startedAt = now;

    return { ok: true, pickId: candidate.id, title: candidate.title, message: `已开始播放：${candidate.title}` };
  }

  if (action === 'finish') {
    const current = store.picks.find((pick) => pick.status === 'playing');

    if (!current) {
      return pickResultError('not_playing', '当前没有正在播放的歌曲');
    }

    current.status = 'played';
    current.finishedAt = now;

    return {
      ok: true,
      pickId: current.id,
      title: current.title,
      message: `已标记唱完：${current.title}（10 分钟内不可再点）`
    };
  }

  if (action === 'skip_current') {
    const current = store.picks.find((pick) => pick.status === 'playing');

    if (!current) {
      return pickResultError('not_playing', '当前没有正在播放的歌曲');
    }

    current.status = 'skipped';
    current.finishedAt = now;

    return { ok: true, pickId: current.id, title: current.title, message: `已跳过：${current.title}（不计入已唱）` };
  }

  if (action === 'skip_queued') {
    if (!pickId) {
      return pickResultError('bad_request', '缺少歌曲');
    }

    const queued = store.picks.find((pick) => pick.id === pickId && pick.status === 'queued');

    if (!queued) {
      return pickResultError('not_queued', '这首歌已经不在排队里了');
    }

    queued.status = 'skipped';
    queued.finishedAt = now;

    return { ok: true, pickId: queued.id, title: queued.title, message: `已从队列移除：${queued.title}` };
  }

  if (action === 'clear_queue') {
    let removed = 0;

    for (const pick of store.picks) {
      if (pick.status === 'queued') {
        pick.status = 'skipped';
        pick.finishedAt = now;
        removed += 1;
      }
    }

    return {
      ok: true,
      removed,
      message: removed > 0 ? `已清空排队（${removed} 首）` : '队列本来就是空的'
    };
  }

  return pickResultError('bad_action', '不支持的操作');
};

export const mockUpsertDanmakuEvent = (event: Omit<PickDanmakuEvent, 'id' | 'createdAt'>) => {
  const store = getStore();

  if (store.events.some((item) => item.msgId === event.msgId)) {
    return;
  }

  store.events.push({ ...event, id: randomUUID(), createdAt: iso(Date.now()) });
};

export const mockListDanmakuEvents = (limit = 50): PickDanmakuEvent[] =>
  [...getStore().events].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
