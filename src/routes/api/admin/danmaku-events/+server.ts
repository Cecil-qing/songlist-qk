import { json } from '@sveltejs/kit';

import { verifyAdminSession } from '$lib/server/auth';
import { listDanmakuEvents } from '$lib/server/picks';

const noStore = { 'Cache-Control': 'no-store' };

/** 主播控制台轮询用：最近弹幕识别记录（仅管理员）。 */
export const GET = async ({ cookies }) => {
  if (!verifyAdminSession(cookies)) {
    return json({ error: 'unauthorized' }, { status: 401, headers: noStore });
  }

  try {
    const events = await listDanmakuEvents(50);
    return json({ events }, { headers: noStore });
  } catch (error) {
    console.error('[pick] GET /api/admin/danmaku-events failed', error);
    return json({ error: '事件记录读取失败' }, { status: 500, headers: noStore });
  }
};
