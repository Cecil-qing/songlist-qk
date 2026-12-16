import { json } from '@sveltejs/kit';

import { getConsoleState } from '$lib/server/picks';

const noStore = { 'Cache-Control': 'no-store' };

export const GET = async () => {
  try {
    const state = await getConsoleState();
    return json(state, { headers: noStore });
  } catch (error) {
    console.error('[pick] GET /api/console/state failed', error);
    return json({ error: '点歌台暂时不可用' }, { status: 500, headers: noStore });
  }
};
