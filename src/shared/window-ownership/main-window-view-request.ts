import type { ExecutionHostId } from '../execution-host/execution-host'
import { isNonEmptyString, isPlainObject, parseExactHostId } from './window-claim-codec'

export const MAIN_WINDOW_APP_VIEWS = [
  'settings',
  'tasks',
  'automations',
  'skills',
  'artifacts',
  'mobile',
  'plugins',
  'activity',
  'app-update'
] as const

export type MainWindowAppView = (typeof MAIN_WINDOW_APP_VIEWS)[number]

export type MainWindowAutomationRunNavigation = {
  readonly automationId: string
  readonly runId: string | null
  readonly hostId: ExecutionHostId
}

export type MainWindowAutomationBotFilter = {
  readonly workspaceId: string
  readonly name: string
  readonly hostId: ExecutionHostId
}

/** Tasks repo scope resolved in the initiating window; null = that window had none. */
export type MainWindowTaskRepoScope = {
  readonly repoId: string
  readonly hostId?: ExecutionHostId
}

export type OpenInMainWindowRequest = {
  readonly view: MainWindowAppView
  readonly settingsTarget?: unknown
  readonly taskRepoScope?: MainWindowTaskRepoScope | null
  readonly automationRunNavigation?: MainWindowAutomationRunNavigation
  readonly automationBotFilter?: MainWindowAutomationBotFilter
}

const MAIN_WINDOW_APP_VIEW_SET: ReadonlySet<string> = new Set(MAIN_WINDOW_APP_VIEWS)

export function isMainWindowAppView(value: unknown): value is MainWindowAppView {
  return typeof value === 'string' && MAIN_WINDOW_APP_VIEW_SET.has(value)
}

function parseAutomationRunNavigation(raw: unknown): MainWindowAutomationRunNavigation | null {
  if (!isPlainObject(raw)) {
    return null
  }
  const hostId = parseExactHostId(raw.hostId)
  if (
    !hostId ||
    !isNonEmptyString(raw.automationId) ||
    (raw.runId !== null && !isNonEmptyString(raw.runId))
  ) {
    return null
  }
  return { automationId: raw.automationId, runId: raw.runId, hostId }
}

function parseAutomationBotFilter(raw: unknown): MainWindowAutomationBotFilter | null {
  if (!isPlainObject(raw)) {
    return null
  }
  const hostId = parseExactHostId(raw.hostId)
  if (!hostId || !isNonEmptyString(raw.workspaceId) || typeof raw.name !== 'string') {
    return null
  }
  return { workspaceId: raw.workspaceId, name: raw.name, hostId }
}

function parseTaskRepoScope(raw: unknown): MainWindowTaskRepoScope | null | undefined {
  if (raw === null) {
    return null
  }
  if (!isPlainObject(raw) || !isNonEmptyString(raw.repoId)) {
    return undefined
  }
  if (raw.hostId === undefined) {
    return { repoId: raw.repoId }
  }
  const hostId = parseExactHostId(raw.hostId)
  return hostId ? { repoId: raw.repoId, hostId } : undefined
}

export function parseOpenInMainWindowRequest(raw: unknown): OpenInMainWindowRequest | null {
  if (!isPlainObject(raw) || !('view' in raw)) {
    return null
  }
  const view: unknown = raw.view
  if (!isMainWindowAppView(view)) {
    return null
  }
  const settingsTarget: unknown = 'settingsTarget' in raw ? raw.settingsTarget : undefined
  const automationRunNavigation =
    raw.automationRunNavigation !== undefined
      ? parseAutomationRunNavigation(raw.automationRunNavigation)
      : undefined
  if (raw.automationRunNavigation !== undefined && !automationRunNavigation) {
    return null
  }
  const automationBotFilter =
    raw.automationBotFilter !== undefined
      ? parseAutomationBotFilter(raw.automationBotFilter)
      : undefined
  if (raw.automationBotFilter !== undefined && !automationBotFilter) {
    return null
  }
  const taskRepoScope =
    raw.taskRepoScope !== undefined ? parseTaskRepoScope(raw.taskRepoScope) : undefined
  if (raw.taskRepoScope !== undefined && taskRepoScope === undefined) {
    return null
  }
  return {
    view,
    ...(settingsTarget !== undefined ? { settingsTarget } : {}),
    ...(taskRepoScope !== undefined ? { taskRepoScope } : {}),
    ...(automationRunNavigation ? { automationRunNavigation } : {}),
    ...(automationBotFilter ? { automationBotFilter } : {})
  }
}
