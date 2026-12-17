import { createHmac } from 'node:crypto';

import { dev } from '$app/environment';
import { createClient } from '@supabase/supabase-js';

import { getPickRequesterName, parseDanmakuCommand, pickTitleKey } from '$lib/danmaku';
import type {
  PickAdminAction,
  PickApiResult,
  PickConsoleState,
  PickCurrent,
  PickDanmakuEvent,
  PickDanmakuIngestResult,
  PickMeState,
  PickPlayedBlock,
  PickQueueItem,
  PickSettings,
  PickSource
} from '$lib/pick-types';
import { authSecret, supabaseConfig } from '$lib/server/env';
import {
  mockCreateDanmakuPick,
  mockCreateWebPick,
  mockGetPickState,
  mockListDanmakuEvents,
  mockRunAdminPickAction,
  mockUpsertDanmakuEvent
} from '$lib/server/pick-mock';

/**
 * 点歌台独立的 service-role 客户端。
 * 新表不在旧的 database.types.ts 里，这里不挂 Database 泛型，避免影响现有代码。
 */
const pickDb = createClient(supabaseConfig.url, supabaseConfig.secretKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const SETTINGS_ID = 1;
const MINUTE_MS = 60 * 1000;

/** 仅本机开发：PICK_MOCK=1 时用内存点歌存储，不写正式数据库。 */
const usePickMock = () => dev && process.env.PICK_MOCK === '1';

type PickRow = {
  id: string;
  song_id: string | null;
  song_title: string;
  song_artist: string;
  status: 'queued' | 'playing' | 'played' | 'skipped';
  source?: string | null;
  requester_name?: string | null;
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

type EventRow = {
  id: string;
  msg_id: string;
  uid_hash: string;
  uname: string;
  raw_text: string;
  song_title: string;
  result_code: string;
  result_message: string;
  created_at: string;
};

/** 只存 IP 的 HMAC，不落原始 IP；服务端由 getClientAddress() 取得 IP。 */
export const hashPickIp = (ip: string) =>
  createHmac('sha256', authSecret).update(`song-pick:${ip}`).digest('hex');

/** 弹幕点歌身份：只存 B 站 UID 的 HMAC，不落原始 UID。 */
export const hashDanmakuIdentity = (uid: string | number) =>
  createHmac('sha256', authSecret).update(`danmaku:${String(uid)}`).digest('hex');

export const isPickUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const pickSourceOf = (value: string | null | undefined): PickSource => (value === 'danmaku' ? 'danmaku' : 'web');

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

const mapCurrent = (row: PickRow): PickCurrent => {
  const source = pickSourceOf(row.source);

  return {
    id: row.id,
    songId: row.song_id ?? '',
    title: row.song_title,
    artist: row.song_artist,
    titleKey: pickTitleKey(row.song_title),
    source,
    requesterName: getPickRequesterName(source, row.requester_name),
    startedAt: row.started_at ?? row.created_at
  };
};

const mapQueueItem = (row: PickRow, position: number): PickQueueItem => {
  const source = pickSourceOf(row.source);

  return {
    id: row.id,
    songId: row.song_id ?? '',
    title: row.song_title,
    artist: row.song_artist,
    titleKey: pickTitleKey(row.song_title),
    source,
    requesterName: getPickRequesterName(source, row.requester_name),
    position,
    createdAt: row.created_at
  };
};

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
  if (usePickMock()) {
    return mockGetPickState({ ipHash });
  }

  const settings = await getPickSettings();
  const now = new Date();
  const playedSince = new Date(now.getTime() - settings.playedBlockMinutes * MINUTE_MS).toISOString();

  const activePromise = pickDb
    .from('song_picks')
    .select('id, song_id, song_title, song_artist, status, source, requester_name, created_at, started_at, finished_at')
    .in('status', ['queued', 'playing'])
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });

  const playedPromise =
    settings.playedBlockMinutes > 0
      ? pickDb
          .from('song_picks')
          .select('song_id, song_title, finished_at')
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
      const row = item as { song_id: string | null; song_title: string; finished_at: string | null };
      const finishedAt = row.finished_at;
      const titleKey = pickTitleKey(row.song_title);

      if (!finishedAt || seen.has(titleKey)) {
        continue;
      }

      const untilMs = Date.parse(finishedAt) + settings.playedBlockMinutes * MINUTE_MS;

      if (untilMs > now.getTime()) {
        seen.add(titleKey);
        playedBlocks.push({
          songId: row.song_id ?? '',
          titleKey,
          until: new Date(untilMs).toISOString()
        });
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
  if (usePickMock()) {
    // 仅本机 mock：只读查歌名/歌手，不写正式数据库
    const { data, error } = await pickDb
      .from('songs')
      .select('id, title, artist, is_public')
      .eq('id', songId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    const song = data as { id: string; title: string; artist: string; is_public: boolean } | null;

    if (!song || !song.is_public) {
      return { ok: false, code: 'song_not_found', message: '歌曲不存在或未公开' };
    }

    return mockCreateWebPick({ song: { id: song.id, title: song.title, artist: song.artist }, ipHash });
  }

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
  if (usePickMock()) {
    return mockRunAdminPickAction(action, pickId);
  }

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

type DanmakuEventInput = Omit<PickDanmakuEvent, 'id' | 'createdAt'>;

const logDanmakuEvent = async (event: DanmakuEventInput) => {
  if (usePickMock()) {
    mockUpsertDanmakuEvent(event);
    return;
  }

  try {
    const { error } = await pickDb.from('danmaku_pick_events').upsert(
      {
        msg_id: event.msgId,
        uid_hash: event.uidHash,
        uname: event.uname,
        raw_text: event.rawText,
        song_title: event.songTitle,
        result_code: event.resultCode,
        result_message: event.resultMessage
      },
      { onConflict: 'msg_id', ignoreDuplicates: true }
    );

    if (error) {
      console.error('[pick] write danmaku event failed', error);
    }
  } catch (error) {
    console.error('[pick] write danmaku event threw', error);
  }
};

/**
 * 内部入队：弹幕监听服务调用。
 * 不查歌单；所有规则在数据库 RPC / mock 中完成；不自动回复弹幕。
 */
export const ingestDanmakuMessage = async ({
  msgId,
  uid,
  uname,
  rawText
}: {
  msgId: string;
  uid: string;
  uname: string;
  rawText: string;
}): Promise<PickDanmakuIngestResult> => {
  const cleanMsgId = String(msgId ?? '').trim().slice(0, 128);
  const cleanUid = String(uid ?? '').trim();
  const cleanUname = String(uname ?? '').trim().slice(0, 64) || 'B站用户';
  const cleanRawText = String(rawText ?? '').trim().slice(0, 200);
  const parsed = parseDanmakuCommand(cleanRawText);
  const identityHash = hashDanmakuIdentity(cleanUid || cleanUname);

  let result: PickApiResult;

  if (parsed.ok) {
    try {
      if (usePickMock()) {
        result = mockCreateDanmakuPick({
          title: parsed.title,
          requesterName: cleanUname,
          identityHash,
          msgId: cleanMsgId
        });
      } else {
        const { data, error } = await pickDb.rpc('create_danmaku_song_pick', {
          p_song_title: parsed.title,
          p_requester_name: cleanUname,
          p_identity_hash: identityHash,
          p_msg_id: cleanMsgId
        });

        if (error) {
          throw error;
        }

        if (!data || typeof data !== 'object') {
          throw new Error('create_danmaku_song_pick 返回了意外结果');
        }

        result = data as PickApiResult;
      }
    } catch (error) {
      console.error('[pick] danmaku ingest failed', error);
      await logDanmakuEvent({
        msgId: cleanMsgId,
        uidHash: identityHash,
        uname: cleanUname,
        rawText: cleanRawText,
        songTitle: parsed.title,
        resultCode: 'server_error',
        resultMessage: '入队失败，请稍后重试'
      });
      throw error;
    }
  } else {
    result = { ok: false, code: parsed.code, message: parsed.message };
  }

  const code = result.ok ? 'enqueued' : (result.code ?? 'server_error');

  await logDanmakuEvent({
    msgId: cleanMsgId,
    uidHash: identityHash,
    uname: cleanUname,
    rawText: cleanRawText,
    songTitle: parsed.ok ? parsed.title : '',
    resultCode: code,
    resultMessage: result.message ?? ''
  });

  return {
    ok: result.ok,
    code,
    message: result.message ?? '',
    pickId: result.pickId,
    position: result.position,
    queueCount: result.queueCount,
    retryAfterSeconds: result.retryAfterSeconds
  };
};

export const listDanmakuEvents = async (limit = 50): Promise<PickDanmakuEvent[]> => {
  if (usePickMock()) {
    return mockListDanmakuEvents(limit);
  }

  const { data, error } = await pickDb
    .from('danmaku_pick_events')
    .select('id, msg_id, uid_hash, uname, raw_text, song_title, result_code, result_message, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw error;
  }

  return ((data ?? []) as EventRow[]).map((row) => ({
    id: row.id,
    msgId: row.msg_id,
    uidHash: row.uid_hash,
    uname: row.uname,
    rawText: row.raw_text,
    songTitle: row.song_title,
    resultCode: row.result_code,
    resultMessage: row.result_message,
    createdAt: row.created_at
  }));
};
