import { getTaskEligibleRepos } from '../../../../../shared/work-items/task-repo-selection'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { TaskPageData } from './ui-slice-contract-core'

/** Tasks opens on the active workspace's project for this visit only; the saved selection
 *  (`defaultRepoSelection`) is untouched and applies when no project is active or eligible. */
export function withActiveProjectTaskScope(
  data: TaskPageData,
  state: {
    activeWorktreeId: string | null
    repos: readonly Repo[]
    settings: Pick<GlobalSettings, 'tasksOpenToActiveProject'> | null | undefined
  }
): TaskPageData {
  if (data.preselectedRepoId !== undefined || state.settings?.tasksOpenToActiveProject === false) {
    return data
  }
  const repoId = state.activeWorktreeId ? getRepoIdFromWorktreeId(state.activeWorktreeId) : null
  const eligible = repoId !== null && getTaskEligibleRepos(state.repos).some((r) => r.id === repoId)
  return eligible ? { ...data, preselectedRepoId: repoId } : data
}
