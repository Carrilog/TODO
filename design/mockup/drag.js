// 拖拽：象限内调顺序、跨象限移动；另支持聚焦卡片后按 1–4 移到对应象限。
// 只改 window.MOCK.tasks，然后派发 mock:change 让 app.js 重绘。
(function () {
  'use strict';

  const { tasks } = window.MOCK;
  const THRESHOLD = 4; // 位移超过它才算拖拽，否则当作点击
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const LIFT = REDUCED ? '' : ' rotate(0.6deg) scale(1.02)';

  const quads = () => [...document.querySelectorAll('.quad')];
  const isStatic = (el) => !el.classList.contains('dragging');
  const change = (detail) => document.dispatchEvent(new CustomEvent('mock:change', { detail }));

  let drag = null; // { card, ghost, startX, startY, active }
  let suppressClick = false;

  /* 让被挤开的卡片平滑让位：先记位置，移动后从原位过渡到新位（FLIP） */
  function withFlip(run) {
    const cards = [...document.querySelectorAll('.card')].filter(isStatic);
    const before = cards.map((el) => el.getBoundingClientRect().top);
    run();
    const moved = [];
    cards.forEach((el, i) => {
      const dy = before[i] - el.getBoundingClientRect().top;
      if (!dy) return;
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      moved.push(el);
    });
    if (!moved.length) return;
    void document.body.offsetHeight; // 先提交起始位置，再开始过渡
    moved.forEach((el) => { el.style.transition = ''; el.classList.add('flip'); el.style.transform = ''; });
    setTimeout(() => moved.forEach((el) => el.classList.remove('flip')), 220);
  }

  /* 指针落在哪个象限、应插到第几张之前。位置按布局读取（不含让位过渡中的位移），
     以拖动过程中的实时布局为准：占位卡片一进入，下方的卡片就会让位。 */
  function findTarget(x, y) {
    const quad = quads().find((q) => {
      const r = q.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    if (!quad) return null;
    const list = quad.querySelector('.cards');
    const zoneTop = list.parentElement.getBoundingClientRect().top;
    const others = [...list.children].filter(isStatic);
    let index = others.length;
    for (let i = 0; i < others.length; i++) {
      if (y < zoneTop + others[i].offsetTop + others[i].offsetHeight / 2) { index = i; break; }
    }
    return { quad, list, others, index };
  }

  function onDown(e) {
    if (e.button !== 0) return;
    const card = e.target.closest('.card');
    if (!card || card.classList.contains('is-open')) return;
    drag = { card, ghost: null, startX: e.clientX, startY: e.clientY, active: false };
    try { card.setPointerCapture(e.pointerId); } catch { /* 指针已释放或合成事件时拿不到捕获，退回到监听 document */ }
  }

  /* 超过阈值才真正开始：原位卡片变成占位虚框，另做一个跟随指针的浮层 */
  function activate(e) {
    const { card } = drag;
    const r = card.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.classList.remove('is-selected');
    ghost.classList.add('drag-ghost');
    ghost.removeAttribute('tabindex'); // 浮层只是视觉效果：不进 Tab 顺序、不重复卡片 id
    ghost.removeAttribute('data-id');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    document.body.append(ghost);
    card.classList.add('dragging');
    document.body.classList.add('is-dragging');
    Object.assign(drag, { ghost, active: true });
    suppressClick = true;
  }

  function onMove(e) {
    if (!drag) return;
    if (!drag.active) {
      if (!(e.buttons & 1)) { drag = null; return; } // 指针事件丢失时，别把一次移动误当成拖拽
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < THRESHOLD) return;
      activate(e);
    }
    e.preventDefault();
    drag.ghost.style.transform = `translate(${e.clientX - drag.startX}px, ${e.clientY - drag.startY}px)${LIFT}`;
    const target = findTarget(e.clientX, e.clientY);
    if (!target) return; // 指针在所有象限之外：保持上一次的位置
    quads().forEach((q) => q.classList.toggle('is-over', q === target.quad));
    const anchor = target.others[target.index] ?? null;
    if (drag.card.parentElement === target.list && drag.card.nextElementSibling === anchor) return;
    withFlip(() => target.list.insertBefore(drag.card, anchor));
    // 象限计数跟着占位卡片实时变化（松手重绘后以数据为准）
    quads().forEach((q) => { q.querySelector('.count').textContent = q.querySelectorAll('.card').length; });
  }

  function finish(cancelled) {
    if (!drag) return;
    const { ghost, active } = drag;
    drag = null;
    if (!active) return; // 没有移动：按普通点击处理
    ghost.remove();
    document.body.classList.remove('is-dragging');
    if (!cancelled) {
      // 以占位卡片此刻所在的象限和顺序为准写回数据
      const order = [];
      quads().forEach((q) => q.querySelectorAll('.card').forEach((el) => {
        const t = tasks.find((x) => x.id === el.dataset.id);
        t.q = q.dataset.q;
        order.push(t);
      }));
      tasks.splice(0, tasks.length, ...order);
    }
    change(); // 重绘（取消时即复原）
    setTimeout(() => { suppressClick = false; }, 0);
  }

  /* 拖拽结束后的那次 click 不能再当成“打开详情” */
  document.addEventListener('click', (e) => {
    if (!suppressClick) return;
    suppressClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);

  /* 键盘替代：聚焦卡片后按 1–4 移到第 1–4 象限（和拖到象限空白处一样，落在末尾） */
  document.addEventListener('keydown', (e) => {
    const card = e.target.closest?.('.card');
    if (!card || !/^[1-4]$/.test(e.key)) return;
    const t = tasks.find((x) => x.id === card.dataset.id);
    const q = `q${e.key}`;
    if (t.q === q) return;
    t.q = q;
    tasks.splice(tasks.indexOf(t), 1); // 棋盘按数组顺序显示，挪到末尾即排到该象限最后
    tasks.push(t);
    change({ focusId: t.id });
  });

  document.addEventListener('pointerdown', onDown);
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', () => finish(false));
  document.addEventListener('pointercancel', () => finish(true));
  window.addEventListener('blur', () => drag?.active && finish(true));
})();
