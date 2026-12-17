<script lang="ts">
  import { onMount } from 'svelte';
  import { toast } from 'svelte-sonner';

  import FilterPanel from '$lib/components/public/FilterPanel.svelte';
  import Hero from '$lib/components/public/Hero.svelte';
  import PickSongTable from '$lib/components/public/PickSongTable.svelte';
  import PickStatusBar from '$lib/components/public/PickStatusBar.svelte';
  import type { PickApiResult, PickMeState } from '$lib/pick-types';
  import { matchesSongKeyword, sortSongs } from '$lib/songs';
  import { type Song, type SongLanguage, type SongSort, type SongStatus } from '$lib/types';

  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let query = $state('');
  let selectedLanguage = $state<'all' | SongLanguage>('all');
  let selectedTag = $state<string>('all');
  let selectedStatus = $state<'all' | SongStatus>('all');
  let selectedSort = $state<SongSort>('title-asc');

  let pickState = $state<PickMeState>(data.pickState);
  let clockOffset = $state(Date.parse(data.pickState.serverTime) - Date.now());
  let tick = $state(Date.now());
  let pendingSongId = $state<string | null>(null);

  const nowMs = $derived(tick + clockOffset);
  const cooldownMinutes = $derived(Math.round(pickState.settings.cooldownSeconds / 60));

  const filteredSongs = $derived(
    data.catalog.songs.filter((song) => {
      const matchesLanguage = selectedLanguage === 'all' || song.language === selectedLanguage;
      const matchesTag = selectedTag === 'all' || song.tags.includes(selectedTag);
      const matchesStatus = selectedStatus === 'all' || song.status === selectedStatus;

      return matchesSongKeyword(song, query) && matchesLanguage && matchesTag && matchesStatus;
    })
  );

  const sortedSongs = $derived(sortSongs(filteredSongs, selectedSort));

  const applyState = (next: PickMeState) => {
    pickState = next;
    clockOffset = Date.parse(next.serverTime) - Date.now();
    tick = Date.now();
  };

  const refreshState = async () => {
    try {
      const response = await fetch('/api/picks/me', { cache: 'no-store' });

      if (!response.ok) {
        return;
      }

      const next = (await response.json()) as PickMeState;

      if (next && next.settings) {
        applyState(next);
      }
    } catch {
      // 轮询失败不打扰观众，下一次再试
    }
  };

  const handlePick = async (song: Song) => {
    if (pendingSongId) {
      return;
    }

    pendingSongId = song.id;

    try {
      const response = await fetch('/api/picks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songId: song.id })
      });

      const result = (await response.json()) as PickApiResult;

      if (result.state) {
        applyState(result.state);
      }

      if (result.ok) {
        toast.success(`已点歌：${song.title}${result.position ? ` · 队列第 ${result.position} 位` : ''}`);
      } else {
        toast.error(result.message || '点歌失败，请稍后再试');

        if (!result.state) {
          void refreshState();
        }
      }
    } catch {
      toast.error('网络异常，点歌失败，请稍后再试');
      void refreshState();
    } finally {
      pendingSongId = null;
    }
  };

  onMount(() => {
    document.documentElement.dataset.pickReady = 'true';

    const tickTimer = setInterval(() => {
      tick = Date.now();
    }, 500);

    const pollTimer = setInterval(() => {
      void refreshState();
    }, 5000);

    return () => {
      clearInterval(tickTimer);
      clearInterval(pollTimer);
    };
  });
</script>

<svelte:head>
  <title>点歌歌单 | 小花杧的歌单</title>
</svelte:head>

<div class="space-y-6 lg:space-y-8">
  <Hero catalog={data.catalog} />

  <FilterPanel
    tags={data.catalog.tags}
    total={data.catalog.songs.length}
    filtered={filteredSongs.length}
    bind:query
    bind:language={selectedLanguage}
    bind:tag={selectedTag}
    bind:status={selectedStatus}
  />

  <PickStatusBar state={pickState} nowMs={nowMs} />

  <PickSongTable
    songs={sortedSongs}
    bind:sort={selectedSort}
    state={pickState}
    nowMs={nowMs}
    pendingSongId={pendingSongId}
    onpick={handlePick}
  />

  <p class="text-center text-xs leading-6 text-[var(--color-text-muted)]">
    点歌台网页一键点歌{cooldownMinutes > 0 ? `；同一 IP 每 ${cooldownMinutes} 分钟可点 1 首` : ''}；已唱完 {pickState.settings.playedBlockMinutes} 分钟内不可再点（跳过不算）。点歌队列会显示在直播画面右下角；B 站弹幕点歌会把昵称显示在队列里。
  </p>
</div>
