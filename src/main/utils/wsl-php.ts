import { exec } from 'child_process'

const COMMON_WSL_PHP_LOCATIONS = [
  '~/.local/share/lerd/bin/php',
  '~/.config/herd-lite/bin/php',
  '~/.local/share/mise/shims/php',
  '~/.asdf/shims/php',
  '/home/linuxbrew/.linuxbrew/bin/php',
  '/usr/local/bin/php',
  '/usr/bin/php',
]

const WSL_PROBE_TIMEOUT_MS = 1500

const parseWslPaths = (raw: unknown): string[] => {
  if (typeof raw !== 'string' || !raw.trim()) {
    return []
  }

  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.startsWith('/') && !line.includes('not found'))
}

const runWslProbe = (command: string): Promise<string[]> => {
  return new Promise(resolve => {
    exec(
      command,
      {
        encoding: 'utf8',
        timeout: WSL_PROBE_TIMEOUT_MS,
        windowsHide: true,
      },
      (error, out) => resolve(error ? [] : parseWslPaths(out))
    )
  })
}

/**
 * Discovers PHP executables inside a WSL distro, checking standard PATH first
 * and falling back to common user-space managers (Lerd, Herd Lite, mise, asdf,
 * Linuxbrew) and interactive login shells.
 */
export const detectWslPhpPathsInDistro = async (distro: string): Promise<string[]> => {
  const paths = new Set<string>()

  for (const p of await runWslProbe(`wsl -d ${distro} which php`)) {
    paths.add(p)
  }

  const locations = COMMON_WSL_PHP_LOCATIONS.join(' ')
  for (const p of await runWslProbe(
    `wsl -d ${distro} --exec sh -c "for p in ${locations}; do test -x \\"$p\\" && echo \\"$p\\"; done; true"`
  )) {
    paths.add(p)
  }

  if (paths.size === 0) {
    for (const p of await runWslProbe(
      `wsl -d ${distro} --exec sh -c "\${SHELL:-sh} -ic 'command -v php' 2>/dev/null; true"`
    )) {
      paths.add(p)
    }
  }

  return Array.from(paths)
}

export const wslPhpCommand = (php: string): string[] =>
  php !== 'php'
    ? [php]
    : [
        'sh',
        '-c',
        `p=$(command -v php); if [ -z "$p" ]; then for f in ${COMMON_WSL_PHP_LOCATIONS.join(' ')}; do if [ -x "$f" ]; then p=$f; break; fi; done; fi; if [ -z "$p" ]; then p=$(\${SHELL:-sh} -ic 'command -v php' 2>/dev/null); fi; exec "\${p:-php}" "$@"`,
        'tweakphp',
      ]
