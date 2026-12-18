import { mkdirSync, readFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { writeFileAtomically } from '../../filesystem/atomic-file-publication'
import {
  claudeAccountBindingsEqual,
  normalizeClaudeAccountBinding,
  type ClaudeAccountBinding
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import {
  parseClaudeLoginIdentities,
  sameClaudeLoginIdentity,
  type ClaudeLoginIdentity
} from './claude-login-identity'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'

/** `pin`/`project`: the session is bound and the global switcher leaves it alone. */
export type ClaudeSessionAccountSource = 'pin' | 'project' | 'global'

export type ClaudeSessionAccountRecord = {
  binding: ClaudeAccountBinding
  source: ClaudeSessionAccountSource
  at: number
  /** Pane records: the PTY of the launch, so a hook only links conversations of that process. */
  ptyId?: string
  /** Global pane records: the global selection at launch (null: System default). */
  selection?: string | null
  /** Pane records: the workspace, whose project binding a typed `claude` follows. */
  worktreeId?: string
  /** Pane records: the shell stays on this account instead of following its project. */
  fixedRoute?: true
  /** Pane records: the account this PTY's Claude last reported, kept for the next app start. */
  reported?: ClaudeAccountBinding
}

type RecordsFile = {
  version: 1
  panes: Record<string, ClaudeSessionAccountRecord>
  conversations: Record<string, ClaudeSessionAccountRecord>
  /** Native chats, by Orca session id. */
  chats: Record<string, ClaudeSessionAccountRecord>
  /** Set once an unreadable file was moved aside: unrecorded resumes may have lost their record. */
  lostRecords?: true
  /** Removed accounts by id: a new sign-in with the same login takes their records over. */
  removedAccounts?: Record<string, ClaudeLoginIdentity>
}

const SOURCES: readonly ClaudeSessionAccountSource[] = ['pin', 'project', 'global']

function parseRecord(value: unknown): ClaudeSessionAccountRecord | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const binding = normalizeClaudeAccountBinding(Reflect.get(value, 'binding'))
  const source = SOURCES.find((candidate) => candidate === Reflect.get(value, 'source'))
  if (!binding || !source) {
    return null
  }
  const at: unknown = Reflect.get(value, 'at')
  const ptyId: unknown = Reflect.get(value, 'ptyId')
  const selection: unknown = Reflect.get(value, 'selection')
  const worktreeId: unknown = Reflect.get(value, 'worktreeId')
  const reported = normalizeClaudeAccountBinding(Reflect.get(value, 'reported'))
  return {
    binding,
    source,
    at: typeof at === 'number' ? at : 0,
    ...(typeof ptyId === 'string' ? { ptyId } : {}),
    ...(typeof selection === 'string' || selection === null ? { selection } : {}),
    ...(typeof worktreeId === 'string' ? { worktreeId } : {}),
    ...(Reflect.get(value, 'fixedRoute') === true ? { fixedRoute: true as const } : {}),
    ...(reported ? { reported } : {})
  }
}

function parseTable(value: unknown): Record<string, ClaudeSessionAccountRecord> {
  const table: Record<string, ClaudeSessionAccountRecord> = {}
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      const record = parseRecord(entry)
      if (record) {
        table[key] = record
      }
    }
  }
  return table
}

/** Which account each Claude pane, conversation and chat was launched on, kept across app restarts. */
export class ClaudeSessionAccountRecords {
  private data: RecordsFile | null = null
  /** The file could not be read nor moved aside: saving would destroy it. */
  private readOnly = false

  constructor(
    private readonly file: string,
    private readonly now: () => number = Date.now,
    private readonly onSave?: (
      conversations: RecordsFile['conversations'],
      removedAccountIds: ReadonlySet<string>
    ) => void
  ) {}

