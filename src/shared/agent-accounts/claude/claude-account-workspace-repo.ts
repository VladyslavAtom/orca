import type { Repo } from '../../repository/repo-types'
import type { FolderWorkspace } from '../../folder-workspaces/folder-workspace-types'
import type { ProjectHostSetup } from '../../project/project-types'
import { LOCAL_EXECUTION_HOST_ID, parseExecutionHostId } from '../../execution-host/execution-host'
import { getRepoIdFromWorktreeId } from '../../worktree/id'

export type ClaudeWorkspaceCatalog<R extends Pick<Repo, 'id'>> = {
  repos: readonly R[]
  folderWorkspace: (
    id: string
  ) => Pick<FolderWorkspace, 'projectId' | 'connectionId' | 'executionHostId'> | undefined
  projectHostSetups: readonly Pick<
    ProjectHostSetup,
    'projectId' | 'repoId' | 'hostId' | 'memberId'
  >[]
  isLocal: (repo: R) => boolean
}

/** The local repo whose Claude account a workspace follows: its own repo, or for `folder:<id>` the
 *  owning project's anchor repo. undefined: no local project, the global account. */
export function claudeAccountRepoForWorkspace<R extends Pick<Repo, 'id'>>(
  workspaceId: string | undefined,
  catalog: ClaudeWorkspaceCatalog<R>
): R | undefined {
  const owner = claudeAccountWorkspaceOwner(workspaceId, catalog)
  return owner === 'ambiguous' ? undefined : owner
}

/** As claudeAccountRepoForWorkspace; 'ambiguous': a project folder with several candidate repos. */
export function claudeAccountWorkspaceOwner<R extends Pick<Repo, 'id'>>(
  workspaceId: string | undefined,
  catalog: ClaudeWorkspaceCatalog<R>
): R | 'ambiguous' | undefined {
  if (!workspaceId) {
    return undefined
  }
  const id = workspaceId.startsWith('worktree:')
    ? workspaceId.slice('worktree:'.length)
    : workspaceId
  const localRepo = (repoId: string) =>
    catalog.repos.find((repo) => repo.id === repoId && catalog.isLocal(repo))
  if (!id.startsWith('folder:')) {
    return localRepo(getRepoIdFromWorktreeId(id))
  }
  const folder = catalog.folderWorkspace(id.slice('folder:'.length))
  const hostId = parseExecutionHostId(folder?.executionHostId)?.id ?? LOCAL_EXECUTION_HOST_ID
  if (!folder?.projectId || folder.connectionId || hostId !== LOCAL_EXECUTION_HOST_ID) {
    return undefined
  }
  const setups = catalog.projectHostSetups.filter(
    (setup) =>
      setup.projectId === folder.projectId &&
      (parseExecutionHostId(setup.hostId)?.id ?? LOCAL_EXECUTION_HOST_ID) ===
        LOCAL_EXECUTION_HOST_ID &&
      localRepo(setup.repoId)
  )
  if (setups.length === 0) {
    return undefined
  }
  // Several members on this host: the setup without a member id is the project's anchor.
  const anchors = setups.length > 1 ? setups.filter((setup) => !setup.memberId) : setups
  return anchors.length === 1 ? localRepo(anchors[0].repoId) : 'ambiguous'
}
