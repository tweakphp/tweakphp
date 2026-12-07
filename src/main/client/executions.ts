import { ChildProcess, execFile } from 'child_process'
import { Client } from './client.interface'

interface RunningExecution {
  tabId: number
  client: Client
  runId?: string
  pid?: number
  child?: ChildProcess
  stopped: boolean
  stopAttempt?: Promise<void>
}

export interface StopCallbacks {
  /** called when the process survived even the SIGKILL: it is unkillable (D-state) */
  onNotTerminable?: () => void | Promise<void>
}

const running = new Map<number, RunningExecution>()

const SIGKILL_GRACE_MS = 2_000
// Gate 3: wait for the remote kill to take effect before escalating
const STOP_ESCALATION_MS = 5_000

export const registerExecution = (tabId: number, client: Client, runId?: string): void => {
  running.set(tabId, { tabId, client, runId, stopped: false })
}

export const unregisterExecution = (tabId: number, client?: Client): void => {
  if (!client || running.get(tabId)?.client === client) {
    running.delete(tabId)
  }
}

export const getExecution = (tabId: number): RunningExecution | undefined => {
  return running.get(tabId)
}

export const isExecutionStopped = (tabId: number): boolean => {
  return running.get(tabId)?.stopped ?? false
}

export const setExecutionPid = (tabId: number, pid: number, client?: Client): void => {
  const execution = running.get(tabId)
  if (!execution || (client && execution.client !== client)) {
    return
  }
  execution.pid = pid
  if (execution.stopped) {
    // stop was requested before the pid was reported: kill with it now
    execution.stopAttempt = Promise.resolve(execution.client.stop?.(pid, 'TERM')).catch((error: unknown) => {
      console.error('Failed to stop remote execution', error)
    })
  }
}

export const setExecutionChild = (tabId: number, child: ChildProcess, client?: Client): void => {
  const execution = running.get(tabId)
  if (!execution || (client && execution.client !== client)) {
    return
  }
  execution.child = child
  if (execution.stopped && !execution.client.preserveTransportOnStop?.()) {
    killChild(child)
  }
}

// Gate 1: a transport handle that already exited means the remote process is
// gone: never send a kill, the pid may already have been reused.
const remoteHandleAlive = (execution: RunningExecution): boolean => {
  if (execution.child) {
    return execution.child.exitCode === null && execution.child.signalCode === null
  }
  // transports without a local handle (ssh streams): let the client report
  return execution.client.isRunning?.() ?? true
}

export const stopExecution = async (tabId: number, callbacks: StopCallbacks = {}): Promise<boolean> => {
  const execution = running.get(tabId)
  if (!execution || execution.stopped) {
    return false
  }
  execution.stopped = true

  const preserveTransport = execution.client.preserveTransportOnStop?.() ?? false
  if (remoteHandleAlive(execution) && (!preserveTransport || execution.pid)) {
    try {
      execution.stopAttempt = Promise.resolve(execution.client.stop?.(execution.pid, 'TERM'))
      await execution.stopAttempt
    } catch (error) {
      console.error('Failed to stop remote execution', error)
    }
  }

  if (!preserveTransport) killChild(execution.child)
  scheduleEscalation(tabId, execution, callbacks)

  return true
}

const scheduleEscalation = (tabId: number, execution: RunningExecution, callbacks: StopCallbacks): void => {
  const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
    if (running.get(tabId) !== execution) return
    if (!remoteHandleAlive(execution)) return

    // still alive after SIGTERM: escalate to the identity-checked SIGKILL
    if (execution.pid || !execution.client.preserveTransportOnStop?.())
      void Promise.resolve(execution.client.stop?.(execution.pid, 'KILL')).catch((error: unknown) => {
        console.error('Failed to force-stop remote execution', error)
      })
    if (!execution.client.preserveTransportOnStop?.()) killChild(execution.child)

    const finalTimer: ReturnType<typeof setTimeout> = setTimeout(() => {
      if (running.get(tabId) !== execution) return
      if (!remoteHandleAlive(execution)) return

      void Promise.resolve(callbacks.onNotTerminable?.()).finally(() => {
        void Promise.resolve(execution.client.stop?.()).catch(() => {})
        killChild(execution.child)
      })
    }, STOP_ESCALATION_MS)
    ;(finalTimer as any).unref?.()
  }, STOP_ESCALATION_MS)
  ;(timer as any).unref?.()
}

const killChild = (child?: ChildProcess): void => {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return
  }
  try {
    if (process.platform === 'win32') {
      if (child.pid) {
        execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], () => {})
      }
      return
    }
    child.kill('SIGTERM')
    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL')
      }
    }, SIGKILL_GRACE_MS)
    ;(timer as any).unref?.()
  } catch {}
}