  private readParsed(): { parsed: object; lost: boolean } {
    let text: string
    try {
      text = readFileSync(this.file, 'utf8')
    } catch (error) {
      if (isDefinitiveAbsence(error)) {
        return { parsed: {}, lost: false }
      }
      console.warn('[claude-accounts] Could not read session account records:', error)
      return { parsed: {}, lost: this.moveAside() }
    }
    try {
      const json: unknown = JSON.parse(text)
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        return { parsed: json, lost: false }
      }
    } catch {
      // Corrupt: kept aside below.
    }
    console.warn('[claude-accounts] Session account records are corrupt; kept aside')
    return { parsed: {}, lost: this.moveAside() }
  }

  /** True when the old file is out of the way; otherwise saves stay off. */
  private moveAside(): boolean {
    try {
      renameSync(this.file, `${this.file}.corrupt-${Date.now()}`)
    } catch (error) {
      console.warn('[claude-accounts] Could not keep the session account records aside:', error)
      this.readOnly = true
    }
    return true
  }

  private load(): RecordsFile {
    if (this.data) {
      return this.data
    }
    const { parsed, lost } = this.readParsed()
    this.data = {
      version: 1,
      panes: parseTable(Reflect.get(parsed, 'panes')),
      conversations: parseTable(Reflect.get(parsed, 'conversations')),
      chats: parseTable(Reflect.get(parsed, 'chats')),
      ...(lost || Reflect.get(parsed, 'lostRecords') === true ? { lostRecords: true } : {}),
      removedAccounts: parseClaudeLoginIdentities(Reflect.get(parsed, 'removedAccounts'))
    }
    if (lost) {
      this.save()
    }
    return this.data
  }

  private save(): void {
    if (this.readOnly) {
      return
    }
    try {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
      writeFileAtomically(this.file, JSON.stringify(this.load()), { mode: 0o600 })
    } catch (error) {
      console.warn('[claude-accounts] Could not save session account records:', error)
    }
    this.publishOwners()
  }

  publishOwners(): void {
    const { conversations, removedAccounts } = this.load()
    this.onSave?.(conversations, new Set(Object.keys(removedAccounts ?? {})))
  }

  /** Remembers a removed account's login so signing in to it again restores its records. */
  forgetAccount(accountId: string, identity: ClaudeLoginIdentity): void {
    const data = this.load()
    data.removedAccounts = { ...data.removedAccounts, [accountId]: identity }
    this.save()
  }

  /** A new sign-in of a removed account's login: its conversations, panes and chats move to it. */
  remapAccount(identity: ClaudeLoginIdentity, accountId: string): void {
    const data = this.load()
    const removed = data.removedAccounts ?? {}
    const old = new Set(
      Object.keys(removed).filter((id) => sameClaudeLoginIdentity(identity, removed[id]))
    )
    if (old.size === 0) {
      return
    }
    for (const table of [data.conversations, data.panes, data.chats]) {
      for (const record of Object.values(table)) {
        if (record.binding.kind === 'account' && old.has(record.binding.accountId)) {
          record.binding = { kind: 'account', accountId }
        }
      }
    }
    data.removedAccounts = Object.fromEntries(
      Object.entries(removed).filter(([id]) => !old.has(id))
    )
    this.save()
  }

  /** Records were lost to an unreadable file, so a missing record proves nothing. */
  get lostRecords(): boolean {
    return this.load().lostRecords === true
  }

  pane(paneKey: string): ClaudeSessionAccountRecord | undefined {
    return this.load().panes[paneKey]
  }

  conversation(sessionId: string): ClaudeSessionAccountRecord | undefined {
    return this.load().conversations[sessionId]
  }

  chat(sessionId: string): ClaudeSessionAccountRecord | undefined {
    return this.load().chats[sessionId]
  }

  /** A chat keeps the owner it was created with; replays and relaunches never change it. */
  recordChatOnce(
    sessionId: string,
    binding: ClaudeAccountBinding,
    source: ClaudeSessionAccountSource
  ): void {
    const data = this.load()
    if (!data.chats[sessionId]) {
      data.chats[sessionId] = { binding, source, at: this.now() }
      this.save()
    }
  }

  /** A global chat whose launch on the new global selection succeeded. */
  moveChat(sessionId: string, binding: ClaudeAccountBinding): void {
    this.load().chats[sessionId] = { binding, source: 'global', at: this.now() }
    this.save()
  }

  /** A conversation's owner is written once, by the launch that started it. */
  recordConversationOnce(
    sessionId: string,
    binding: ClaudeAccountBinding,
    source: ClaudeSessionAccountSource
  ): void {
    const data = this.load()
    if (!data.conversations[sessionId]) {
      data.conversations[sessionId] = { binding, source, at: this.now() }
      this.save()
    }
  }

  /** The launch that really ran in this pane; its conversation, if known, keeps a first record. */
  recordPane(
    paneKey: string,
    record: Omit<ClaudeSessionAccountRecord, 'at'>,
    sessionId?: string
  ): void {
    const data = this.load()
    data.panes[paneKey] = { ...record, at: this.now() }
    if (sessionId && !data.conversations[sessionId]) {
      data.conversations[sessionId] = {
        binding: record.binding,
        source: record.source,
        at: this.now()
      }
    }
    this.save()
  }

  /** A move whose restart succeeded: the conversation now runs on the new account. */
  moveConversation(sessionId: string, binding: ClaudeAccountBinding): void {
    this.load().conversations[sessionId] = { binding, source: 'global', at: this.now() }
    this.save()
  }

  /** Conversations first seen in a pane, with the account their Claude runs on. Never overwrites. */
  linkConversations(
    links: readonly (Pick<ClaudeSessionAccountRecord, 'binding' | 'source'> & {
      sessionId: string
      paneKey: string
    })[]
  ): void {
    const data = this.load()
    let changed = false
    for (const { sessionId, paneKey, binding, source } of links) {
      const pane = data.panes[paneKey]
      if (pane && !claudeAccountBindingsEqual(pane.reported ?? null, binding)) {
        pane.reported = binding
        changed = true
      }
      if (!data.conversations[sessionId]) {
        data.conversations[sessionId] = { binding, source, at: this.now() }
        changed = true
      }
    }
    if (changed) {
      this.save()
    }
  }
}
