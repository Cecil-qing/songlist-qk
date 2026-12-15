<script lang="ts">
  import Icon from '$lib/components/ui/Icon.svelte';
  import { formatDateInShanghai } from '$lib/datetime';
  import { songStatusClasses } from '$lib/status-styles';
  import { songStatusLabels, type Song, type SongSort } from '$lib/types';

  type SortColumn = 'title' | 'artist' | 'language' | 'added';
  type SortDir = 'asc' | 'desc';

  let { songs, sort = $bindable() }: { songs: Song[]; sort: SongSort } = $props();

  const sortColumns: SortColumn[] = ['title', 'artist', 'language', 'added'];

  const columnConfig: Record<SortColumn, { asc: SongSort; desc: SongSort; defaultDir: SortDir }> = {
    title: { asc: 'title-asc', desc: 'title-desc', defaultDir: 'asc' },
    artist: { asc: 'artist-asc', desc: 'artist-desc', defaultDir: 'asc' },
    language: { asc: 'language-asc', desc: 'language-desc', defaultDir: 'asc' },
    added: { asc: 'oldest', desc: 'newest', defaultDir: 'desc' }
  };

  const columnLabels: Record<SortColumn, string> = {
    title: '歌曲名',
    artist: '歌手',
    language: '语言',
    added: '添加时间'
  };

  const sortHints: Record<SortColumn, string> = {
    title: '按歌曲名首字母排序，再点一次切换 A→Z / Z→A',
    artist: '按歌手排序，再点一次切换 A→Z / Z→A',
    language: '按语言排序，再点一次切换正序 / 倒序',
    added: '按添加时间排序，再点一次切换新→旧 / 旧→新'
  };

  const activeColumn: SortColumn = $derived(
    sortColumns.find((column) => columnConfig[column].asc === sort || columnConfig[column].desc === sort) ??
      'title'
  );
  const activeDir: SortDir = $derived(columnConfig[activeColumn].desc === sort ? 'desc' : 'asc');

  const toggleSort = (column: SortColumn) => {
    const config = columnConfig[column];

    if (activeColumn === column) {
      sort = activeDir === 'asc' ? config.desc : config.asc;
    } else {
      sort = config.defaultDir === 'asc' ? config.asc : config.desc;
    }
  };
</script>

<div class="song-table">
  <div class="song-table-header">
    <div class="song-table-head-cell song-head-index">序号</div>
    {#each sortColumns as column (column)}
      {@const active = activeColumn === column}
      <div class="song-table-head-cell">
        <button
          type="button"
          class="song-sort-header"
          data-active={active}
          title={sortHints[column]}
          onclick={() => toggleSort(column)}
        >
          <span>{columnLabels[column]}</span>
          {#if active}
            <Icon
              name={activeDir === 'asc' ? 'arrow-up' : 'arrow-down'}
              size={12}
              strokeWidth={2.2}
              class="song-sort-icon"
            />
          {:else}
            <Icon name="arrow-down-up" size={12} class="song-sort-icon" />
          {/if}
        </button>
      </div>
    {/each}
  </div>

  <div class="song-table-mobile-sort">
    <span class="song-table-sort-label">排序</span>
    {#each sortColumns as column (column)}
      {@const active = activeColumn === column}
      <button
        type="button"
        class="song-sort-chip"
        data-active={active}
        title={sortHints[column]}
        onclick={() => toggleSort(column)}
      >
        <span>{columnLabels[column]}</span>
        {#if active}
          <Icon
            name={activeDir === 'asc' ? 'arrow-up' : 'arrow-down'}
            size={11}
            strokeWidth={2.2}
            class="song-sort-icon"
          />
        {/if}
      </button>
    {/each}
  </div>

  {#if songs.length > 0}
    <div class="divide-y divide-[var(--color-border-soft)]">
      {#each songs as song, index (song.id)}
        <article class="song-row">
          <div class="song-row-mobile">
            <div class="song-mobile-main">
              <span class="song-index">{index + 1}</span>
              <div class="song-mobile-body">
                <div class="song-name-line">
                  {#if song.isNew}
                    <span class="song-new-badge">NEW</span>
                  {/if}
                  <h3 class="song-title">{song.title}</h3>
                  {#if song.status !== 'ready'}
                    <span class={`status-badge ${songStatusClasses[song.status]}`}>
                      {songStatusLabels[song.status]}
                    </span>
                  {/if}
                </div>
                {#if song.translation}
                  <p class="song-translation">{song.translation}</p>
                {/if}
                <p class="song-mobile-meta">
                  {[song.artist, song.language].filter(Boolean).join(' · ')}
                </p>
                <p class="song-mobile-date">添加于 {formatDateInShanghai(song.createdAt)}</p>
                {#if song.tags.length > 0}
                  <div class="song-tags">
                    {#each song.tags as tag}
                      <span class="tag-pill">{tag}</span>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          </div>

          <div class="song-row-desktop">
            <span class="song-index">{index + 1}</span>
            <div class="song-name-cell">
              <div class="song-name-line">
                {#if song.isNew}
                  <span class="song-new-badge">NEW</span>
                {/if}
                <h3 class="song-title">{song.title}</h3>
                {#if song.status !== 'ready'}
                  <span class={`status-badge ${songStatusClasses[song.status]}`}>
                    {songStatusLabels[song.status]}
                  </span>
                {/if}
              </div>
              {#if song.translation}
                <p class="song-translation">{song.translation}</p>
              {/if}
              {#if song.tags.length > 0}
                <div class="song-tags">
                  {#each song.tags as tag}
                    <span class="tag-pill">{tag}</span>
                  {/each}
                </div>
              {/if}
            </div>
            <p class="song-artist" class:song-artist-empty={!song.artist}>{song.artist || '—'}</p>
            <div>
              <span class="language-pill">{song.language}</span>
            </div>
            <p class="song-added-time">{formatDateInShanghai(song.createdAt)}</p>
          </div>
        </article>
      {/each}
    </div>
  {:else}
    <div class="song-empty">
      <Icon name="search-alt" size={28} strokeWidth={1.5} />
      <p class="mt-3 text-sm font-medium text-[var(--color-text-secondary)]">没有匹配的歌曲</p>
      <p class="mt-1 text-xs text-[var(--color-text-muted)]">试试放宽筛选或清空关键词</p>
    </div>
  {/if}
</div>
