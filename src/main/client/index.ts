import { ipcMain, Notification } from 'electron'
import { LocalClient } from './local'
import { SSHClient } from './ssh'
import { Client } from './client.interface'
import { VaporClient } from './vapor'
import DockerClient from './docker'
import KubectlClient from './kubectl'
import { parseTweakPhpError } from '../../shared/tweakphp-error'
import {
  getExecution,
  isExecutionStopped,
  registerExecution,
  setExecutionChild,
  setExecutionPid,
  stopExecution,
  unregisterExecution,
} from './executions'

const STOPPED_MESSAGE = 'Execution stopped by user'
const REMOTE_STOP_UNCONFIRMED_MESSAGE = 'Stop requested; remote process termination could not be confirmed'
const NOT_TERMINABLE_MESSAGE = 'Could not confirm that execution stopped'
import { completePhpStatement } from './complete-php-statement'

export const stopStatusMessage = async (client: Client, pid?: number): Promise<string> => {
  if (!client.preserveTransportOnStop?.()) return STOPPED_MESSAGE
  if (!pid || !client.checkProcess) return REMOTE_STOP_UNCONFIRMED_MESSAGE
  try {
    const status = await client.checkProcess(pid)
    if (status === 'stopped') return STOPPED_MESSAGE
    if (status === 'running') return 'Execution could not be stopped; the remote process is still running'
  } catch {}
  return REMOTE_STOP_UNCONFIRMED_MESSAGE
}

export const init = async () => {
  ipcMain.on('client.connect', connect)
  ipcMain.on('client.execute', execute)
  ipcMain.on('client.execute.stop', stop)
  ipcMain.on('client.action', action)
  ipcMain.on('client.info', info)
}

const connect = async (event: Electron.IpcMainEvent, payload: any) => {
  const client = getClient(payload)
  try {
    await client.connect()
    if (payload.data?.setup) {
      await client.setup()
    }
    event.reply('client.connect.reply', {
      connected: true,
      connection: client.getConnection(),
      data: payload.data,
    })
  } catch (error: any) {
    event.reply('client.connect.reply', {
      connected: false,
      connection: client.getConnection(),
      data: payload.data,
      error,
    })
    new Notification({
      title: 'Error',
      body: error.message ?? error,
    }).show()
  } finally {
    client.disconnect()
  }
}

const stop = async (event: Electron.IpcMainEvent, payload: any) => {
  if (!payload || typeof payload.tabId !== 'number') {
    return
  }
  const current = getExecution(payload.tabId)
  if (current && current.runId !== payload.runId) return
  const run = payload.runId === undefined ? {} : { runId: payload.runId }
  const stopped = await stopExecution(payload.tabId, {
    onNotTerminable: async () => {
      await current?.stopAttempt?.catch(() => {})
      const message = current ? await stopStatusMessage(current.client, current.pid) : NOT_TERMINABLE_MESSAGE
      event.reply('client.execute.stream', {
        tabId: payload.tabId,
        ...run,
        event: { type: 'status', data: message },
      })
      event.reply('client.execute.reply', { tabId: payload.tabId, ...run, streamingDone: true })
    },
  })
  if (!stopped && !getExecution(payload.tabId)) {
    // nothing running for this tab: let the renderer reset its executing state
    event.reply('client.execute.reply', { tabId: payload.tabId, ...run, streamingDone: true })
  }
}

