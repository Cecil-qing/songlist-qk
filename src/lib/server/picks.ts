import { createHmac } from 'node:crypto';

import { createClient } from '@supabase/supabase-js';

import type {
  PickAdminAction,
  PickApiResult,
  PickConsoleState,
  PickCurrent,
  PickMeState,
  PickPlayedBlock,
  PickQueueItem,
  PickSettings
} from '$lib/pick-types';
import { authSecret, supabaseConfig } from '$lib/server/env';

/**
 * 点歌台独立的 service-role 客户端。
 * 新表不在旧的 database.types.ts 里，这里不挂 Database 泛型，避免影响现有代码。
 */
const pickDb = createClient(supabaseConfig.url, supabaseConfig.secretKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const SETTINGS_ID = 1;
const MINUTE_MS = 60 * 1000;

type PickRow = {
  id: string;
  song_id: string | null;
  song_title: string;
  song_artist: string;
  status: 'queued' | 'playing' | 'played' | 'skipped';
  ip_hash?: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

type SettingsRow = {
  is_open: boolean;
  cooldown_seconds: number;
  queue_limit: number;
  played_block_minutes: number;
};

/** 只存 IP 的 HMAC，不落原始 IP；服务端由 getClientAddress() 取得 IP。 */
export const hashPickIp = (ip: string) =>
  createHmac('sha256', authSecret).update(`song-pick:${ip}`).digest('hex');

export const isPickUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const getPickSettings = async (): Promise<PickSettings> => {
  const { data, error } = await pickDb
    .from('song_pick_settings')
    .select('is_open, cooldown_seconds, queue_limit, played_block_minutes')
    .eq('id', SETTINGS_ID)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data) {
    throw new Error('点歌台配置缺失（song_pick_settings 没有 id=1 的记录）');
  }

  const row = data as SettingsRow;

  return {
    isOpen: row.is_open,
    cooldownSeconds: row.cooldown_seconds,
    queueLimit: row.queue_limit,
    playedBlockMinutes: row.played_block_minutes
  };
};

const mapCurrent = (row: PickRow): PickCurrent => ({
  id: row.id,
  songId: row.song_id ?? '',
  title: row.song_title,
  artist: row.song_artist,
  startedAt: row.started_at ?? row.created_at
});

const mapQueueItem = (row: PickRow, position: number): PickQueueItem => ({
  id: row.id,
  songId: row.song_id ?? '',
  title: row.song_title,
  artist: row.song_artist,
  position,
  createdAt: row.created_at
});

/**
 * 读取点歌台状态。
 * - 不传 ipHash：返回公开状态（小窗、控制台使用），不含任何 IP 相关字段。
 * - 传 ipHash：额外返回本 IP 的冷却截止时间、仍在保护期内的已唱歌曲（点歌页使用）。
 */
export const getPickState = async ({
  ipHash = null
}: {
  ipHash?: string | null;
} = {}): Promise<PickMeState> => {
  const settings = await getPickSettings();
  const now = new Date();
  const playedSince = new Date(now.getTime() - settings.playedBlockMinutes * MINUTE_MS).toISOString();

  const activePromise = pickDb
    .from('song_picks')
    .select('id, song_id, song_title, song_artist, status, created_at, started_at, finished_at')
    .in('status', ['queued', 'playing'])
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });

  const playedPromise =
    settings.playedBlockMinutes > 0
      ? pickDb
          .from('song_picks')
          .select('song_id, finished_at')
          .eq('status', 'played')
          .gt('finished_at', playedSince)
          .order('finished_at', { ascending: false })
      : Promise.resolve({ data: [], error: null });

  const cooldownPromise =
    ipHash && settings.cooldownSeconds > 0
      ? pickDb
          .from('song_picks')
          .select('created_at')
          .eq('ip_hash', ipHash)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null });

  const [activeResult, playedResult, cooldownResult] = await Promise.all([
    activePromise,
    playedPromise,
    cooldownPromise
  ]);

  if (activeResult.error) {
    throw activeResult.error;
  }

  if (playedResult.error) {
    throw playedResult.error;
  }

  if (cooldownResult.error) {
    throw cooldownResult.error;
  }

  const activeRows = (activeResult.data ?? []) as PickRow[];
  const playingRow = activeRows.find((row) => row.status === 'playing') ?? null;
  const queuedRows = activeRows.filter((row) => row.status === 'queued');

  const current = playingRow ? mapCurrent(playingRow) : null;
  const queue = queuedRows.map((row, index) => mapQueueItem(row, index + 1));
  const queueCount = queue.length + (current ? 1 : 0);

  const playedBlocks: PickPlayedBlock[] = [];
  if (settings.playedBlockMinutes > 0) {
    const seen = new Set<string>();
    for (const item of playedResult.data ?? []) {
      const songId = (item as { song_id: string | null }).song_id;
      const finishedAt = (item as { finished_at: string | null }).finished_at;

      if (!songId || !finishedAt || seen.has(songId)) {
        continue;
      }

      const untilMs = Date.parse(finishedAt) + settings.playedBlockMinutes * MINUTE_MS;

      if (untilMs > now.getTime()) {
        seen.add(songId);
        playedBlocks.push({ songId, until: new Date(untilMs).toISOString() });
      }
    }
  }

  let cooldownUntil: string | null = null;
  if (ipHash && settings.cooldownSeconds > 0 && cooldownResult.data) {
    const lastCreatedAt = (cooldownResult.data as { created_at: string }).created_at;
    const untilMs = Date.parse(lastCreatedAt) + settings.cooldownSeconds * 1000;

    if (untilMs > now.getTime()) {
      cooldownUntil = new Date(untilMs).toISOString();
    }
  }

  return {
    serverTime: now.toISOString(),
    isOpen: settings.isOpen,
    settings,
    current,
    queue,
    queueCount,
    queueLimit: settings.queueLimit,
    cooldownUntil,
    playedBlocks
  };
};

/** 公开状态：给 /console 小窗和 /admin/console 用，不带任何 IP 相关字段。 */
export const getConsoleState = async (): Promise<PickConsoleState> => {
  const state = await getPickState();

  return {
    serverTime: state.serverTime,
    isOpen: state.isOpen,
    settings: state.settings,
    current: state.current,
    queue: state.queue,
    queueCount: state.queueCount,
    queueLimit: state.queueLimit
  };
};

export const createPick = async ({
  songId,
  ipHash
}: {
  songId: string;
  ipHash: string;
}): Promise<PickApiResult> => {
  const { data, error } = await pickDb.rpc('create_song_pick', {
    p_song_id: songId,
    p_ip_hash: ipHash
  });

  if (error) {
    throw error;
  }

  if (!data || typeof data !== 'object') {
    throw new Error('create_song_pick 返回了意外结果');
  }

  return data as PickApiResult;
};

export const runAdminPickAction = async (
  action: PickAdminAction,
  pickId: string | null = null
): Promise<PickApiResult> => {
  const { data, error } = await pickDb.rpc('song_pick_admin_action', {
    p_action: action,
    p_pick_id: pickId
  });

  if (error) {
    throw error;
  }

  if (!data || typeof data !== 'object') {
    throw new Error('song_pick_admin_action 返回了意外结果');
  }

  return data as PickApiResult;
};
