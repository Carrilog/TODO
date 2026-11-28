// 在渲染进程里执行的冒烟用例。主进程把本函数序列化后注入页面，
// 所以它不能引用 Node，也不能引用模块作用域里的变量。
module.exports = async function smokeRenderer() {
  const out = [];
  const store = window.__quad;
  const q = (s, root = document) => root.querySelector(s);
  const qa = (s, root = document) => [...root.querySelectorAll(s)];
  // 附加信息要跨进程传回主进程，必须是纯数据（DOM 对象等无法被克隆）
  const check = (name, ok, extra) => out.push({ name, ok: Boolean(ok), extra: JSON.parse(JSON.stringify(extra ?? null)) });
  const click = (el) => { if (!el) throw new Error('要点击的元素不存在'); el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); };
  const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const type = (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cards = (quad) => qa(`.quad[data-q="${quad}"] .card:not(.composer)`);
  const titles = (quad) => cards(quad).map((c) => c.querySelector('.title')?.textContent);
  const byTitle = (title) => qa('.card:not(.composer)').find((c) => c.querySelector('.title')?.textContent === title);
  const st = (id) => store.get().tasks.find((t) => t.id === id)?.status;

  const pe = (type, target, x, y, buttons) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: type === 'pointerdown' ? 0 : -1, buttons }));
  const topOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.top + 3 }; };
  const bottomOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.bottom - 4 }; };
  const quadPoint = (quad, fy) => { const r = q(`.quad[data-q="${quad}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * fy }; };
  // 沿若干段路径拖动。hold 为 true 时不松手，返回松手函数。
  const drag = (title, points, hold = false) => {
    const el = byTitle(title);
    if (!el) throw new Error(`找不到卡片：${title}`);
    const sx = el.getBoundingClientRect().x + 20;
    const sy = el.getBoundingClientRect().y + el.getBoundingClientRect().height / 2;
    let last = points[0];
    pe('pointerdown', el, sx, sy, 1);
    pe('pointermove', el, sx + 6, sy + 6, 1);
    for (let i = 1; i <= 4; i++) pe('pointermove', el, sx + 6 + (last.x - sx - 6) * i / 4, sy + 6 + (last.y - sy - 6) * i / 4, 1);
    for (const p of points.slice(1)) { last = p; pe('pointermove', el, p.x, p.y, 1); }
    const release = () => {
      pe('pointerup', el, last.x, last.y, 0);
      // 真实浏览器在松手后会补发一次 click
      document.elementFromPoint(last.x, last.y)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    };
    if (hold) return release;
    release();
    return null;
  };
  const create = (quad, title) => {
    click(q(`[data-add="${quad}"]`));
    type(q('.composer input'), title);
    key(q('.composer input'), 'Enter');
  };

  try {
    check('启动：视图为矩阵，带一条上手事项', document.body.dataset.view === 'matrix' && titles('q2').length === 1 && document.body.dataset.platform !== '', document.body.dataset);

    create('q1', '冒烟A');
    check('新建：回车后出现在对应象限，输入框清空并保持打开', titles('q1').join() === '冒烟A' && q('.composer input').value === '' && store.get().composer === 'q1', titles('q1'));
    create('q1', '冒烟A2');
    key(q('.composer input'), 'Escape');
    check('新建：Esc 收起输入框', store.get().composer === null && !q('.composer'));
    for (const t of ['冒烟B', '冒烟C', '冒烟D']) create('q2', t);
    key(q('.composer input'), 'Escape');
    create('q3', '冒烟E');
    key(q('.composer input'), 'Escape');
    const intro = '点开我：半分钟学会四象限';
    create('q4', '临时事项');
    key(q('.composer input'), 'Escape');
    check('新建：往空象限加入卡片后，空状态提示让位', getComputedStyle(q('.quad[data-q="q4"] .empty')).display === 'none');
    const tempId = byTitle('临时事项').dataset.id;
    store.moveTask(tempId, 'q2');
    const hint = q('.quad[data-q="q4"] .empty').getBoundingClientRect();
    check('象限再次变空后提示重新出现（不留空白文本节点）', hint.width > 100 && hint.height > 60 && getComputedStyle(q('.quad[data-q="q4"] .empty')).display !== 'none', [hint.width, hint.height]);
    store.destroyTask(tempId);
    check('新建：连续创建后的分布', JSON.stringify([titles('q2'), titles('q3')]) === JSON.stringify([[intro, '冒烟B', '冒烟C', '冒烟D'], ['冒烟E']]), { q2: titles('q2'), q3: titles('q3') });
    check('新建：空象限显示空状态提示', q('.quad[data-q="q4"] .empty') !== null && getComputedStyle(q('.quad[data-q="q4"] .empty')).display !== 'none');

    click(byTitle('冒烟A'));
    check('详情：点击卡片打开抽屉', q('#drawer').hidden === false && document.body.dataset.open === 'true' && q('.d-title').value === '冒烟A');
    // 合成输入不会自动聚焦：先聚焦再输入，并确认输入框是同一个节点（没有被重建）
    const titleInput = q('.d-title');
    titleInput.focus();
    type(titleInput, '冒烟A-改');
    check('详情：改标题，卡片同步更新', byTitle('冒烟A-改') !== undefined && byTitle('冒烟A') === undefined);
    check('详情：改标题时输入框不重建、焦点不丢', q('.d-title') === titleInput && document.activeElement === titleInput);

    type(q('.d-note'), '# 小标题\n\n- **粗体** 和 `代码`\n\n```\nlet x = 1;\n```');
    click(q('[data-tab="preview"]'));
    const html = q('[data-preview]').innerHTML;
    check('描述：Markdown 预览（标题、列表、粗体、代码块）', html.includes('<h2>小标题</h2>') && html.includes('<strong>粗体</strong>') && html.includes('<code>代码</code>') && html.includes('<pre><code>let x = 1;') && html.includes('<li>'), html);
    type(q('.d-note'), '<img src=x onerror=alert(1)> [示例](https://example.com)');
    const escaped = q('[data-preview]').innerHTML;
    check('描述：HTML 一律转义，链接保留', escaped.includes('&lt;img') && !escaped.includes('<img') && q('[data-preview] a[data-external]')?.getAttribute('href') === 'https://example.com', escaped);
    click(q('[data-tab="edit"]'));

    click(q('#drawer [data-q="q4"]'));
    check('详情：切到 Q4，卡片跟着搬家', titles('q4').join() === '冒烟A-改' && titles('q1').join() === '冒烟A2' && q('[data-pill]').textContent === 'Q4 不重要 · 不紧急', { q4: titles('q4'), pill: q('[data-pill]').textContent });
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const due = q('[data-field="due"]');
    due.value = today;
    due.dispatchEvent(new Event('change', { bubbles: true }));
    check('详情：截止日期设为今天，卡片显示“今天”', byTitle('冒烟A-改').querySelector('.chip')?.textContent.includes('今天'));
    type(q('.d-note'), '这是一条用于截图的描述。\n\n- 今天要做的三件事\n- 别忘了 **复盘**\n\n```\nnpm run smoke\n```');
    key(q('#drawer'), 'Escape');
    check('详情：Esc 收起', document.body.dataset.open === 'false');

    const d = byTitle('冒烟D');
    d.focus();
    key(d, '3');
    check('键盘：按 3 移到第 3 象限末尾，焦点不丢', titles('q3').join() === '冒烟E,冒烟D' && document.activeElement?.dataset.id === d.dataset.id && titles('q2').join() === `${intro},冒烟B,冒烟C`, { q3: titles('q3'), q2: titles('q2') });

    drag(intro, [bottomOf(byTitle('冒烟C'))]);
    check('拖拽：象限内拖到最后一项之后', titles('q2').join() === '冒烟B,冒烟C,' + intro, titles('q2'));
    drag('冒烟E', [quadPoint('q1', 0.85)]);
    check('拖拽：跨象限拖到末尾', titles('q1').join() === '冒烟A2,冒烟E' && titles('q3').join() === '冒烟D', { q1: titles('q1'), q3: titles('q3') });
    drag('冒烟B', [quadPoint('q1', 0.08)]);
    check('拖拽：跨象限拖到最前', titles('q1').join() === '冒烟B,冒烟A2,冒烟E' && titles('q2').join() === `冒烟C,${intro}`, titles('q1'));
    drag('冒烟C', [quadPoint('q1', 0.9), topOf(byTitle('冒烟A2'))]);
    check('拖拽：跨象限拖到两项之间', titles('q1').join() === '冒烟B,冒烟C,冒烟A2,冒烟E' && titles('q2').join() === intro, titles('q1'));
    drag('冒烟E', [quadPoint('q1', 0.08)]);
    check('拖拽：象限内拖到最前', titles('q1').join() === '冒烟E,冒烟B,冒烟C,冒烟A2', titles('q1'));
    drag('冒烟E', [bottomOf(byTitle('冒烟A2'))]);
    check('拖拽：拖回原位', titles('q1').join() === '冒烟B,冒烟C,冒烟A2,冒烟E', titles('q1'));
    const release = drag('冒烟B', [bottomOf(byTitle('冒烟A2'))], true);
    const mid = { ghost: !!q('.drag-ghost'), placeholder: !!q('.card.dragging'), over: q('.quad.is-over')?.dataset.q };
    release();
    check('拖拽：进行中有浮层、占位框和目标高亮，松手后无残留', mid.ghost && mid.placeholder && mid.over === 'q1' && !q('.drag-ghost') && !q('.card.dragging') && titles('q1').join() === '冒烟C,冒烟A2,冒烟B,冒烟E', { ...mid, q1: titles('q1') });
    const dataOrder = store.get().tasks.filter((t) => t.q === 'q1' && t.status === 'active').map((t) => t.title);
    check('拖拽：数据里的顺序与界面一致', JSON.stringify(dataOrder) === JSON.stringify(['冒烟C', '冒烟A2', '冒烟B', '冒烟E']), dataOrder);

    const eId = byTitle('冒烟E').dataset.id;
    click(byTitle('冒烟E').querySelector('.checkbox'));
    check('完成：点圆圈后离开矩阵并提示', st(eId) === 'done' && byTitle('冒烟E') === undefined && q('.toast .undo') !== null);
    click(q('.toast .undo'));
    check('完成：撤销后回到原位', st(eId) === 'active' && titles('q1').join() === '冒烟C,冒烟A2,冒烟B,冒烟E' && !q('.toast'));

    const cId = byTitle('冒烟C').dataset.id;
    click(byTitle('冒烟C'));
    click(q('#drawer [data-act="trash"]'));
    check('删除：进回收站并收起详情', st(cId) === 'trashed' && document.body.dataset.open === 'false' && byTitle('冒烟C') === undefined);
    click(q('.toast .undo'));
    check('删除：撤销', st(cId) === 'active' && titles('q1').join() === '冒烟C,冒烟A2,冒烟B,冒烟E');

    click(byTitle('冒烟E').querySelector('.checkbox'));
    click(q('[data-view="done"]'));
    check('已完成视图：列出做完的事', q('#listview').hidden === false && qa('#listview .card .title').map((n) => n.textContent).join() === '冒烟E');
    click(q('#listview .checkbox'));
    check('已完成视图：恢复后列表变空', st(eId) === 'active' && q('#listview .empty') !== null);
    click(q('[data-view="matrix"]'));

    const bId = byTitle('冒烟B').dataset.id;
    byTitle('冒烟B').focus();
    key(document.activeElement, 'Delete');
    check('键盘：Delete 移到回收站', st(bId) === 'trashed' && byTitle('冒烟B') === undefined);
    click(q('[data-view="trash"]'));
    check('回收站视图：列出删除的事', qa('#listview .card .title').map((n) => n.textContent).join() === '冒烟B' && q('#listview [data-act="empty"]') !== null);
    click(q('#listview [data-act="destroy"]'));
    check('彻底删除：第一次点击只是确认', st(bId) === 'trashed' && q('#listview [data-act="destroy"]').textContent.includes('再点一次确认'));
    click(q('#listview [data-act="destroy"]'));
    check('彻底删除：第二次才真正删除', store.get().tasks.every((t) => t.id !== bId) && q('#listview .empty') !== null && q('#listview [data-act="empty"]') === null);
    click(q('[data-view="matrix"]'));

    for (let i = 0; i < 4 && store.get().settings.theme !== 'light'; i++) click(q('#themeBtn'));
    check('主题：浅色', document.body.dataset.theme === 'light');
    click(q('#themeBtn'));
    check('主题：深色', document.body.dataset.theme === 'dark');
    for (let i = 0; i < 4 && store.get().settings.theme !== 'light'; i++) click(q('#themeBtn'));
    check('主题：回到浅色', document.body.dataset.theme === 'light');

    click(q('#pinBtn'));
    await sleep(300);
    check('置顶：点图钉后显示为已置顶', store.get().pinned === true && q('#pinBtn').getAttribute('aria-pressed') === 'true');

    click(byTitle('冒烟C'));
    click(q('.quad[data-q="q3"] .dropzone'));
    check('点矩阵空白处收起详情', document.body.dataset.open === 'false');
    click(byTitle('冒烟C'));
    key(q('#drawer'), 'Escape');
    check('Esc 收起详情', document.body.dataset.open === 'false');

    q('.quad[data-q="q3"]').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    key(document.body, 'n');
    check('键盘：N 在鼠标所在的象限新建并聚焦输入框', store.get().composer === 'q3' && document.activeElement === q('.composer input'));
    key(q('.composer input'), 'Escape');

    // 拖拽进行中，被拖空的象限就应该显示空状态提示，而不是等松手以后
    const holdRelease = drag('冒烟A-改', [quadPoint('q3', 0.5)], true);
    const midEmpty = q('.quad[data-q="q4"] .cards').matches(':empty') && getComputedStyle(q('.quad[data-q="q4"] .empty')).display !== 'none';
    holdRelease();
    check('拖拽进行中：被拖空的象限立即显示空状态提示', midEmpty && titles('q3').includes('冒烟A-改'), { midEmpty, q3: titles('q3') });
  } catch (err) {
    check('用例执行中断', false, String(err.message || err));
  }

  // 供主进程侧截图时使用
  window.__smoke = { drag, byTitle, quadPoint, titles };
  return out;
};
