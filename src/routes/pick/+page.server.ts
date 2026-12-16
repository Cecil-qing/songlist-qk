import { getPublicCatalog } from '$lib/server/catalog';
import { getPickState, hashPickIp } from '$lib/server/picks';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ getClientAddress }) => {
  const ipHash = hashPickIp(getClientAddress());
  const [catalog, pickState] = await Promise.all([getPublicCatalog(), getPickState({ ipHash })]);

  return { catalog, pickState };
};
