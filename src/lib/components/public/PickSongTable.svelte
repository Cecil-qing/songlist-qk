<script lang="ts">
  import Icon from '$lib/components/ui/Icon.svelte';
  import { formatDateInShanghai } from '$lib/datetime';
  import type { PickMeState } from '$lib/pick-types';
  import { getPickButtonState } from '$lib/pick-ui';
  import { songStatusClasses } from '$lib/status-styles';
  import { songStatusLabels, type Song, type SongSort } from '$lib/types';

  type SortColumn = 'title' | 'artist' | 'language' | 'added';
  type SortDir = 'asc' | 'desc';

  let {
    songs,
    sort = $bindable(),
    state,
    nowMs,
    pendingSongId = null,
    onpick
  }: {
    songs: Song[];
    sort: SongSort;
    state: PickMeState;
    nowMs: number;
    pendingSongId?: string | null;
    onpick: (song: Song) => void;
  } = $props();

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

  const pickStateFor = (song: Song) => {
    if (pendingSongId === song.id) {
      return { kind: 'pending' as const, label: '点歌中…', disabled: true, title: '正在提交点歌' };
    }

    return getPickButtonState(song.id, state, nowMs);
  };
</script>

<div class="song-table pick-table">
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
    <div class="song-table-head-cell pick-head-action">点歌</div>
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
        {@const pickButton = pickStateFor(song)}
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
                <div class="pick-mobile-action">
                  <button
                    type="button"
                    class={`pick-btn kind-${pickButton.kind}`}
                    data-pick-id={song.id}
                    disabled={pickButton.disabled}
                    title={pickButton.title}
                    aria-label={`${song.title} ${song.artist}：${pickButton.label}`}
                    onclick={() => onpick(song)}
                  >
                    {pickButton.label}
                  </button>
                </div>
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
            <div class="pick-action-cell">
              <button
                type="button"
                class={`pick-btn kind-${pickButton.kind}`}
                data-pick-id={song.id}
                disabled={pickButton.disabled}
                title={pickButton.title}
                aria-label={`${song.title} ${song.artist}：${pickButton.label}`}
                onclick={() => onpick(song)}
              >
                {pickButton.label}
              </button>
            </div>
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

<style>
  .pick-table .song-table-header,
  .pick-table .song-row-desktop {
    grid-template-columns: 40px minmax(0, 2fr) minmax(0, 1.2fr) 84px 112px 136px;
  }

  @media (min-width: 1024px) {
    .pick-table .song-table-header {
      display: grid;
      align-items: center;
    }

    .pick-table .song-row-desktop {
      display: grid;
      align-items: center;
    }
  }

  .pick-head-action {
    justify-content: flex-end;
    text-align: right;
  }

  .pick-action-cell {
    display: flex;
    justify-content: flex-end;
  }

  .pick-mobile-action {
    display: flex;
    justify-content: flex-end;
    margin-top: 0.65rem;
  }

  .pick-mobile-action .pick-btn {
    min-width: 160px;
  }

  .pick-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    min-width: 112px;
    min-height: 34px;
    padding: 0.35rem 0.65rem;
    border: 1px solid var(--color-border-soft);
    border-radius: 10px;
    background: var(--color-surface-muted);
    color: var(--color-text-secondary);
    font-size: 0.76rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    font-variant-numeric: tabular-nums;
    transition:
      background-color 120ms ease,
      border-color 120ms ease,
      color 120ms ease,
      filter 120ms ease,
      box-shadow 120ms ease;
  }

  .pick-btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 4px var(--color-focus-ring-soft);
  }

  .pick-btn:disabled {
    cursor: not-allowed;
  }

  .pick-btn.kind-available {
    border-color: transparent;
    background: var(--color-accent);
    color: #ffffff;
    box-shadow: 0 8px 20px -14px var(--color-accent-glow-strong);
  }

  .pick-btn.kind-available:hover {
    background: var(--color-accent-hover);
  }

  .pick-btn.kind-current,
  .pick-btn.kind-queued {
    border-color: var(--color-accent-border-soft);
    background: var(--color-accent-bg-soft);
    color: var(--color-accent);
  }

  .pick-btn.kind-played {
    color: var(--color-text-muted);
    background: var(--color-surface-muted);
  }

  .pick-btn.kind-cooldown {
    border-color: rgb(245 158 11 / 0.35);
    background: rgb(245 158 11 / 0.08);
    color: #b45309;
  }

  :global(.dark) .pick-btn.kind-cooldown {
    border-color: rgb(251 191 36 / 0.35);
    background: rgb(251 191 36 / 0.08);
    color: #fbbf24;
  }

  .pick-btn.kind-full,
  .pick-btn.kind-closed {
    color: var(--color-text-muted);
    background: var(--color-surface-muted);
  }

  .pick-btn.kind-pending {
    color: var(--color-text-muted);
    background: var(--color-surface-muted);
    opacity: 0.7;
  }
</style>
