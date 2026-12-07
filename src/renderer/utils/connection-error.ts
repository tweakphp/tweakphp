export interface FormattedConnectionError {
  message: string
  details?: string
}

const KLOG_LINE_RE = /^[EWIF]\d{4}\s+\d{2}:\d{2}:\d{2}\.\d+\s+\d+\s+[^\]]+\]\s*/

const extractRawErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message || String(error)
  }
  if (error && typeof error === 'object' && 'message' in error && typeof (error as any).message === 'string') {
    return (error as any).message
  }
  if (typeof error === 'string') {
    return error
  }
  return String(error ?? '')
}

const stripErrorPrefixes = (text: string): string => {
  return text.replace(/^(?:\s*Error:\s*)+/i, '').trim()
}

export const formatConnectionError = (error: unknown): FormattedConnectionError => {
  const cleaned = stripErrorPrefixes(extractRawErrorMessage(error).replace(/\r\n/g, '\n'))
  if (!cleaned) {
    return { message: '' }
  }

  const lines = cleaned
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)

  const nonKlogLines = lines.filter(line => !KLOG_LINE_RE.test(line))
  const primary = nonKlogLines.length > 0 ? stripErrorPrefixes(nonKlogLines[nonKlogLines.length - 1]) : cleaned

  if (
    /failed to connect to the docker API|Cannot connect to the Docker daemon|Is the docker daemon running|dockerDesktopLinuxEngine|\/var\/run\/docker\.sock/i.test(
      cleaned
    )
  ) {
    return {
      message: 'Could not connect to Docker. Make sure the Docker daemon is running and accessible.',
      details: cleaned,
    }
  }

  if (/spawn docker ENOENT|command not found.*docker|'docker' is not recognized/i.test(cleaned)) {
    return {
      message: 'Docker CLI was not found. Make sure Docker is installed and available in your PATH.',
      details: cleaned,
    }
  }

  if (
    /Unable to connect to the server|couldn't get current server API group list|connectex: No connection could be made|connection refused/i.test(
      cleaned
    )
  ) {
    const addressMatch = primary.match(/dial tcp\s+([^:\s]+:\d+)/i) || cleaned.match(/dial tcp\s+([^:\s]+:\d+)/i)
    const target = addressMatch ? ` (${addressMatch[1]})` : ''
    return {
      message: `Could not connect to the Kubernetes cluster${target}. Make sure the cluster is running and the selected context is reachable.`,
      details: cleaned,
    }
  }

  if (/spawn kubectl ENOENT|command not found.*kubectl|'kubectl' is not recognized/i.test(cleaned)) {
    return {
      message: 'kubectl CLI was not found. Make sure kubectl is installed and available in your PATH.',
      details: cleaned,
    }
  }

  if (nonKlogLines.length > 1 || lines.length > 1) {
    const firstLine = stripErrorPrefixes(nonKlogLines[0] ?? lines[0])
    return {
      message: firstLine,
      details: cleaned !== firstLine ? cleaned : undefined,
    }
  }

  return {
    message: primary,
    details: cleaned !== primary ? cleaned : undefined,
  }
}
