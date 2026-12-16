/* 观众点歌小窗：轮询 /api/console/state，只读展示。 */
(() => {
  const root = document.getElementById('overlay');
  if (!root) return;

  const MAX_ROWS = 6;
  let lastState = null;
  let loading = true;
  let failed = false;

  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const shell = (status, statusText, body) => `
    <aside class="ov-box" data-status="${status}">
      <div class="ov-head">
        <span class="ov-brand"><span class="ov-dot"></span>小花杧的点歌台</span>
        <span class="ov-status">${esc(statusText)}</span>
      </div>
      ${body}
    </aside>`;

  function render(state) {
    if (!state) {
      const body = `
        <div class="ov-empty">
          <div class="ov-empty-title">${failed ? '点歌台连接中…' : '加载中…'}</div>
          <div class="ov-empty-sub">小花杧的点歌台</div>
        </div>`;
      root.innerHTML = shell(failed ? 'closed' : 'open', failed ? '离线' : '连接中', body);
      return;
    }

    const current = state.current || null;
    const queue = Array.isArray(state.queue) ? state.queue : [];
    const items = [];

    if (current) {
      items.push({ kind: 'current', title: current.title, artist: current.artist });
    }

    for (const item of queue) {
      items.push({ kind: 'queued', title: item.title, artist: item.artist });
    }

    const total = state.queueCount ?? items.length;
    const isOpen = Boolean(state.isOpen);
    const status = isOpen ? '直播中' : total > 0 ? '已暂停' : '未开播';
    const statusClass = isOpen ? 'open' : total > 0 ? 'paused' : 'closed';
    const statusText = `${status}${total > 0 ? ` · ${total}/${state.queueLimit ?? 20}` : ''}`;

    let body;

    if (items.length === 0) {
      body = `
        <div class="ov-empty">
          <div class="ov-empty-title">${isOpen ? '等待点歌…' : '直播未开始'}</div>
          <div class="ov-empty-sub">${isOpen ? '去歌单里点一首想听的歌' : '开播后再来点歌'}</div>
        </div>`;
    } else {
      const shown = items.slice(0, MAX_ROWS);
      const rows = shown
        .map((item, index) => {
          const isCurrent = item.kind === 'current';
          const isNext = !current && index === 0 && isOpen;
          const tag = isCurrent
            ? '<span class="ov-tag current">正在唱</span>'
            : isNext
              ? '<span class="ov-tag next">下一首</span>'
              : '';

          return `
            <li class="ov-row${isCurrent ? ' is-current' : ''}${isNext ? ' is-next' : ''}">
              <span class="ov-num">${String(index + 1).padStart(2, '0')}</span>
              <span class="ov-title">${esc(item.title)}</span>
              <span class="ov-artist">${esc(item.artist || '')}</span>
              ${tag}
            </li>`;
        })
        .join('');

      body = `<ol class="ov-list">${rows}</ol>`;
    }

    root.innerHTML = shell(statusClass, statusText, body);
  }

  async function refresh() {
    try {
      const response = await fetch('/api/console/state', { cache: 'no-store' });

      if (!response.ok) {
        throw new Error(`state ${response.status}`);
      }

      const state = await response.json();
      lastState = state;
      failed = false;
      render(state);
    } catch (error) {
      failed = true;

      if (lastState) {
        render(lastState);
      } else {
        render(null);
      }
    }
  }

  render(null);
  refresh();
  setInterval(refresh, 1500);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refresh();
    }
  });
})();
