<script lang="ts">
  import { onMount } from 'svelte';

  import { pickEventResultLabels } from '$lib/danmaku';
  import type { PickConsoleState, PickDanmakuEvent, PickQueueItem } from '$lib/pick-types';
  import { formatPickElapsed } from '$lib/pick-ui';

  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form?: ActionData } = $props();

  let pickState = $state<PickConsoleState>(data.pickState);
  let events = $state<PickDanmakuEvent[]>(data.events);
  let clockOffset = $state(Date.parse(data.pickState.serverTime) - Date.now());
  let tick = $state(Date.now());
  let copyNote = $state('');
  let copyNoteTimer: ReturnType<typeof setTimeout> | undefined;
  let submittingStart = false;

  const nowMs = $derived(tick + clockOffset);
  const isOpen = $derived(pickState.isOpen);
  const current = $derived(pickState.current);
  const queue = $derived(pickState.queue);
  const statusText = $derived(
    isOpen ? '直播点歌中' : pickState.queueCount > 0 ? '点歌已暂停' : '未开播'
  );

  const applyState = (next: PickConsoleState) => {
    pickState = next;
    clockOffset = Date.parse(next.serverTime) - Date.now();
    tick = Date.now();
  };

  const refreshState = async () => {
    try {
      const response = await fetch('/api/console/state', { cache: 'no-store' });

      if (!response.ok) {
        return;
      }

      const next = (await response.json()) as PickConsoleState;

      if (next && next.settings) {
        applyState(next);
      }
    } catch {
      // 轮询失败时保留当前画面，下一轮再试
    }
  };

  const refreshEvents = async () => {
    try {
      const response = await fetch('/api/admin/danmaku-events', { cache: 'no-store' });

      if (!response.ok) {
        return;
      }

      const payload = (await response.json()) as { events?: PickDanmakuEvent[] };

      if (Array.isArray(payload.events)) {
        events = payload.events;
      }
    } catch {
      // 记录轮询失败保留当前列表
    }
  };

  onMount(() => {
    document.documentElement.dataset.pickReady = 'true';

    const tickTimer = setInterval(() => {
      tick = Date.now();
    }, 500);

    const pollTimer = setInterval(() => {
      void refreshState();
    }, 1500);

    const eventTimer = setInterval(() => {
      void refreshEvents();
    }, 5000);

    return () => {
      clearInterval(tickTimer);
      clearInterval(pollTimer);
      clearInterval(eventTimer);
      clearTimeout(copyNoteTimer);
    };
  });

  const songText = (item: { title: string; artist: string }) =>
    [item.title, item.artist].filter(Boolean).join(' ');

  const copyText = async (text: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await Promise.race([
          navigator.clipboard.writeText(text),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('clipboard timeout')), 1200))
        ]);
        return true;
      }
    } catch {
      // 继续尝试旧接口；剪贴板被拒绝或超时时也不能阻塞「开始播放」
    }

    try {
      const element = document.createElement('textarea');
      element.value = text;
      element.setAttribute('readonly', '');
      element.style.position = 'fixed';
      element.style.inset = '-9999px';
      document.body.appendChild(element);
      element.select();
      const ok = document.execCommand('copy');
      element.remove();
      return ok;
    } catch {
      return false;
    }
  };

  const notifyCopy = (text: string, ok: boolean) => {
    copyNote = ok
      ? `已复制「${text}」 · 去全民K歌粘贴搜索`
      : `复制失败，请手动复制：${text}`;
    clearTimeout(copyNoteTimer);
    copyNoteTimer = setTimeout(() => {
      copyNote = '';
    }, 3200);
  };

  const copyCurrent = async () => {
    if (!current) {
      return;
    }

    const text = songText(current);
    notifyCopy(text, await copyText(text));
  };

  const handleStartSubmit = async (event: SubmitEvent, item: PickQueueItem) => {
    if (submittingStart) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    const formElement = event.currentTarget as HTMLFormElement;
    const text = songText(item);
    const ok = await copyText(text);

    if (!ok) {
      notifyCopy(text, false);
    }

    submittingStart = true;
    formElement.submit();
  };

  const handleClearSubmit = (event: SubmitEvent) => {
    if (!confirm('确认清空排队中的歌？正在播放的不受影响。')) {
      event.preventDefault();
    }
  };

  const waitText = (createdAt: string) => {
    const started = Date.parse(createdAt);

    return Number.isFinite(started) ? `已等 ${formatPickElapsed(nowMs - started)}` : '';
  };

  const elapsedText = (startedAt: string | null) => {
    if (!startedAt) {
      return '';
    }

    const started = Date.parse(startedAt);

    return Number.isFinite(started) ? `已开始 ${formatPickElapsed(nowMs - started)}` : '';
  };

  const sourceLabel = (source: string) => (source === 'danmaku' ? '弹幕' : '网页');

  const formatEventTime = (iso: string) => {
    const date = new Date(iso);

    if (Number.isNaN(date.getTime())) {
      return '';
    }

    return date.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  };
