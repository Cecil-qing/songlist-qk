<script lang="ts">
  import type { PickMeState } from '$lib/pick-types';
  import { formatPickClock, getPickCooldownMs } from '$lib/pick-ui';

  let { state, nowMs }: { state: PickMeState; nowMs: number } = $props();

  const cooldownRemaining = $derived(getPickCooldownMs(state, nowMs));
  const cooldownMinutes = $derived(Math.round(state.settings.cooldownSeconds / 60));
</script>

<div class="pick-banner" data-open={state.isOpen}>
  <div class="pick-banner-main">
    <span class="pick-banner-status">
      <span class="pick-banner-dot"></span>
      {state.isOpen ? '直播点歌中' : '未开播'}
    </span>

    {#if state.isOpen}
      {#if state.settings.cooldownSeconds > 0}
        <span class="pick-banner-text">同 IP 每 <strong>{cooldownMinutes}</strong> 分钟可点 1 首</span>
      {/if}
      <span class="pick-banner-text">队列 <strong>{state.queueCount}</strong>/{state.queueLimit}</span>
      {#if cooldownRemaining > 0}
        <span class="pick-banner-cooldown">本 IP 冷却 <strong>{formatPickClock(cooldownRemaining)}</strong></span>
      {/if}
    {:else}
      <span class="pick-banner-text">当前未开播，暂不接受点歌 · 开播后再来</span>
    {/if}
  </div>

  <span class="pick-banner-hint">{state.isOpen ? '点歌台在直播画面右下角' : '等待主播开播'}</span>
</div>

<style>
  .pick-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.85rem 1.15rem;
    border: 1px solid var(--color-accent-border-soft);
    border-radius: 18px;
    background: var(--color-accent-surface-bg);
  }

  .pick-banner[data-open='false'] {
    border-color: var(--color-border-soft);
    background: var(--color-surface-muted);
  }

  .pick-banner-main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    min-width: 0;
  }

  .pick-banner-status {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--color-accent);
    font-size: 0.8rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .pick-banner[data-open='false'] .pick-banner-status {
    color: var(--color-text-muted);
  }

  .pick-banner-dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 9999px;
    background: #10b981;
    box-shadow: 0 0 0 4px rgb(16 185 129 / 0.14);
  }

  .pick-banner[data-open='false'] .pick-banner-dot {
    background: var(--color-text-muted);
    box-shadow: none;
  }

  .pick-banner-text {
    color: var(--color-text-secondary);
    font-size: 0.78rem;
    line-height: 1.6;
  }

  .pick-banner-text strong {
    color: var(--color-text);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .pick-banner-cooldown {
    color: #b45309;
    font-size: 0.78rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  :global(.dark) .pick-banner-cooldown {
    color: #fbbf24;
  }

  .pick-banner-hint {
    color: var(--color-text-muted);
    font-size: 0.72rem;
    white-space: nowrap;
  }
</style>
