import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openRemoteProjectTab } from './remote-project'

const { push } = vi.hoisted(() => ({ push: vi.fn(async () => {}) }))
vi.mock('../router', () => ({ default: { push } }))

describe('openRemoteProjectTab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('persists connection and tab in FK-safe order and clones when owned by another active tab', async () => {
    const events: string[] = []
    const store = {
      upsertConnection: vi.fn(async (conn: any) => {
        events.push(`upsert:${conn.id}:tab=${conn.tab_id}`)
      }),
    }
    const connectionsStore = {
      reload: vi.fn(async () => {
        events.push('reload')
        return []
      }),
    }
    const tabsStore = {
      addTab: vi.fn((data: any) => {
        events.push(`addTab:${data.connectionId}`)
        return { id: 999, ...data } as any
      }),
      findTab: vi.fn((id?: number | null) => (id === 100 ? ({ id: 100 } as any) : null)),
      persistTabs: vi.fn(async () => {
        events.push('persistTabs')
      }),
    }

    const tab = await openRemoteProjectTab({
      connection: { id: 42, type: 'docker', tab_id: 100, container_name: 'sail' },
      name: 'sail',
      execution: 'docker',
      store,
      tabsStore,
      connectionsStore,
    })

    expect(tab.id).toBe(999)
    expect(tab.connectionId).not.toBe('42')
    const clonedId = tab.connectionId
    expect(events).toEqual([
      `upsert:${clonedId}:tab=null`,
      'reload',
      `addTab:${clonedId}`,
      'persistTabs',
      `upsert:${clonedId}:tab=999`,
      'reload',
    ])
    expect(push).toHaveBeenCalledWith({ name: 'code', params: { id: 999 } })
  })
})
