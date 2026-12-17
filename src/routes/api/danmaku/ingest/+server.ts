import { timingSafeEqual } from 'node:crypto';

import { json } from '@sveltejs/kit';

import { ingestDanmakuMessage } from '$lib/server/picks';

const noStore = { 'Cache-Control': 'no-store' };

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');

  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * 弹幕监听服务专用内部接口（服务器到服务器）。
 * 认证：Authorization: Bearer <DANMAKU_INGEST_SECRET>
 * body：{ msgId, uid, uname, text }
 */
export const POST = async ({ request }) => {
  const expected = process.env.DANMAKU_INGEST_SECRET?.trim();

  if (!expected) {
    console.error('[danmaku] DANMAKU_INGEST_SECRET is not configured');
    return json({ ok: false, code: 'server_error', message: '弹幕入队未配置' }, { status: 503, headers: noStore });
  }

  const authorization = request.headers.get('authorization') ?? '';
  const provided = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length).trim() : '';

  if (!provided || !safeEqual(provided, expected)) {
    return json({ ok: false, code: 'unauthorized', message: '无权调用' }, { status: 401, headers: noStore });
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return json({ ok: false, code: 'bad_request', message: '请求无效' }, { status: 400, headers: noStore });
  }

  const payload = body as { msgId?: unknown; uid?: unknown; uname?: unknown; text?: unknown } | null;
  const msgId = typeof payload?.msgId === 'string' ? payload.msgId.trim() : '';
  const uid = typeof payload?.uid === 'string' || typeof payload?.uid === 'number' ? String(payload.uid).trim() : '';
  const uname = typeof payload?.uname === 'string' ? payload.uname.trim() : '';
  const text = typeof payload?.text === 'string' ? payload.text : '';

  if (!msgId || msgId.length > 128 || !uid || uid.length > 64 || uname.length > 64 || !text || text.length > 300) {
    return json({ ok: false, code: 'bad_request', message: '请求无效' }, { status: 400, headers: noStore });
  }

  try {
    const result = await ingestDanmakuMessage({ msgId, uid, uname, rawText: text });
    return json(result, { status: 200, headers: noStore });
  } catch (error) {
    console.error('[danmaku] ingest error', error);
    return json({ ok: false, code: 'server_error', message: '入队失败，请稍后重试' }, { status: 500, headers: noStore });
  }
};
