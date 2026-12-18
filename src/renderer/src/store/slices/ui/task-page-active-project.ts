import { getTaskEligibleRepos } from '../../../../../shared/work-items/task-repo-selection'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { selectRepoByIdForActiveWorkspace } from '../../repos/active-workspace-repository'
import type { TaskPageData } from './ui-slice-contract-core'

type ActiveProjectState = {
  activeWorktreeId: string | null
  activeWorkspaceExecutionHostId: ExecutionHostId | null
  repos: readonly Repo[]
}

/** The active workspace's own repo row; a bare id shared by hosts without a known host is none. */
function activeProjectRepoRow(state: ActiveProjectState): Repo | null {
  const repoId = state.activeWorktreeId ? getRepoIdFromWorktreeId(state.activeWorktreeId) : null
  if (!repoId) {
    return null
  }
  const hostId = state.activeWorkspaceExecutionHostId
  if (hostId) {
    return selectRepoByIdForActiveWorkspace(
      { repos: state.repos, activeRepoId: repoId, activeWorkspaceExecutionHostId: hostId },
      repoId
    )
  }
  const rows = state.repos.filter((repo) => repo.id === repoId)
  return rows.length === 1 ? rows[0] : null
}

/** Tasks opens on the active workspace's project for this visit only; the saved selection
 *  (`defaultRepoSelection`) is untouched and applies when no project is active or eligible. */
export function withActiveProjectTaskScope(
  data: TaskPageData,
  state: ActiveProjectState & {
    settings: Pick<GlobalSettings, 'tasksOpenToActiveProject'> | null | undefined
  }
): TaskPageData {
  if (data.preselectedRepoId !== undefined || state.settings?.tasksOpenToActiveProject === false) {
    return data
  }
  const row = activeProjectRepoRow(state)
  if (!row || getTaskEligibleRepos([row]).length === 0) {
    return data
  }
  return { ...data, preselectedRepoId: row.id, preselectedRepoHostId: getRepoExecutionHostId(row) }
}

/** Rows of a repo-id selection; a preselected host keeps that repo's twins on other hosts out. */
export function selectTaskRepoRows<T extends Repo>(
  eligibleRepos: readonly T[],
  selection: ReadonlySet<string>,
  data: Pick<TaskPageData, 'preselectedRepoId' | 'preselectedRepoHostId'>
): T[] {
  const hostId = data.preselectedRepoHostId
  return eligibleRepos.filter(
    (repo) =>
      selection.has(repo.id) &&
      (!hostId || repo.id !== data.preselectedRepoId || getRepoExecutionHostId(repo) === hostId)
  )
}
