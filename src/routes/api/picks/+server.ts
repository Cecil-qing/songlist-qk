import { json } from '@sveltejs/kit';

import type { PickApiResult } from '$lib/pick-types';
import { createPick, getPickState, hashPickIp, isPickUuid } from '$lib/server/picks';

const noStore = { 'Cache-Control': 'no-store' };

const statusByCode: Record<string, number> = {
  closed: 403,
  cooldown: 429,
  song_played_recently: 409,
  song_in_queue: 409,
  queue_full: 409,
  song_not_found: 404,
  bad_request: 400,
  not_configured: 503
};

const fail = (code: string, message: string, status: number) =>
  json({ ok: false, code, message } satisfies PickApiResult, { status, headers: noStore });

export const POST = async ({ request, url, getClientAddress }) => {
  try {
    const contentType = request.headers.get('content-type') ?? '';

    if (!contentType.toLowerCase().includes('application/json')) {
      return fail('bad_request', '请求格式无效', 415);
    }

    const origin = request.headers.get('origin');

    if (origin && origin !== url.origin) {
      return fail('bad_request', '请求来源无效', 403);
    }

    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      return fail('bad_request', '请求来源无效', 403);
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return fail('bad_request', '请求无效', 400);
    }

    const songId = (body as { songId?: unknown } | null)?.songId;

    if (!isPickUuid(songId)) {
      return fail('bad_request', '歌曲无效', 400);
    }

    const ipHash = hashPickIp(getClientAddress());
    const result = await createPick({ songId, ipHash });

    let state;

    try {
      state = await getPickState({ ipHash });
    } catch (stateError) {
      console.error('[pick] refresh state after create failed', stateError);
    }

    const status = result.ok ? 200 : (statusByCode[result.code ?? ''] ?? 500);
    const headers: Record<string, string> = { ...noStore };

    if (!result.ok && typeof result.retryAfterSeconds === 'number') {
      headers['Retry-After'] = String(result.retryAfterSeconds);
    }

    return json({ ...result, ...(state ? { state } : {}) } satisfies PickApiResult, { status, headers });
  } catch (error) {
    console.error('[pick] POST /api/picks failed', error);
    return fail('server_error', '点歌失败，请稍后重试', 500);
  }
};
