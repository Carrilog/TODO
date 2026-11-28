// 键盘操作。焦点在输入框里时不处理；输入法选词期间的按键也不处理。
import { get, select, openComposer, closeComposer, moveTask, completeTask, restoreTask, trashTask } from './store.js';
import { composerTarget, focusComposer } from './board.js';
import { focusTitle } from './detail.js';
import { toast } from './toast.js';

export function initShortcuts() {
  document.addEventListener('keydown', (e) => {
    const target = e.target;
    const typing = target instanceof Element && (target.closest('input, textarea') || target.isContentEditable);
    if (typing || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;

    if (e.key === 'Escape') {
      if (get().selectedId) select(null);
      else if (get().composer) closeComposer();
      return;
    }

    const card = target instanceof Element ? target.closest('.card:not(.composer)') : null;
    if (card) {
      const task = get().tasks.find((t) => t.id === card.dataset.id);
      if (!task) return;
      if (e.key === 'Enter') { e.preventDefault(); select(task.id); focusTitle(); }
      else if (e.key === ' ') {
        e.preventDefault();
        if (task.status === 'active') toast(`已完成「${task.title}」`, completeTask(task.id));
        else toast(`已恢复「${task.title}」`, restoreTask(task.id));
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && task.status !== 'trashed') {
        toast(`已移到回收站「${task.title}」`, trashTask(task.id));
      } else if (/^[1-4]$/.test(e.key) && task.status === 'active') {
        moveTask(task.id, `q${e.key}`);
      }
      return;
    }

    if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      openComposer(composerTarget());
      focusComposer();
    }
  });
}
