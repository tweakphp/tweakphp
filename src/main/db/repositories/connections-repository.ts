import { randomUUID } from 'crypto'
import { db } from '../db_manager'
import { connectionTypes, ConnectionConfig, ConnectionType } from '../../../types/connection.type'
import { getConnectionDisplayName } from '../../../shared/connection-name'

type ConnectionInput = Record<string, any> & {
  id?: string | number | null
  type?: string
  name?: string | null
}

export type StoredConnection = ConnectionConfig & Record<string, any>

export interface ConnectionRow {
  id: string
  type: string
  name: string
  config: string
  tab_id: number | null
  created_at: string
  updated_at: string
}

const isConnectionType = (type: string | undefined): type is ConnectionType =>
  Boolean(type && connectionTypes.includes(type as ConnectionType))

const normalizeConnection = (input: ConnectionInput): StoredConnection => {
  if (!isConnectionType(input.type)) {
    throw new Error(`Unsupported connection type: ${input.type ?? 'undefined'}`)
  }

  const id = input.id === undefined || input.id === null ? randomUUID() : String(input.id)
  const name = input.name?.trim() || getConnectionDisplayName(input) || input.type
  const normalized: ConnectionInput = {
    ...input,
    id,
    type: input.type,
    name,
    tab_id: input.tab_id ?? null,
  }

  if (input.type === 'local') {
    normalized.php = input.php ?? ''
    normalized.path = input.path ?? ''
  }

  if (input.type === 'ssh') {
    normalized.color = input.color ?? ''
    normalized.host = input.host ?? ''
    normalized.port = input.port ?? 22
    normalized.username = input.username ?? ''
    normalized.auth_type = input.auth_type ?? 'password'
    normalized.password = input.password ?? ''
    normalized.privateKey = input.privateKey ?? ''
    normalized.passphrase = input.passphrase ?? ''
    normalized.path = input.path ?? ''
    normalized.php = input.php ?? ''
    normalized.client_path = input.phar_client ?? input.client_path
  }

  if (input.type === 'kubectl') {
    normalized.color = input.color ?? ''
    normalized.context = input.context ?? ''
    normalized.namespace = input.namespace ?? ''
    normalized.pod = input.pod ?? ''
    normalized.path = input.path ?? ''
    normalized.php = input.php ?? ''
    normalized.client_path = input.client_path ?? ''
  }

  if (input.type === 'vapor') {
    normalized.client_path = input.client_path ?? null
    normalized.environment = input.environment ?? null
    normalized.environments = input.environments ?? []
    // Vapor rows are per-project by design: their id IS the tab id. Default
    // the ownership so renderer/import paths never create orphan rows; rows
    // with a non-numeric id (global MCP vapor) stay unassigned.
    const numericId = Number(id)
    if ((normalized.tab_id === null || normalized.tab_id === undefined) && Number.isFinite(numericId)) {
      normalized.tab_id = numericId
    }
  }

  if (input.type === 'docker') {
    normalized.working_directory = input.working_directory ?? input.path ?? ''
    normalized.container_id = input.container_id ?? ''
    normalized.container_name = input.container_name ?? name
    normalized.php_version = input.php_version ?? ''
    normalized.php_path = input.php_path ?? input.php ?? ''
    normalized.client_path = input.client_path ?? ''
    normalized.ssh_id = input.ssh_id ?? null
  }

  return normalized as StoredConnection
}

const deserializeConnection = (row: ConnectionRow): StoredConnection | undefined => {
  try {
    const config = JSON.parse(row.config) as ConnectionInput
    return normalizeConnection({ ...config, id: row.id, type: row.type, name: row.name, tab_id: row.tab_id })
  } catch (error) {
    console.error(`Failed to parse connection config for ID ${row.id}:`, error)
    return undefined
  }
}

export class ConnectionsRepository {
  getAllConnections(): Readonly<StoredConnection>[] {
    const stmt = db.prepare(`
      SELECT id, type, name, config, tab_id, created_at, updated_at
      FROM connections
      ORDER BY updated_at DESC
    `)
    const rows = stmt.all() as ConnectionRow[]

    return rows.flatMap(row => {
      const connection = deserializeConnection(row)
      return connection ? [connection] : []
    })
  }

  getConnectionsForTab(tabId: number): Readonly<StoredConnection>[] {
    const stmt = db.prepare(`
      SELECT id, type, name, config, tab_id, created_at, updated_at
      FROM connections
      WHERE tab_id = ?
      ORDER BY updated_at DESC
    `)
    const rows = stmt.all(String(tabId)) as ConnectionRow[]

    return rows.flatMap(row => {
      const connection = deserializeConnection(row)
      return connection ? [connection] : []
    })
  }

  getConnection(id: string | number): Readonly<StoredConnection> | undefined {
    const stmt = db.prepare(`
      SELECT id, type, name, config, tab_id, created_at, updated_at
      FROM connections
      WHERE id = ?
    `)
    const row = stmt.get(String(id)) as ConnectionRow | undefined
    return row ? deserializeConnection(row) : undefined
  }

  saveConnection(connection: ConnectionInput): Readonly<StoredConnection> {
    const normalized = normalizeConnection(connection)
    const now = new Date().toISOString()
    const { id, type, name, tab_id, ...config } = normalized

    const stmt = db.prepare(`
      INSERT INTO connections (id, type, name, config, tab_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        type = excluded.type,
        name = excluded.name,
        config = excluded.config,
        tab_id = excluded.tab_id,
        updated_at = excluded.updated_at
    `)

    stmt.run(id, type, name, JSON.stringify(config), tab_id ?? null, now, now)
    return normalized
  }

  deleteConnection(id: string | number): boolean {
    const transaction = db.transaction((): boolean => {
      // SQLite foreign keys are not enforced by default: clear tab references manually
      db.prepare(`UPDATE tabs SET connection_id = NULL WHERE connection_id = ?`).run(String(id))
      const result = db.prepare(`DELETE FROM connections WHERE id = ?`).run(String(id))
      return result.changes > 0
    })

    return transaction()
  }
}
