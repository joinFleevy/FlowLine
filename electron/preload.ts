import { contextBridge, ipcRenderer } from 'electron';
import type { BlockerPrompt, BreakPrompt, FlowlineApi, LiveState } from './types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, data: T) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const api: FlowlineApi = {
  getLiveState: () => ipcRenderer.invoke('flowline:get-live-state'),
  getDaySummary: (day) => ipcRenderer.invoke('flowline:get-day-summary', day),
  getDayTimeline: (day) => ipcRenderer.invoke('flowline:get-day-timeline', day),
  getReport: (range, anchorDay) => ipcRenderer.invoke('flowline:get-report', range, anchorDay),
  getCategories: () => ipcRenderer.invoke('flowline:get-categories'),
  getRules: () => ipcRenderer.invoke('flowline:get-rules'),
  getObservedApps: () => ipcRenderer.invoke('flowline:get-observed-apps'),
  upsertRule: (input) => ipcRenderer.invoke('flowline:upsert-rule', input),
  deleteRule: (id) => ipcRenderer.invoke('flowline:delete-rule', id),
  getBlockerEvents: (limit) => ipcRenderer.invoke('flowline:get-blocker-events', limit),
  getSettings: () => ipcRenderer.invoke('flowline:get-settings'),
  updateSettings: (patch) => ipcRenderer.invoke('flowline:update-settings', patch),
  startFocus: (opts) => ipcRenderer.invoke('flowline:start-focus', opts),
  startBreak: (durationMin, fullscreen) => ipcRenderer.invoke('flowline:start-break', durationMin, fullscreen),
  endActiveSession: () => ipcRenderer.invoke('flowline:end-active-session'),
  toggleSilentMode: () => ipcRenderer.invoke('flowline:toggle-silent-mode'),
  setPillMode: (mode) => ipcRenderer.invoke('flowline:set-pill-mode', mode),
  setPillVisible: (visible) => ipcRenderer.invoke('flowline:set-pill-visible', visible),
  getPillBounds: () => ipcRenderer.invoke('flowline:get-pill-bounds'),
  setPillPosition: (x, y) => ipcRenderer.invoke('flowline:set-pill-bounds', x, y),
  setPillMetrics: (metrics) => ipcRenderer.invoke('flowline:set-pill-metrics', metrics),
  collapsePill: () => ipcRenderer.invoke('flowline:collapse-pill'),
  focusPill: () => ipcRenderer.invoke('flowline:focus-pill'),
  blurPill: () => ipcRenderer.invoke('flowline:blur-pill'),
  showDashboard: () => ipcRenderer.invoke('flowline:show-dashboard'),
  showPillMenu: () => ipcRenderer.invoke('flowline:show-pill-menu'),
  respondBlocker: (choice, waitedSec) => ipcRenderer.invoke('flowline:respond-blocker', choice, waitedSec),
  setContextOverride: (input) => ipcRenderer.invoke('flowline:set-context-override', input),
  getContextClassifications: () => ipcRenderer.invoke('flowline:get-context-classifications'),
  deleteContextClassification: (id) => ipcRenderer.invoke('flowline:delete-context-classification', id),
  getBlockerPrompt: () => ipcRenderer.invoke('flowline:get-blocker-prompt'),
  respondBreak: (choice) => ipcRenderer.invoke('flowline:respond-break', choice),
  getBreakPrompt: () => ipcRenderer.invoke('flowline:get-break-prompt'),
  exportData: (format, range, anchorDay) => ipcRenderer.invoke('flowline:export-data', format, range, anchorDay),
  resetAllData: () => ipcRenderer.invoke('flowline:reset-all-data'),
  openExternal: (url) => ipcRenderer.invoke('flowline:open-external', url),
  getAiSummary: (day) => ipcRenderer.invoke('flowline:get-ai-summary', day),
  generateAiSummary: (day) => ipcRenderer.invoke('flowline:generate-ai-summary', day),
  getAiMessages: () => ipcRenderer.invoke('flowline:get-ai-messages'),
  sendAiChat: (message, anchorDay) => ipcRenderer.invoke('flowline:send-ai-chat', message, anchorDay),
  clearAiChat: () => ipcRenderer.invoke('flowline:clear-ai-chat'),
  getCalendarFeeds: () => ipcRenderer.invoke('flowline:get-calendar-feeds'),
  addCalendarFeed: (input) => ipcRenderer.invoke('flowline:add-calendar-feed', input),
  toggleCalendarFeed: (id, enabled) => ipcRenderer.invoke('flowline:toggle-calendar-feed', id, enabled),
  deleteCalendarFeed: (id) => ipcRenderer.invoke('flowline:delete-calendar-feed', id),
  syncCalendarFeeds: () => ipcRenderer.invoke('flowline:sync-calendar-feeds'),
  getDayCalendarEvents: (day) => ipcRenderer.invoke('flowline:get-day-calendar-events', day),
  getDayPriorities: (day) => ipcRenderer.invoke('flowline:get-priorities', day),
  getCarryOverPriorities: (day) => ipcRenderer.invoke('flowline:get-carryover-priorities', day),
  saveMorningPlan: (day, titles) => ipcRenderer.invoke('flowline:save-morning-plan', day, titles),
  dismissMorningPlan: (day) => ipcRenderer.invoke('flowline:dismiss-morning-plan', day),
  addDayPriority: (day, title) => ipcRenderer.invoke('flowline:add-priority', day, title),
  setActivePriority: (day, id) => ipcRenderer.invoke('flowline:set-active-priority', day, id),
  togglePriorityDone: (id) => ipcRenderer.invoke('flowline:toggle-priority-done', id),
  deletePriority: (id) => ipcRenderer.invoke('flowline:delete-priority', id),
  addPrioritySubtask: (priorityId, title) => ipcRenderer.invoke('flowline:add-priority-subtask', priorityId, title),
  togglePrioritySubtask: (subtaskId) => ipcRenderer.invoke('flowline:toggle-priority-subtask', subtaskId),
  deletePrioritySubtask: (subtaskId) => ipcRenderer.invoke('flowline:delete-priority-subtask', subtaskId),
  toggleDayOff: (day) => ipcRenderer.invoke('flowline:toggle-day-off', day),
  onLiveState: (cb) => subscribe<LiveState>('flowline:live-state', cb),
  onBlockerPrompt: (cb) => subscribe<BlockerPrompt | null>('flowline:blocker-prompt', cb),
  onBreakPrompt: (cb) => subscribe<BreakPrompt | null>('flowline:break-prompt', cb),
  onNavigate: (cb) => subscribe<string>('flowline:navigate', cb),
  onPillState: (cb) => subscribe<{ expanded: boolean; direction: 'down' | 'up' }>('flowline:pill-state', cb),
};

contextBridge.exposeInMainWorld('flowline', api);
