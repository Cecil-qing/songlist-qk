/* 观众点歌小窗：轮询 /api/console/state，只读展示。
   每行末尾显示点歌人：网页点歌=点歌台，弹幕点歌=B站昵称；昵称过长自动横向滚动。 */
(() => {
  const root = document.getElementById('overlay');
  if (!root) return;

  const MAX_ROWS = 6;
  let lastState = null;
  let lastSignature = '';
  let failed = false;

  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const requesterOf = (item) => {
    if (item && item.requesterName) {
      return String(item.requesterName);
    }

    return item && item.source === 'danmaku' ? 'B站用户' : '点歌台';
  };

  const shell = (status, statusText, body) => `
    <aside class="ov-box" data-status="${status}">
      <div class="ov-head">
        <span class="ov-brand"><span class="ov-dot"></span>小花杧的点歌台</span>
        <span class="ov-status">${esc(statusText)}</span>
      </div>
      ${body}
    </aside>`;

  const signatureOf = (state) => {
    if (!state) return 'null';

    return JSON.stringify({
      isOpen: Boolean(state.isOpen),
      queueCount: state.queueCount ?? 0,
      queueLimit: state.queueLimit ?? 20,
      current: state.current
        ? [state.current.id, state.current.title, state.current.artist, state.current.source, state.current.requesterName]
        : null,
      queue: (Array.isArray(state.queue) ? state.queue : []).map((item) => [
        item.id,
        item.title,
        item.artist,
        item.source,
        item.requesterName
      ])
    });
  };

  function setupRequesterMarquees() {
    root.querySelectorAll('.ov-requester').forEach((requester) => {
      const name = requester.getAttribute('data-name') || '';
      const textElement = requester.querySelector('.ov-requester-text');
      if (!textElement || textElement.scrollWidth <= textElement.clientWidth + 1) {
        return;
      }

      requester.classList.add('is-marquee');
      const windowElement = document.createElement('span');
      windowElement.className = 'ov-requester-window';
      const track = document.createElement('span');
      track.className = 'ov-requester-track';

      for (let index = 0; index < 2; index += 1) {
        const copy = document.createElement('span');
        copy.textContent = name;
        track.appendChild(copy);
      }

      windowElement.appendChild(track);
      textElement.replaceWith(windowElement);

      const duration = Math.max(5, Math.min(12, name.length * 0.55));
      requester.style.setProperty('--ov-marquee-duration', `${duration}s`);
    });
  }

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
      items.push({ kind: 'current', ...current });
    }

    for (const item of queue) {
      items.push({ kind: 'queued', ...item });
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
          const requester = requesterOf(item);

          return `
            <li class="ov-row${isCurrent ? ' is-current' : ''}${isNext ? ' is-next' : ''}">
              <span class="ov-num">${String(index + 1).padStart(2, '0')}</span>
              <span class="ov-title">${esc(item.title)}</span>
              ${item.artist ? `<span class="ov-artist">${esc(item.artist)}</span>` : ''}
              ${tag}
              <span class="ov-requester" data-name="${esc(requester)}"><span class="ov-requester-dot">·</span><span class="ov-requester-text">${esc(requester)}</span></span>
            </li>`;
        })
        .join('');

      body = `<ol class="ov-list">${rows}</ol>`;
    }

    root.innerHTML = shell(statusClass, statusText, body);
    // 同步测量一次（不依赖 rAF，后台标签页/浏览器源里也能及时判断溢出）；字体加载后再补测一次
    setupRequesterMarquees();
    setTimeout(setupRequesterMarquees, 300);
  }

  async function refresh() {
    try {
      const response = await fetch('/api/console/state', { cache: 'no-store' });

      if (!response.ok) {
        throw new Error(`state ${response.status}`);
      }

      const state = await response.json();
      const signature = signatureOf(state);

      failed = false;

      if (signature !== lastSignature || !lastState) {
        lastState = state;
        lastSignature = signature;
        render(state);
      } else {
        lastState = state;
      }
    } catch (error) {
      if (!lastState) {
        failed = true;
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