const execute = async (event: Electron.IpcMainEvent, payload: any) => {
  const client = getClient(payload)
  const tabId = payload.tabId
  const run = payload.runId === undefined ? {} : { runId: payload.runId }

  const hasTabId = typeof tabId === 'number'
  if (hasTabId) {
    registerExecution(tabId, client, payload.runId)
  }

  const stoppedReply = async () => {
    const execution = getExecution(tabId)
    if (execution?.client === client) await execution.stopAttempt?.catch(() => {})
    const message = await stopStatusMessage(
      client,
      getExecution(tabId)?.client === client ? getExecution(tabId)?.pid : undefined
    )
    event.reply('client.execute.stream', {
      tabId,
      ...run,
      event: {
        type: 'status',
        data: message,
      },
    })
    event.reply('client.execute.reply', { tabId, ...run, streamingDone: true })
  }

  try {
    await client.connect()

    if (hasTabId && getExecution(tabId)?.client !== client) return

    if (hasTabId && getExecution(tabId)?.client === client && isExecutionStopped(tabId)) {
      await stoppedReply()
      return
    }

    const code = completePhpStatement(payload.code)

    // payload.streaming is display-only now: the transport always streams when supported
    if (typeof client.executeStreaming === 'function') {
      event.reply('client.execute.stream', {
        tabId,
        ...run,
        event: { type: 'started' },
      })

      await client.executeStreaming(
        code,
        payload.loader,
        (streamEvent: any) => {
          if (
            streamEvent &&
            typeof streamEvent === 'object' &&
            streamEvent.type === 'started' &&
            typeof streamEvent.pid === 'number' &&
            (!client.preserveTransportOnStop?.() || streamEvent.run_token === client.executionToken)
          ) {
            setExecutionPid(tabId, streamEvent.pid, client)
          }
          event.reply('client.execute.stream', {
            tabId,
            ...run,
            event: streamEvent,
          })
        },
        (child: any) => {
          if (hasTabId) {
            setExecutionChild(tabId, child, client)
          }
        },
        () => hasTabId && (getExecution(tabId)?.client !== client || isExecutionStopped(tabId))
      )

      if (hasTabId && getExecution(tabId)?.client === client && isExecutionStopped(tabId)) {
        await stoppedReply()
        return
      }

      event.reply('client.execute.reply', { tabId, ...run, streamingDone: true })
      return
    }

    let result = await client.execute(code, payload.loader)
    result = result.trim()
    let output: any = null

    if (result.includes('TWEAKPHP_RESULT:')) {
      let outputStr = result.split('TWEAKPHP_RESULT:')[1]?.trim()
      if (outputStr !== undefined) {
        try {
          output = JSON.parse(outputStr)
        } catch (error: any) {
          output = outputStr
        }
      }
    } else if (result.includes('TWEAKPHP_ERROR:')) {
      output = {
        output: [parseTweakPhpError(result)],
      }
    }

    event.reply('client.execute.reply', { tabId, ...run, output: output ?? result })
  } catch (error: any) {
    if (hasTabId && getExecution(tabId)?.client === client && isExecutionStopped(tabId)) {
      await stoppedReply()
      return
    }
    event.reply('client.execute.reply', { tabId, ...run, error })
  } finally {
    if (hasTabId) {
      unregisterExecution(tabId, client)
    }
    client.disconnect()
  }
}

const action = async (event: Electron.IpcMainEvent, payload: any) => {
  const client = getClient(payload)
  try {
    await client.connect()
    const result = await client.action(payload.type, payload.data)
    event.reply('client.action.reply', {
      type: payload.type,
      result,
    })
  } catch (error: any) {
    event.reply('client.action.reply', {
      type: payload.type,
      error,
    })
  } finally {
    client.disconnect()
  }
}

const info = async (event: Electron.IpcMainEvent, data: any) => {
  const client = getClient(data)
  try {
    await client.connect()
    const result = await client.info(data.loader)
    event.reply('client.info.reply', result)
  } catch (error: any) {
    console.error('Failed to retrieve client info:', error instanceof Error ? error.message : error)
  } finally {
    client.disconnect()
  }
}

const getClient = (data: any): Client => {
  if (!data.connection) {
    throw new Error('Connection is required')
  }

  if (data.connection.type === 'local') {
    return new LocalClient(data.connection)
  }

  if (data.connection.type === 'docker') {
    return new DockerClient(data.connection)
  }

  if (data.connection.type === 'vapor') {
    return new VaporClient(data.connection)
  }

  if (data.connection.type === 'ssh') {
    return new SSHClient(data.connection)
  }

  if (data.connection.type === 'kubectl') {
    return new KubectlClient(data.connection)
  }

  throw new Error('Type not supported')
}
