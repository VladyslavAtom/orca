import { describe, expect, it } from 'vitest'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { selectTaskRepoRows, withActiveProjectTaskScope } from './task-page-active-project'

function repo(id: string, executionHostId: Repo['executionHostId'], kind: Repo['kind']): Repo {
  return {
    id,
    path: `/tmp/${id}`,
    displayName: id,
    badgeColor: '#000',
    addedAt: 1,
    kind,
    executionHostId
  }
}

const settings = { tasksOpenToActiveProject: true }

describe('withActiveProjectTaskScope', () => {
  it('preselects the twin on the active workspace host and keeps the other host out', () => {
    const local = repo('twin', 'local', 'git')
    const remote = repo('twin', 'ssh:box', 'git')
    const repos = [local, remote]
    const data = withActiveProjectTaskScope(
      {},
      { activeWorktreeId: 'twin::wt', activeWorkspaceExecutionHostId: 'ssh:box', repos, settings }
    )
    expect(data).toEqual({ preselectedRepoId: 'twin', preselectedRepoHostId: 'ssh:box' })
    expect(selectTaskRepoRows(repos, new Set(['twin']), data)).toEqual([remote])
  })

  it('does not borrow an eligible twin when the active host row is not task-eligible', () => {
    const repos = [repo('twin', 'local', 'git'), repo('twin', 'ssh:box', 'folder')]
    const data = withActiveProjectTaskScope(
      {},
      { activeWorktreeId: 'twin::wt', activeWorkspaceExecutionHostId: 'ssh:box', repos, settings }
    )
    expect(data).toEqual({})
  })

  it('leaves a bare id shared by two hosts unscoped when the host is unknown', () => {
    const repos = [repo('twin', 'local', 'git'), repo('twin', 'ssh:box', 'git')]
    const data = withActiveProjectTaskScope(
      {},
      { activeWorktreeId: 'twin::wt', activeWorkspaceExecutionHostId: null, repos, settings }
    )
    expect(data).toEqual({})
  })
})
