import router from '../router'
import { Tab } from '../../types/tab.type'

interface ConnectionLike {
  id: number
  type: string
  tab_id?: number | null
  [key: string]: any
}

interface ConnectionStoreLike<T extends ConnectionLike> {
  upsertConnection: (config: T) => Promise<void>
}

interface TabsStoreLike {
  addTab: (data: {
    id?: number | null
    type: string
    path?: string
    name?: string
    execution?: string
    connectionId?: string | null
    folderId?: number | null
  }) => Tab
  findTab: (id?: number | null) => Tab | null
  persistTabs: () => Promise<unknown>
}

interface ConnectionsStoreLike {
  reload: () => Promise<any[]>
}

/**
 * Persists a remote-only project tab and its atomic connection in FK-safe order:
 * 1) ensure the connection row exists with tab_id=null so saveAllTabs keeps connection_id,
 * 2) clone the connection if it already belongs to another active project,
 * 3) persist the new tab so the tabs row exists before binding connection.tab_id,
 * 4) bind connection.tab_id = tab.id and reload connectionsStore before navigating.
 */
export async function openRemoteProjectTab<T extends ConnectionLike>(options: {
  connection: T
  name: string
  execution: 'docker' | 'ssh' | 'kubectl'
  store: ConnectionStoreLike<T>
  tabsStore: TabsStoreLike
  connectionsStore: ConnectionsStoreLike
  sanitize?: (connection: T) => T
}): Promise<Tab> {
  const sanitize = options.sanitize ?? ((conn: T) => ({ ...conn }))
  const ownedByOtherActiveTab =
    options.connection.tab_id != null && Boolean(options.tabsStore.findTab(options.connection.tab_id))

  const baseConnection = sanitize({
    ...options.connection,
    id: ownedByOtherActiveTab ? Date.now() : options.connection.id,
    tab_id: null,
  })

  await options.store.upsertConnection(baseConnection)
  await options.connectionsStore.reload()

  const tab = options.tabsStore.addTab({
    type: 'code',
    name: options.name,
    execution: options.execution,
    connectionId: String(baseConnection.id),
  })
  await options.tabsStore.persistTabs()

  const boundConnection = sanitize({
    ...baseConnection,
    tab_id: tab.id,
  })
  await options.store.upsertConnection(boundConnection)
  await options.connectionsStore.reload()

  await router.push({ name: 'code', params: { id: tab.id } })
  return tab
}
