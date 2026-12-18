import type { OpenInMainWindowRequest } from '../../../../shared/window-ownership/main-window-view-request'
import { openBotAutomation, openBotAutomations } from '@/components/bots/bot-automation-open'
import { isSettingsNavigationTarget } from '@/components/settings/navigation/settings-navigation-types'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { useAppStore } from '@/store/index'

function applyMainWindowViewRequest(request: OpenInMainWindowRequest): void {
  const store = useAppStore.getState()
  switch (request.view) {
    case 'settings':
      if (
        request.settingsTarget !== undefined &&
        isSettingsNavigationTarget(request.settingsTarget)
      ) {
        store.openSettingsTarget(request.settingsTarget)
      }
      store.openSettingsPage()
      return
    case 'tasks':
      openTasksFromRequest(store, request)
      return
    case 'automations':
      if (request.automationRunNavigation) {
        openBotAutomation(
          request.automationRunNavigation.hostId,
          request.automationRunNavigation.automationId,
          request.automationRunNavigation.runId
        )
      } else if (request.automationBotFilter) {
        openBotAutomations(request.automationBotFilter)
      } else {
        store.openAutomationsPage()
      }
      return
    case 'skills':
      store.openSkillsPage()
      return
    case 'artifacts':
      store.openArtifactsPage()
      return
    case 'mobile':
      store.openMobilePage()
      return
    case 'plugins':
      store.openPluginsPage()
      return
    case 'activity':
      store.openActivityPage()
      return
    case 'app-update':
      store.setUpdateCardCollapsed(false)
  }
}

function openTasksFromRequest(
  store: ReturnType<typeof useAppStore.getState>,
  request: OpenInMainWindowRequest
): void {
  const scope = request.taskRepoScope
  if (scope === undefined) {
    store.openTaskPage()
    return
  }
  // The initiating window's project wins over this window's own active one.
  store.openTaskPage(
    scope
      ? {
          preselectedRepoId: scope.repoId,
          ...(scope.hostId ? { preselectedRepoHostId: scope.hostId } : {})
        }
      : {},
    { activeProjectResolved: true }
  )
}

/** Listen in the main window for app-wide views opened from secondary windows (project/workspace windows). */
export function installMainWindowViewRoutingListener(unsubs: (() => void)[]): void {
  if (!isMainWindow() || typeof window === 'undefined') {
    return
  }
  const onOpenMainView = window.api?.ui?.onOpenMainView
  if (onOpenMainView) {
    unsubs.push(onOpenMainView(applyMainWindowViewRequest))
  }
  const consumePending = window.api?.ui?.consumePendingOpenMainView
  if (consumePending) {
    void consumePending()
      .then((pending) => {
        if (pending) {
          applyMainWindowViewRequest(pending)
        }
      })
      .catch(() => {})
  }
}
