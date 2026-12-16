import { json } from '@sveltejs/kit';

import { getPickState, hashPickIp } from '$lib/server/picks';

const noStore = { 'Cache-Control': 'no-store' };

export const GET = async ({ getClientAddress }) => {
  try {
    const ipHash = hashPickIp(getClientAddress());
    const state = await getPickState({ ipHash });
    return json(state, { headers: noStore });
  } catch (error) {
    console.error('[pick] GET /api/picks/me failed', error);
    return json({ error: '点歌台暂时不可用' }, { status: 500, headers: noStore });
  }
};