</script>

<svelte:head>
  <title>点歌台控制台 | 小花杧的歌单</title>
</svelte:head>

<div class="ctl-page">
  <div class="ctl-top">
    <div class="ctl-heading">
      <p class="ctl-eyebrow">点歌台 · 主播端</p>
      <h1>主播控制台</h1>
      <p class="ctl-sub">开播开关 / 正在唱 / 开始播放（复制歌名）/ 已唱完 / 跳过 / 清空排队</p>
    </div>
    <div class="ctl-links">
      <a class="ctl-btn ctl-btn-ghost ctl-btn-sm" href="/pick" target="_blank" rel="noopener">点歌歌单 ↗</a>
      <a class="ctl-btn ctl-btn-ghost ctl-btn-sm" href="/console" target="_blank" rel="noopener">观众小窗 ↗</a>
      <a class="ctl-btn ctl-btn-ghost ctl-btn-sm" href="/admin">返回后台</a>
    </div>
  </div>

  {#if form?.message}
    <div class="ctl-flash" data-kind={form.kind} role="status">{form.message}</div>
  {/if}

  <div class="ctl-stats">
    <form method="POST" action="?/setOpen" class="ctl-switch-form">
      <input type="hidden" name="isOpen" value={isOpen ? 'false' : 'true'} />
      <button
        type="submit"
        class="ctl-switch"
        data-ctl="toggle"
        data-on={isOpen}
        aria-pressed={isOpen}
        title="开播时打开，下播时关闭；关闭只停止新点歌，不清空队列"
      >
        <span class="ctl-switch-track"><span class="ctl-switch-thumb"></span></span>
        <span>{isOpen ? '直播点歌：已开启' : '直播点歌：已关闭'}</span>
      </button>
    </form>

    <span class="ctl-chip" data-live={isOpen}>
      <span class="ctl-chip-dot"></span>{statusText}
    </span>
    <span class="ctl-chip">队列 <strong>{pickState.queueCount}</strong> / {pickState.queueLimit}</span>
    <span class="ctl-chip">点歌间隔 <strong>{pickState.settings.cooldownSeconds}s</strong></span>
    <span class="ctl-chip">已唱过 <strong>{pickState.settings.playedBlockMinutes} 分钟</strong>内不可再点</span>
    <span class="ctl-chip">网页点歌 <strong>点歌台</strong></span>
    <span class="ctl-chip">弹幕点歌 <strong>B站昵称</strong></span>
  </div>

  <div class="ctl-grid">
    <section class="ctl-card ctl-now">
      <div class="ctl-card-head">
        <span class="ctl-kicker">{current ? (isOpen ? '正在唱' : '已暂停 · 正在唱') : '正在唱'}</span>
        {#if current}
          <span class="ctl-meta">{elapsedText(current.startedAt)}</span>
        {/if}
      </div>

      {#if current}
        <h2 class="ctl-now-title">{current.title}</h2>
        {#if current.artist}
          <p class="ctl-now-artist">{current.artist}</p>
        {/if}
        <p class="ctl-now-note">
          点歌人：{current.requesterName}（{sourceLabel(current.source)}）· 开始播放时已复制歌名，可去全民K歌粘贴搜索
        </p>

        <div class="ctl-actions">
          <form method="POST" action="?/finish" data-form="finish">
            <button type="submit" class="ctl-btn ctl-btn-primary" data-ctl="finish">已唱完</button>
          </form>
          <form method="POST" action="?/skipCurrent" data-form="skip-current">
            <button type="submit" class="ctl-btn ctl-btn-ghost" data-ctl="skip-current">跳过</button>
          </form>
          <button type="button" class="ctl-btn" data-ctl="copy-current" onclick={copyCurrent}>复制歌名</button>
        </div>
      {:else}
        <div class="ctl-empty">
          <h3>当前没有正在播放的歌曲</h3>
          <p>
            {queue.length > 0
              ? '在右侧排队里点「开始播放（复制歌名）」，就会上屏并复制歌名，接着切到全民K歌粘贴搜索。'
              : '还没有人点歌。可以打开「点歌歌单」，自己点一首试试。'}
          </p>
        </div>
      {/if}
    </section>

    <section class="ctl-card">
      <div class="ctl-card-head">
        <span class="ctl-kicker">{queue.length > 0 && !isOpen ? '排队中 · 已暂停' : '排队中'}</span>
        <span class="ctl-meta">排队中 {queue.length} 首 · 总计 {pickState.queueCount} / {pickState.queueLimit}</span>
      </div>

      {#if queue.length > 0}
        <div class="ctl-queue">
          {#each queue as item (item.id)}
            <div class="ctl-q-row">
              <span class="ctl-q-num">{String(item.position).padStart(2, '0')}</span>
              <div class="ctl-q-info">
                <div class="ctl-q-title">
                  {item.title}
                  <span class="ctl-source" data-source={item.source}>{sourceLabel(item.source)}</span>
                </div>
                <div class="ctl-q-sub">
                  {#if item.artist}{item.artist} · {/if}点歌人：{item.requesterName} · {waitText(item.createdAt)}
                </div>
              </div>
              <div class="ctl-q-actions">
                <form method="POST" action="?/start" data-form="start" onsubmit={(event) => handleStartSubmit(event, item)}>
                  <input type="hidden" name="pickId" value={item.id} />
                  <button
                    type="submit"
                    class="ctl-btn ctl-btn-primary ctl-btn-sm"
                    data-action="start"
                    data-pick-id={item.id}
                    disabled={Boolean(current)}
                    title={current ? '先点「已唱完」或「跳过」当前歌曲' : '开始播放并复制歌名'}
                  >
                    开始播放（复制歌名）
                  </button>
                </form>
                <form method="POST" action="?/skipQueued" data-form="skip-queued">
                  <input type="hidden" name="pickId" value={item.id} />
                  <button type="submit" class="ctl-btn ctl-btn-ghost ctl-btn-sm" data-action="skip-queued" data-pick-id={item.id}>跳过</button>
                </form>
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <div class="ctl-empty">
          <p>
            队列是空的。<br />观众到 <a href="/pick" target="_blank" rel="noopener">点歌歌单</a> 点歌，或在直播间发「点歌 歌名」后，就会出现在这里。
          </p>
        </div>
      {/if}

      <div class="ctl-notes">
        <div class="ctl-note ctl-note-accent">
          <strong>全民K歌互联：本期不做。</strong>点「开始播放（复制歌名）」后，切到全民K歌（Windows 版）→ 粘贴搜索 → 点「K歌 / 点伴奏」。
        </div>
        <div class="ctl-note">
          <strong>规则：</strong>网页点歌按 IP、弹幕点歌按 B 站用户，各 {pickState.settings.cooldownSeconds} 秒 1 首 · 同一首歌（按歌名文字）排队中不可重复 · 已唱完 {pickState.settings.playedBlockMinutes} 分钟内不可再点（跳过不算）· 队列 {pickState.queueLimit} 首 · 网页点歌显示「点歌台」、弹幕点歌显示 B 站昵称 · 不审核、直接上屏。
        </div>
        <div class="ctl-note">
          <strong>弹幕点歌：</strong>读取直播间弹幕的「点歌 歌名」/「（点歌 歌名）」（点歌后必须有空格；无空格不认）；不查歌单、不补歌手，歌名原样上屏；不自动回复弹幕；最近 50 条识别结果见下方。
        </div>
        <div class="ctl-note">
          <strong>开播 / 下播：</strong>关闭「直播点歌」只停止新点歌，不会自动清空队列；下播前记得「清空排队」。
        </div>
      </div>

      <div class="ctl-bottom-actions">
        <form method="POST" action="?/clearQueue" data-form="clear-queue" onsubmit={handleClearSubmit}>
          <button type="submit" class="ctl-btn ctl-btn-danger ctl-btn-sm" data-ctl="clear-queue">清空排队</button>
        </form>
        <span class="ctl-copy-note" aria-live="polite">{copyNote}</span>
      </div>
    </section>
  </div>

  <section class="ctl-card ctl-events" data-events-panel>
    <div class="ctl-card-head">
      <span class="ctl-kicker">最近弹幕识别记录</span>
      <span class="ctl-meta">最近 {events.length} 条 · 每 5 秒刷新 · 仅主播可见</span>
    </div>

    {#if events.length > 0}
      <div class="ctl-event-list">
        {#each events as event (event.id)}
          <div class="ctl-event-row">
            <span class="ctl-event-time">{formatEventTime(event.createdAt)}</span>
            <span class="ctl-event-user">{event.uname}</span>
            <span class="ctl-event-text">「{event.rawText}」</span>
            <span class="ctl-event-result" data-ok={event.resultCode === 'enqueued'}>
              {pickEventResultLabels[event.resultCode] ?? event.resultCode}
            </span>
            <span class="ctl-event-detail">
              {event.songTitle ? `→ ${event.songTitle}` : event.resultMessage}
            </span>
          </div>
        {/each}
      </div>
    {:else}
      <div class="ctl-empty">
        <p>还没有弹幕记录。开播后收到直播间弹幕「点歌 歌名」，识别结果会显示在这里。</p>
      </div>
    {/if}
  </section>
</div>

<style>
  .ctl-page {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .ctl-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.9rem;
  }

  .ctl-heading h1 {
    margin: 0.2rem 0 0;
    font-size: 1.7rem;
    font-weight: 650;
    letter-spacing: -0.02em;
    color: var(--color-text);
  }

  .ctl-eyebrow {
    margin: 0;
    color: var(--color-accent);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  .ctl-sub {
    margin: 0.4rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.78rem;
    line-height: 1.6;
  }

  .ctl-links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .ctl-flash {
    padding: 0.7rem 0.95rem;
    border-radius: 14px;
    border: 1px solid var(--color-border-soft);
    background: var(--color-surface);
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .ctl-flash[data-kind='success'] {
    border-color: var(--color-success-border);
    background: var(--color-success-bg);
    color: var(--color-success-text);
  }

  .ctl-flash[data-kind='error'] {
    border-color: var(--color-danger-border);
    background: var(--color-danger-bg);
    color: var(--color-danger);
  }

  .ctl-stats {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .ctl-switch-form {
    margin: 0;
  }

  .ctl-switch {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.35rem 0.75rem 0.35rem 0.4rem;
    border: 1px solid var(--color-border-soft);
    border-radius: 9999px;
    background: var(--color-surface);
    color: var(--color-text-secondary);
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.3;
    cursor: pointer;
    transition:
      border-color 150ms ease,
      background-color 150ms ease,
      color 150ms ease;
  }

  .ctl-switch:hover {
    border-color: var(--color-accent-border-soft);
    color: var(--color-text);
  }

  .ctl-switch[data-on='true'] {
    border-color: var(--color-accent-border-soft);
    background: var(--color-accent-bg-soft);
    color: var(--color-accent);
  }

  .ctl-switch-track {
    position: relative;
    width: 38px;
    height: 22px;
    border-radius: 9999px;
    border: 1px solid var(--color-border);
    background: var(--color-surface-muted);
    flex: none;
    transition:
      background-color 150ms ease,
      border-color 150ms ease;
  }

  .ctl-switch-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 9999px;
    background: var(--color-text-muted);
    transition:
      transform 150ms ease,
      background-color 150ms ease;
  }

  .ctl-switch[data-on='true'] .ctl-switch-track {
    border-color: transparent;
    background: var(--color-accent);
  }

  .ctl-switch[data-on='true'] .ctl-switch-thumb {
    transform: translateX(16px);
    background: #ffffff;
  }

  .ctl-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.38rem 0.65rem;
    border-radius: 9999px;
    border: 1px solid var(--color-border-soft);
    background: var(--color-surface);
    color: var(--color-text-secondary);
    font-size: 0.72rem;
    line-height: 1.4;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .ctl-chip strong {
    color: var(--color-text);
    font-weight: 600;
  }

  .ctl-chip-dot {
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 9999px;
    background: var(--color-text-muted);
  }

  .ctl-chip[data-live='true'] {
    border-color: var(--color-accent-border-soft);
    background: var(--color-accent-bg-soft);
    color: var(--color-accent);
  }

  .ctl-chip[data-live='true'] .ctl-chip-dot {
    background: #10b981;
    box-shadow: 0 0 0 3px rgb(16 185 129 / 0.14);
  }

  .ctl-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    align-items: start;
  }

  @media (min-width: 1024px) {
    .ctl-grid {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
  }

  .ctl-card {
    min-width: 0;
    padding: 1.25rem;
    border: 1px solid var(--color-border-soft);
    border-radius: 24px;
    background: var(--color-surface);
    box-shadow:
      0 1px 2px rgb(0 0 0 / 0.04),
      0 20px 48px -36px var(--color-hero-shadow);
  }

  .ctl-now {
    border-color: var(--color-accent-border-soft);
  }

  @media (min-width: 1024px) {
    .ctl-card {
      padding: 1.4rem;
    }
  }

  .ctl-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
  }

  .ctl-kicker {
    color: var(--color-text-muted);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .ctl-meta {
    color: var(--color-text-muted);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
  }

  .ctl-now-title {
    margin: 0.65rem 0 0;
    color: var(--color-text);
    font-size: clamp(1.9rem, 3.2vw, 2.7rem);
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.02em;
    overflow-wrap: anywhere;
  }

  .ctl-now-artist {
    margin: 0.35rem 0 0;
    color: var(--color-text-secondary);
    font-size: 1.05rem;
    overflow-wrap: anywhere;
  }

  .ctl-now-note {
    margin: 0.55rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.75rem;
    line-height: 1.6;
  }

  .ctl-actions,
  .ctl-bottom-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .ctl-actions form,
  .ctl-bottom-actions form {
    margin: 0;
  }

  .ctl-empty {
    padding: 1.1rem 0 0.4rem;
  }

  .ctl-empty h3 {
    margin: 0;
    color: var(--color-text);
    font-size: 1.2rem;
    font-weight: 600;
  }

  .ctl-empty p {
    margin: 0.45rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.8rem;
    line-height: 1.75;
  }

  .ctl-empty a {
    color: var(--color-accent);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .ctl-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    min-height: 38px;
    padding: 0.45rem 0.9rem;
    border: 1px solid var(--color-border-soft);
    border-radius: 12px;
    background: var(--color-surface-muted);
    color: var(--color-text);
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
    text-decoration: none;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      border-color 120ms ease,
      color 120ms ease,
      filter 120ms ease;
  }

  .ctl-btn:hover:not(:disabled) {
    border-color: var(--color-border);
    background: var(--color-surface);
  }

  .ctl-btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 4px var(--color-focus-ring-soft);
  }

  .ctl-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .ctl-btn-sm {
    min-height: 32px;
    padding: 0.35rem 0.65rem;
    border-radius: 10px;
    font-size: 0.74rem;
  }

  .ctl-btn-primary {
    border-color: transparent;
    background: var(--color-accent);
    color: #ffffff;
  }

  .ctl-btn-primary:hover:not(:disabled) {
    border-color: transparent;
    background: var(--color-accent-hover);
    filter: brightness(1.03);
  }

  .ctl-btn-ghost {
    border-color: var(--color-border-soft);
    background: transparent;
    color: var(--color-text-secondary);
  }

  .ctl-btn-danger {
    border-color: var(--color-danger-border);
    background: var(--color-danger-bg);
    color: var(--color-danger);
  }

  .ctl-queue {
    display: flex;
    flex-direction: column;
    margin-top: 0.5rem;
  }

  .ctl-q-row {
    display: grid;
    grid-template-columns: 30px minmax(0, 1fr) auto;
    gap: 0.65rem;
    align-items: center;
    padding: 0.7rem 0;
    border-top: 1px solid var(--color-border-soft);
  }

  .ctl-q-row:first-child {
    border-top: 0;
  }

  .ctl-q-num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 9px;
    border: 1px solid var(--color-accent-border-soft);
    background: var(--color-accent-bg-soft);
    color: var(--color-accent);
    font-size: 0.68rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .ctl-q-info {
    min-width: 0;
  }

  .ctl-q-title {
    color: var(--color-text);
    font-size: 0.92rem;
    font-weight: 600;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .ctl-q-sub {
    margin-top: 0.15rem;
    color: var(--color-text-muted);
    font-size: 0.7rem;
    line-height: 1.5;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .ctl-q-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.35rem;
  }

  .ctl-q-actions form {
    margin: 0;
  }

  .ctl-notes {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.9rem;
  }

  .ctl-note {
    padding: 0.65rem 0.8rem;
    border: 1px dashed var(--color-border-soft);
    border-radius: 12px;
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: 0.72rem;
    line-height: 1.75;
  }

  .ctl-note strong {
    color: var(--color-text-secondary);
    font-weight: 600;
  }

  .ctl-note-accent {
    border-color: var(--color-accent-border-soft);
    background: var(--color-accent-surface-bg);
    color: var(--color-text-secondary);
  }

  .ctl-copy-note {
    color: var(--color-accent);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .ctl-source {
    display: inline-flex;
    align-items: center;
    margin-left: 0.35rem;
    padding: 0.1rem 0.4rem;
    border-radius: 9999px;
    border: 1px solid var(--color-border-soft);
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: 0.62rem;
    font-weight: 600;
    line-height: 1.5;
    vertical-align: middle;
    white-space: nowrap;
  }

  .ctl-source[data-source='danmaku'] {
    border-color: var(--color-accent-border-soft);
    background: var(--color-accent-bg-soft);
    color: var(--color-accent);
  }

  .ctl-events {
    margin-top: 0.25rem;
  }

  .ctl-event-list {
    display: flex;
    flex-direction: column;
    margin-top: 0.4rem;
    max-height: 420px;
    overflow-y: auto;
  }

  .ctl-event-row {
    display: grid;
    grid-template-columns: auto auto minmax(0, 1.2fr) auto minmax(0, 1fr);
    gap: 0.35rem 0.65rem;
    align-items: baseline;
    padding: 0.5rem 0;
    border-top: 1px solid var(--color-border-soft);
    font-size: 0.72rem;
    line-height: 1.6;
  }

  .ctl-event-row:first-child {
    border-top: 0;
  }

  .ctl-event-time {
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .ctl-event-user {
    color: var(--color-text-secondary);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .ctl-event-text {
    color: var(--color-text);
    overflow-wrap: anywhere;
  }

  .ctl-event-result {
    padding: 0.05rem 0.45rem;
    border-radius: 9999px;
    border: 1px solid var(--color-border-soft);
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: 0.64rem;
    font-weight: 600;
    white-space: nowrap;
    justify-self: start;
  }

  .ctl-event-result[data-ok='true'] {
    border-color: var(--color-success-border);
    background: var(--color-success-bg);
    color: var(--color-success-text);
  }

  .ctl-event-detail {
    color: var(--color-text-muted);
    overflow-wrap: anywhere;
  }

  @media (max-width: 900px) {
    .ctl-event-row {
      grid-template-columns: auto minmax(0, 1fr) auto;
    }

    .ctl-event-text {
      grid-column: 2 / -1;
    }

    .ctl-event-detail {
      grid-column: 2 / -1;
    }
  }

  @media (max-width: 640px) {
    .ctl-q-row {
      grid-template-columns: 30px minmax(0, 1fr);
    }

    .ctl-q-actions {
      grid-column: 2;
      justify-content: flex-start;
    }
  }
</style>
