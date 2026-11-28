// 应用状态与动作。界面状态（视图、选中、输入框）和持久化数据（事项、设置）放在同一个
// store 里，但只有 tasks 和 settings 会写盘。
import * as M from './model.js';

const SAVE_DELAY = 300; // 输入时合并写盘
const listeners = new Set();
let saveTimer = null;
let state = { tasks: [], settings: { theme: 'system' }, loaded: false, view: 'matrix', selectedId: null, composer: null, pinned: false };

export const get = () => state;

function set(patch, persist = false) {
  state = { ...state, ...patch };
  if (persist) scheduleSave();
  for (const fn of listeners) fn(state);
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function init() {
  const saved = await window.quad.loadState();
  const { tasks, settings } = M.normalizeState(saved);
  const firstRun = saved === null && tasks.length === 0;
  set({ tasks: firstRun ? [M.starterTask()] : tasks, settings, loaded: true }, firstRun);
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, SAVE_DELAY);
}

/** 立即写盘。关窗前调用，避免丢掉最后输入的几个字。 */
export function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!state.loaded) return;
  window.quad.saveStateNow({ tasks: state.tasks, settings: state.settings });
}

function useTasks(tasks) {
  set({ tasks }, true);
}

/* ---------- 会改数据的动作。会改变事项去向的那些返回一个撤销函数。 ---------- */
export function addTask(fields) {
  const task = M.createTask(fields);
  useTasks(M.addTask(state.tasks, task));
  return task;
}

export const moveTask = (id, q, index) => useTasks(M.moveTask(state.tasks, id, q, index));
export const updateTask = (id, patch) => useTasks(M.updateTask(state.tasks, id, patch));

function transition(id, status) {
  const prev = state.tasks;
  useTasks(M.setStatus(prev, id, status));
  if (state.selectedId === id) set({ selectedId: null });
  return () => useTasks(prev);
}

export const completeTask = (id) => transition(id, 'done');
export const trashTask = (id) => transition(id, 'trashed');
export const restoreTask = (id) => transition(id, 'active');

export function destroyTask(id) {
  useTasks(M.removeTask(state.tasks, id));
  if (state.selectedId === id) set({ selectedId: null });
}

export function emptyTrash() {
  const prev = state.tasks;
  useTasks(prev.filter((t) => t.status !== 'trashed'));
  set({ selectedId: prev.some((t) => t.id === state.selectedId && t.status === 'trashed') ? null : state.selectedId });
  return () => useTasks(prev);
}

/* ---------- 只影响界面的动作 ---------- */
export const setTheme = (theme) => set({ settings: { ...state.settings, theme } }, true);
export const setPinned = (pinned) => set({ pinned });
export const select = (id) => set({ selectedId: id });
export const setView = (view) => set({ view, selectedId: null, composer: null });
export const openComposer = (q) => set({ composer: q, selectedId: null });
export const closeComposer = () => set({ composer: null });
