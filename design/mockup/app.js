// 设计原型的交互：切换方案、点击卡片按当前方式展开详情。拖拽见 drag.js。
(function () {
  'use strict';

  const { quads, tasks, sampleBody } = window.MOCK;
  const body = document.body;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
    matrix: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
    done: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
    more: '<circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  };
  const svg = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  const themeIcon = () => (body.dataset.theme === 'dark' ? 'sun' : 'moon');

  let selectedId = null;

  /* ---------- 日期 ---------- */
  const shiftDays = (offset) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return d; };
  const md = (d) => `${d.getMonth() + 1} 月 ${d.getDate()} 日`;

  function dueInfo(offset) {
    const d = shiftDays(offset);
    const long = `${md(d)} · ${WEEKDAYS[d.getDay()]}`;
    if (offset < 0) return { chip: `逾期 ${-offset} 天`, cls: 'overdue', long };
    if (offset === 0) return { chip: '今天', cls: 'today', long: `今天 · ${long}` };
    if (offset === 1) return { chip: '明天', cls: 'upcoming', long: `明天 · ${long}` };
    return { chip: md(d), cls: 'upcoming', long };
  }

  /* ---------- 外壳：侧栏与顶栏 ---------- */
  function renderShell() {
    $('.rail').innerHTML = `
      <span class="logo" aria-hidden="true">四</span>
      <button class="iconbtn" aria-label="矩阵" aria-current="true" title="矩阵">${svg('matrix')}</button>
      <button class="iconbtn" aria-label="已完成" title="已完成">${svg('done')}</button>
      <button class="iconbtn new" aria-label="新建事项" title="新建 (N)">${svg('plus')}</button>
      <span class="push"></span>
      <button class="iconbtn" aria-label="回收站" title="回收站">${svg('trash')}</button>`;
    $('.side').innerHTML = `
      <span class="logo">四象限</span>
      <nav aria-label="视图">
        <button aria-current="true">${svg('matrix')}矩阵</button>
        <button>${svg('done')}已完成</button>
        <button>${svg('trash')}回收站</button>
      </nav>
      <span class="section">更多</span>
      <nav aria-label="更多">
        <button>${svg('search')}搜索<kbd>Ctrl K</kbd></button>
        <button>${svg('plus')}新建事项<kbd>N</kbd></button>
      </nav>
      <span class="foot">数据仅保存在本机</span>`;
    $('.topbar').innerHTML = `
      <span class="wordmark">四象限</span>
      <div class="viewswitch" role="tablist" aria-label="视图">
        <button role="tab" aria-selected="true">矩阵</button>
        <button role="tab" aria-selected="false">已完成</button>
      </div>
      <span class="spacer"></span>
      <button class="search">${svg('search')}搜索事项<kbd>Ctrl</kbd><kbd>K</kbd></button>
      <button class="iconbtn js-theme" aria-label="切换主题" title="切换主题">${svg(themeIcon())}</button>
      <button class="iconbtn" aria-label="更多" title="更多">${svg('more')}</button>`;
  }

  /* ---------- 棋盘 ---------- */
  function cardHtml(t) {
    const due = t.due === null ? null : dueInfo(t.due);
    const selected = t.id === selectedId;
    if (selected && body.dataset.detail === 'inline') return `<li class="card is-open" data-id="${t.id}"></li>`;
    return `
      <li class="card${selected ? ' is-selected' : ''}" data-id="${t.id}" tabindex="0">
        <span class="checkbox" aria-hidden="true"></span>
        <span class="title">${t.title}</span>
        ${due ? `<span class="meta"><span class="chip ${due.cls}">${svg('calendar')}${due.chip}</span></span>` : ''}
      </li>`;
  }

  function renderBoard() {
    const axes = `
      <span class="axis top" style="grid-column: 2">不紧急</span>
      <span class="axis top" style="grid-column: 3">紧急</span>
      <span class="axis left top-half">重要</span>
      <span class="axis left bottom-half">不重要</span>`;
    const sections = quads.map((q) => {
      const items = tasks.filter((t) => t.q === q.id);
      return `
        <section class="quad ${q.id}" data-q="${q.id}" aria-labelledby="h-${q.id}">
          <header>
            <span class="qnum" aria-hidden="true">${q.id.toUpperCase()}</span>
            <h2 id="h-${q.id}">${q.name}</h2>
            <span class="action">${q.action}</span>
            <span class="count">${items.length}</span>
            <button class="iconbtn add" aria-label="在${q.name}中新建" title="新建 (N)">${svg('plus')}</button>
          </header>
          <div class="dropzone">
            <ul class="cards">${items.map(cardHtml).join('')}</ul>
            ${items.length ? '' : `<div class="empty"><strong>还没有事项</strong>${q.hint}</div>`}
          </div>
        </section>`;
    });
    $('.board').innerHTML = axes + sections.join('');
  }

  /* ---------- 详情：同一份内容，挂到当前方式的容器里 ---------- */
  function detailHtml(t) {
    const q = quads.find((x) => x.id === t.q);
    const due = t.due === null ? null : dueInfo(t.due);
    const content = t.id === 't1' ? sampleBody : (t.note ? `<p>${t.note}</p>` : '<p class="placeholder">还没有详细描述。点击这里开始写…</p>');
    return `
      <header>
        <span class="qpill ${q.id}">${q.name}</span>
        <span class="spacer"></span>
        <button class="iconbtn" aria-label="更多操作">${svg('more')}</button>
        <button class="iconbtn js-close" aria-label="关闭 (Esc)">${svg('x')}</button>
      </header>
      <h1>${t.title}</h1>
      <div class="meta">
        <span class="chip ${due ? due.cls : ''}">${svg('calendar')}${due ? due.long : '未设截止日期'}</span>
        <span>创建于 ${md(shiftDays(0))}</span>
      </div>
      <div class="body">${content}</div>
      <footer>
        <button class="btn primary">${svg('check')}标记完成</button>
        <button class="btn ghost">${svg('calendar')}截止日期</button>
        <span class="spacer"></span>
        <button class="btn ghost danger">${svg('trash')}删除</button>
      </footer>`;
  }

  const emptyDetail = () => `
    <div class="empty-detail">${svg('matrix')}<strong>未选择事项</strong><span>点击卡片查看详情<br>↑ ↓ 浏览 · Enter 展开</span></div>`;

  function renderDetail() {
    const t = tasks.find((x) => x.id === selectedId);
    const mode = body.dataset.detail;
    const hosts = { drawer: $('.drawer'), modal: $('.modal'), persistent: $('.panel') };
    Object.values(hosts).forEach((h) => { h.innerHTML = ''; });
    $$('.detail.inline').forEach((n) => n.remove());
    body.dataset.open = String(Boolean(t) && mode in hosts && mode !== 'persistent');

    if (mode === 'persistent') {
      hosts.persistent.innerHTML = t ? `<div class="detail">${detailHtml(t)}</div>` : emptyDetail();
    } else if (t && mode === 'inline') {
      $(`.card[data-id="${t.id}"]`).insertAdjacentHTML('beforeend', `<div class="detail inline">${detailHtml(t)}</div>`);
    } else if (t) {
      hosts[mode].innerHTML = detailHtml(t);
    }
  }

  function renderAll() {
    renderBoard();
    renderDetail();
  }

  function setMode(key, value) {
    body.dataset[key] = value;
    $$(`.seg[data-key="${key}"] button`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === value)));
    $$('.js-theme svg').forEach((s) => { s.outerHTML = svg(themeIcon()); });
    renderAll(); // 卡片的选中/展开态依赖当前方式，必须和详情一起重渲染
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', (e) => {
    const seg = e.target.closest('.seg button');
    if (seg) { setMode(seg.closest('.seg').dataset.key, seg.dataset.value); return; }
    if (e.target.closest('.js-theme')) { setMode('theme', body.dataset.theme === 'dark' ? 'light' : 'dark'); return; }
    if (e.target.closest('.js-close') || e.target.classList.contains('modal-host')) {
      selectedId = null;
      renderAll();
      return;
    }
    const card = e.target.closest('.card:not(.is-open)');
    if (card) {
      selectedId = selectedId === card.dataset.id ? null : card.dataset.id;
      renderAll();
      return;
    }
    // 抽屉不遮挡矩阵：点矩阵的空白处即收起详情
    if (selectedId && e.target.closest('.board') && !e.target.closest('button')) {
      selectedId = null;
      renderAll();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !selectedId) return;
    selectedId = null;
    renderAll();
  });

  // drag.js 改变了事项的顺序或象限后通知这里重绘；focusId 用于键盘移动后保持焦点
  document.addEventListener('mock:change', (e) => {
    renderAll();
    if (e.detail?.focusId) $(`.card[data-id="${e.detail.focusId}"]`)?.focus();
  });

  renderShell();
  renderAll();
})();
