<script lang="ts">
  import FilterPanel from '$lib/components/public/FilterPanel.svelte';
  import Hero from '$lib/components/public/Hero.svelte';
  import RequestForm from '$lib/components/public/RequestForm.svelte';
  import SongTable from '$lib/components/public/SongTable.svelte';
  import { matchesSongKeyword, sortSongs } from '$lib/songs';
  import { type SongLanguage, type SongSort, type SongStatus } from '$lib/types';

  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form?: ActionData } = $props();

  let query = $state('');
  let selectedLanguage = $state<'all' | SongLanguage>('all');
  let selectedTag = $state<string>('all');
  let selectedStatus = $state<'all' | SongStatus>('all');
  let selectedSort = $state<SongSort>('title-asc');

  const filteredSongs = $derived(
    data.catalog.songs.filter((song) => {
      const matchesLanguage = selectedLanguage === 'all' || song.language === selectedLanguage;
      const matchesTag = selectedTag === 'all' || song.tags.includes(selectedTag);
      const matchesStatus = selectedStatus === 'all' || song.status === selectedStatus;

      return matchesSongKeyword(song, query) && matchesLanguage && matchesTag && matchesStatus;
    })
  );

  const sortedSongs = $derived(sortSongs(filteredSongs, selectedSort));
</script>

<svelte:head>
  <title>公开歌单 | 小花杧的歌单</title>
</svelte:head>

<div class="space-y-8 lg:space-y-10">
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

  <SongTable songs={sortedSongs} bind:sort={selectedSort} />

  <RequestForm {form} />
</div>
