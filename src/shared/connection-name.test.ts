import { describe, expect, it } from 'vitest'
import {
  getConnectionDisplayName,
  getDockerConnectionDisplayName,
  getKubectlConnectionDisplayName,
  getSSHConnectionDisplayName,
} from './connection-name'

describe('connection-name helpers', () => {
  it('uses explicit trimmed name when present', () => {
    expect(getSSHConnectionDisplayName({ name: '  prod  ', username: 'root', host: '1.2.3.4' })).toBe('prod')
    expect(getKubectlConnectionDisplayName({ name: 'cluster-a', context: 'ctx', namespace: 'ns' })).toBe('cluster-a')
    expect(getDockerConnectionDisplayName({ name: 'app', container_name: 'php-fpm' })).toBe('app')
  })

  it('falls back to username@host or host for SSH when name is empty', () => {
    expect(getSSHConnectionDisplayName({ name: '', username: 'deploy', host: 'example.com' })).toBe(
      'deploy@example.com'
    )
    expect(getSSHConnectionDisplayName({ name: '   ', username: '', host: '10.0.0.5' })).toBe('10.0.0.5')
    expect(getSSHConnectionDisplayName({ name: '' })).toBe('SSH')
  })

  it('falls back to context/namespace or pod for Kubernetes when name is empty', () => {
    expect(getKubectlConnectionDisplayName({ name: '', context: 'minikube', namespace: 'default' })).toBe(
      'minikube / default'
    )
    expect(getKubectlConnectionDisplayName({ name: '', context: 'docker-desktop', namespace: '' })).toBe(
      'docker-desktop'
    )
    expect(getKubectlConnectionDisplayName({ name: '', pod: 'web-0' })).toBe('web-0')
    expect(getKubectlConnectionDisplayName({ name: '' })).toBe('Kubernetes')
  })

  it('dispatches by connection type in getConnectionDisplayName', () => {
    expect(getConnectionDisplayName({ type: 'ssh', name: '', username: 'root', host: 'srv' })).toBe('root@srv')
    expect(getConnectionDisplayName({ type: 'docker', name: '', container_name: 'sail-app' })).toBe('sail-app')
    expect(getConnectionDisplayName(undefined)).toBe('')
  })
})
