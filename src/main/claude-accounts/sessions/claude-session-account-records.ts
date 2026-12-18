import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { writeFileAtomically } from '../../filesystem/atomic-file-publication'
import {
  normalizeClaudeAccountBinding,
  type ClaudeAccountBinding
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'

/** `pin`/`project`: the session is bound and the global switcher leaves it alone. */
export type ClaudeSessionAccountSource = 'pin' | 'project' | 'global'

export type ClaudeSessionAccountRecord = {
  binding: ClaudeAccountBinding
  source: ClaudeSessionAccountSource
  at: number
}

type RecordsFile = {
  version: 1
  panes: Record<string, ClaudeSessionAccountRecord>
  conversations: Record<string, ClaudeSessionAccountRecord>
  /** Native chats, by Orca session id. */
  chats: Record<string, ClaudeSessionAccountRecord>
}

const MAX_ENTRIES = 2000
const SOURCES: readonly ClaudeSessionAccountSource[] = ['pin', 'project', 'global']

function parseRecord(value: unknown): ClaudeSessionAccountRecord | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const binding = normalizeClaudeAccountBinding(Reflect.get(value, 'binding'))
  const source = SOURCES.find((candidate) => candidate === Reflect.get(value, 'source'))
  const at: unknown = Reflect.get(value, 'at')
  return binding && source ? { binding, source, at: typeof at === 'number' ? at : 0 } : null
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

/** Keep the newest entries; old panes and conversations age out. */
function trim(table: Record<string, ClaudeSessionAccountRecord>): void {
  const keys = Object.keys(table)
  if (keys.length <= MAX_ENTRIES) {
    return
  }
  keys
    .sort((a, b) => table[a].at - table[b].at)
    .slice(0, keys.length - MAX_ENTRIES)
    .forEach((key) => delete table[key])
}

/** Which account each Claude pane and conversation was launched on, kept across app restarts. */
export class ClaudeSessionAccountRecords {
  private data: RecordsFile | null = null

  constructor(
    private readonly file: string,
    private readonly now: () => number = Date.now
  ) {}

  private load(): RecordsFile {
    if (this.data) {
      return this.data
    }
    let parsed: object = {}
    try {
      const json: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      parsed = json && typeof json === 'object' ? json : {}
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        console.warn('[claude-accounts] Could not read session account records:', error)
      }
    }
    this.data = {
      version: 1,
      panes: parseTable(Reflect.get(parsed, 'panes')),
      conversations: parseTable(Reflect.get(parsed, 'conversations')),
      chats: parseTable(Reflect.get(parsed, 'chats'))
    }
    return this.data
  }

  private save(): void {
    const data = this.load()
    trim(data.panes)
    trim(data.conversations)
    trim(data.chats)
    try {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
      writeFileAtomically(this.file, JSON.stringify(data), { mode: 0o600 })
    } catch (error) {
      console.warn('[claude-accounts] Could not save session account records:', error)
    }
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

  recordChat(
    sessionId: string,
    binding: ClaudeAccountBinding,
    source: ClaudeSessionAccountSource
  ): void {
    this.load().chats[sessionId] = { binding, source, at: this.now() }
    this.save()
  }

  recordPane(
    paneKey: string,
    binding: ClaudeAccountBinding,
    source: ClaudeSessionAccountSource,
    sessionId?: string
  ): void {
    const data = this.load()
    const record = { binding, source, at: this.now() }
    data.panes[paneKey] = record
    if (sessionId) {
      data.conversations[sessionId] = record
    }
    this.save()
  }

  /** A global switch moved this pane: it and its conversation now run on the new selection. */
  moveGlobal(paneKey: string, sessionId: string, binding: ClaudeAccountBinding): void {
    const data = this.load()
    const record = { binding, source: 'global' as const, at: this.now() }
    data.panes[paneKey] = record
    data.conversations[sessionId] = record
    this.save()
  }

  /** A hook named the conversation running in a pane: it keeps the pane's account. */
  linkConversations(links: readonly { paneKey: string; sessionId: string }[]): void {
    const data = this.load()
    let changed = false
    for (const { paneKey, sessionId } of links) {
      const pane = data.panes[paneKey]
      const existing = data.conversations[sessionId]
      if (
        pane &&
        (!existing ||
          existing.source !== pane.source ||
          JSON.stringify(existing.binding) !== JSON.stringify(pane.binding))
      ) {
        data.conversations[sessionId] = { ...pane, at: this.now() }
        changed = true
      }
    }
    if (changed) {
      this.save()
    }
  }
}
