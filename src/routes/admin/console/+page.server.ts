import { fail, redirect } from '@sveltejs/kit';

import type { PickAdminAction, PickDanmakuEvent } from '$lib/pick-types';
import { getConsoleState, isPickUuid, listDanmakuEvents, runAdminPickAction } from '$lib/server/picks';

import type { Actions, PageServerLoad } from './$types';

const runAction = async (action: PickAdminAction, pickId: string | null = null) => {
  try {
    const result = await runAdminPickAction(action, pickId);

    if (!result.ok) {
      return fail(400, { kind: 'error' as const, message: result.message ?? '操作失败' });
    }

    return { kind: 'success' as const, message: result.message ?? '操作成功' };
  } catch (error) {
    console.error('[pick] admin action failed', action, error);
    return fail(500, { kind: 'error' as const, message: '操作失败，请稍后重试。' });
  }
};

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.isAdmin) {
    redirect(303, '/admin/login');
  }

  let events: PickDanmakuEvent[] = [];

  try {
    events = await listDanmakuEvents(50);
  } catch (error) {
    console.error('[pick] load danmaku events failed', error);
  }

  return { pickState: await getConsoleState(), events };
};

export const actions: Actions = {
  setOpen: async ({ request }) => {
    const formData = await request.formData();
    const isOpen = String(formData.get('isOpen')) === 'true';

    return runAction(isOpen ? 'open' : 'close');
  },

  start: async ({ request }) => {
    const pickId = (await request.formData()).get('pickId');

    if (!isPickUuid(pickId)) {
      return fail(400, { kind: 'error' as const, message: '歌曲参数无效，请刷新后重试。' });
    }

    return runAction('start', pickId);
  },

  finish: async () => runAction('finish'),

  skipCurrent: async () => runAction('skip_current'),

  skipQueued: async ({ request }) => {
    const pickId = (await request.formData()).get('pickId');

    if (!isPickUuid(pickId)) {
      return fail(400, { kind: 'error' as const, message: '歌曲参数无效，请刷新后重试。' });
    }

    return runAction('skip_queued', pickId);
  },

  clearQueue: async () => runAction('clear_queue')
};
