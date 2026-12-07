export const getSSHConnectionDisplayName = (connection: {
  name?: string | null
  username?: string | null
  host?: string | null
}): string => {
  const trimmed = connection.name?.trim()
  if (trimmed) return trimmed

  const host = connection.host?.trim()
  const username = connection.username?.trim()
  if (host) {
    return username ? `${username}@${host}` : host
  }

  return 'SSH'
}

export const getKubectlConnectionDisplayName = (connection: {
  name?: string | null
  context?: string | null
  namespace?: string | null
  pod?: string | null
}): string => {
  const trimmed = connection.name?.trim()
  if (trimmed) return trimmed

  const context = connection.context?.trim()
  const namespace = connection.namespace?.trim()
  if (context && namespace) return `${context} / ${namespace}`
  if (context) return context
  if (connection.pod?.trim()) return connection.pod.trim()

  return 'Kubernetes'
}

export const getDockerConnectionDisplayName = (connection: {
  name?: string | null
  container_name?: string | null
}): string => {
  return connection.name?.trim() || connection.container_name?.trim() || 'Docker'
}

export const getConnectionDisplayName = (connection: any): string => {
  if (!connection) return ''

  switch (connection.type) {
    case 'ssh':
      return getSSHConnectionDisplayName(connection)
    case 'kubectl':
      return getKubectlConnectionDisplayName(connection)
    case 'docker':
      return getDockerConnectionDisplayName(connection)
    default:
      return connection.name?.trim() || String(connection.type || '')
  }
}
