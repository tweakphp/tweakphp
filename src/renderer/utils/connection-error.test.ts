import { describe, expect, it } from 'vitest'
import { formatConnectionError } from './connection-error'

describe('formatConnectionError', () => {
  it('formats Docker daemon pipe/socket connection errors with technical details', () => {
    const raw =
      'Error: failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct and if the daemon is running: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.'

    const formatted = formatConnectionError(new Error(raw))

    expect(formatted.message).toBe(
      'Could not connect to Docker. Make sure the Docker daemon is running and accessible.'
    )
    expect(formatted.details).toContain('npipe:////./pipe/dockerDesktopLinuxEngine')
    expect(formatted.details?.startsWith('Error:')).toBe(false)
  })

  it('strips repeated Error prefixes and klog noise from kubectl connection errors', () => {
    const raw = [
      'Error: Error: E1206 18:25:07.240221   31252 memcache.go:265] "Unhandled Error" err="couldn\'t get current server API group list: Get \\"https://127.0.0.1:64438/api?timeout=32s\\": dial tcp 127.0.0.1:64438: connectex: No connection could be made because the target machine actively refused it."',
      'E1206 18:25:07.267666   31252 memcache.go:265] "Unhandled Error" err="couldn\'t get current server API group list: Get \\"https://127.0.0.1:64438/api?timeout=32s\\": dial tcp 127.0.0.1:64438: connectex: No connection could be made because the target machine actively refused it."',
      'Unable to connect to the server: dial tcp 127.0.0.1:64438: connectex: No connection could be made because the target machine actively refused it.',
    ].join('\n')

    const formatted = formatConnectionError(raw)

    expect(formatted.message).toBe(
      'Could not connect to the Kubernetes cluster (127.0.0.1:64438). Make sure the cluster is running and the selected context is reachable.'
    )
    expect(formatted.details).toContain('Unable to connect to the server')
    expect(formatted.details?.startsWith('Error:')).toBe(false)
  })

  it('keeps short single-line validation messages without details', () => {
    const formatted = formatConnectionError('Select a container first.')

    expect(formatted).toEqual({
      message: 'Select a container first.',
      details: undefined,
    })
  })
})
