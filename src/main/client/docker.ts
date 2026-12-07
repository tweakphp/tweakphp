import { execFile, spawn, ChildProcess } from 'child_process'
import { ConnectionConfig } from '../../types/docker.type'
import { SSH } from '../utils/ssh'
import { BaseClient } from './client.base'
import { app } from 'electron'
import path from 'path'
import { createHash, randomBytes } from 'crypto'
import { readFileSync } from 'fs'
import { base64Encode } from '../utils/base64-encode'
import { createStreamOutputParser } from './stream-output'
import { buildPosixCommand } from '../utils/shell'
import { buildPosixStopScript, parseProcessStatus, processStatusPhp, StopSignal } from '../utils/stop-command'
import { getSettings } from '../settings'
import { STOP_TIMEOUT_MS } from '../utils/timeouts'

const dockerPathCache: Record<string, string> = {}
const DOCKER_SETUP_TIMEOUT = 30_000

const getExecutionTimeout = () => getSettings().dockerKubectlExecutionTimeoutSeconds * 1000

const getQueryLogArg = () => {
  const { queryLog, outputMode } = getSettings()
  return `--query-log=${queryLog === true && (outputMode === 'stacked' || outputMode === 'full')}`
}

const cleanParam = (val?: any): string | undefined => {
  if (typeof val === 'string' && val.trim() !== '' && val !== 'undefined' && val !== 'null') {
    return val.trim()
  }
  return undefined
}

export default class DockerClient extends BaseClient {
  private ssh: SSH | undefined

  constructor(public connection: ConnectionConfig) {
    super(connection)
    this.ssh = connection.ssh ? new SSH(connection.ssh) : undefined
  }

  async connect(): Promise<void> {
    if (this.ssh) {
      await this.ssh.connect()
    }
  }

  async setup(): Promise<void> {
    if (cleanParam(this.connection.container_name)) {
      this.connection.php_version = await this.getPHPVersion()
      this.connection.php_path = await this.getPHPPath()
      this.connection.client_path = await this.getClientPath()
    }
  }

  private async ensureConnectionConfig(): Promise<void> {
    const containerName = cleanParam(this.connection.container_name)
    if (!containerName) {
      throw new Error('Container is not selected')
    }

    if (!cleanParam(this.connection.php_path) && !cleanParam(this.connection.php)) {
      try {
        this.connection.php_path = await this.getPHPPath()
      } catch {
        // Fallback default handled in info()/execute()
      }
    }

    if (!cleanParam(this.connection.client_path)) {
      try {
        this.connection.client_path = await this.getClientPath()
      } catch {
        // Fallback default handled in info()/execute()
      }
    }
  }

  private getContainerExecArgs(containerName: string, ...commandArgs: string[]): string[] {
    const user = cleanParam(this.connection.user)
    return ['exec', ...(user ? ['-u', user] : []), containerName, ...commandArgs]
  }

  async execute(code: string, loader?: string, projectPath?: string): Promise<string> {
    try {
      await this.ensureConnectionConfig()

      const containerName = cleanParam(this.connection.container_name)!
      const phpPathVal = cleanParam(this.connection.php_path) || cleanParam(this.connection.php) || 'php'
      const workingDirVal =
        cleanParam(projectPath) ||
        cleanParam(this.connection.working_directory) ||
        cleanParam(this.connection.path) ||
        '/var/www/html'
      const clientPathVal = cleanParam(this.connection.client_path) || '/tmp/client.phar'

      const args = this.getContainerExecArgs(
        containerName,
        phpPathVal,
        clientPathVal,
        workingDirVal,
        'execute',
        base64Encode(code)
      )
      if (loader) {
        args.push(`--loader=${base64Encode(loader)}`)
      }
      args.push(getQueryLogArg())

      if (this.ssh) {
        return await this.ssh.exec(buildPosixCommand(await this.getDockerPath(), args), getExecutionTimeout())
      }

      return await this.runLocalDocker(args, getExecutionTimeout())
    } catch (error: unknown) {
      throw new Error(parseDockerErrorMessage(error))
    }
  }

  private async provisionStreamingClient(): Promise<void> {
    const container = cleanParam(this.connection.container_name)
    if (!container) throw new Error('Container is not selected')
    const version = (this.connection.php_version || (await this.getPHPVersion())).match(/^\d+\.\d+/)?.[0]
    if (!version) throw new Error('PHP version not found')
    const localPath = app.isPackaged
      ? path.join(process.resourcesPath, `public/client-${version}.phar`)
      : path.join(__dirname, `../public/client-${version}.phar`)
    const hash = createHash('sha256').update(readFileSync(localPath)).digest('hex')
    const target = `/tmp/tweakphp-client-${version}-${hash}.phar`
    const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`
    const hostTemporary = `/tmp/tweakphp-upload-${randomBytes(16).toString('hex')}.phar`
    const php = cleanParam(this.connection.php_path) || cleanParam(this.connection.php) || 'php'
    const check = (file: string) =>
      this.getContainerExecArgs(
        container,
        php,
        '-r',
        '$f=$argv[1]; echo is_file($f) ? hash_file("sha256", $f) : "";',
        file
      )
    const docker = async (args: string[]) =>
      this.ssh
        ? this.ssh.exec(buildPosixCommand(await this.getDockerPath(), args), DOCKER_SETUP_TIMEOUT)
        : this.runLocalDocker(args, DOCKER_SETUP_TIMEOUT)
    if ((await docker(check(target))).trim() !== hash) {
      try {
        if (this.ssh) await this.ssh.uploadFile(localPath, hostTemporary)
        await docker(['cp', this.ssh ? hostTemporary : localPath, `${container}:${temporary}`])
        if ((await docker(check(temporary))).trim() !== hash) throw new Error('Client checksum mismatch')
        await docker(['exec', '-u', '0', container, 'mv', '-f', temporary, target])
      } finally {
        if (this.ssh) await this.ssh.exec(buildPosixCommand('rm', ['-f', hostTemporary])).catch(() => {})
        await docker(['exec', '-u', '0', container, 'rm', '-f', temporary]).catch(() => {})
      }
    }
    this.connection.client_path = target
  }

  async executeStreaming(
    code: string,
    loader?: string,
    onEvent?: (event: any) => void,
    onChild?: (child: ChildProcess) => void,
    isCancelled?: () => boolean
  ): Promise<void> {
    try {
      await this.ensureConnectionConfig()
      await this.provisionStreamingClient()
      if (isCancelled?.()) return

      const containerName = cleanParam(this.connection.container_name)!
      const phpPathVal = cleanParam(this.connection.php_path) || cleanParam(this.connection.php) || 'php'
      const workingDirVal =
        cleanParam(this.connection.working_directory) || cleanParam(this.connection.path) || '/var/www/html'
      const clientPathVal = cleanParam(this.connection.client_path) || '/tmp/client.phar'
      const args = this.getContainerExecArgs(
        containerName,
        phpPathVal,
        clientPathVal,
        workingDirVal,
        'execute-stream',
        base64Encode(code)
      )
      if (loader) {
        args.push(`--loader=${base64Encode(loader)}`)
      }
      args.push(getQueryLogArg())

      args.push(`--tweakphp-run=${this.executionToken}`)
      const parser = createStreamOutputParser(onEvent)
      if (this.ssh) {
        await this.ssh.execStream(
          buildPosixCommand(await this.getDockerPath(), args),
          chunk => {
            parser.push(chunk)
          },
          getExecutionTimeout()
        )
      } else {
        await this.runLocalDockerStream(
          args,
          getExecutionTimeout(),
          chunk => {
            parser.push(chunk)
          },
          () => parser.hasStreamOutput(),
          onChild
        )
      }
      parser.finish()
    } catch (error: unknown) {
      throw new Error(parseDockerErrorMessage(error))
    }
  }

  preserveTransportOnStop(): boolean {
    return true
  }

  async checkProcess(pid: number) {
    const container = cleanParam(this.connection.container_name)
    if (!container) return 'unknown' as const
    const php = cleanParam(this.connection.php_path) || cleanParam(this.connection.php) || 'php'
    const args = this.getContainerExecArgs(container, php, '-r', processStatusPhp(pid, this.executionToken))
    const result = this.ssh
      ? await this.ssh.exec(buildPosixCommand(await this.getDockerPath(), args), STOP_TIMEOUT_MS)
      : await this.runLocalDocker(args, STOP_TIMEOUT_MS)
    return parseProcessStatus(result)
  }

  async stop(pid?: number, signal: StopSignal = 'TERM'): Promise<void> {
    const containerName = cleanParam(this.connection.container_name)
    if (containerName && pid) {
      // identity check + kill run as one command inside the container namespace
      const script = buildPosixStopScript(pid, `--tweakphp-run=${this.executionToken}`, signal)
      const args = this.getContainerExecArgs(containerName, 'sh', '-c', script)
      try {
        if (this.ssh) {
          await this.ssh.exec(buildPosixCommand(await this.getDockerPath(), args), STOP_TIMEOUT_MS)
        } else {
          await this.runLocalDocker(args, STOP_TIMEOUT_MS)
        }
        return
      } catch (error) {
        console.error('Failed to stop the remote PHP process', error)
      }
    }
    this.ssh?.interrupt()
  }

  async info(loader?: string): Promise<string> {
    try {
      await this.ensureConnectionConfig()

      const containerName = cleanParam(this.connection.container_name)!
      const phpPathVal = cleanParam(this.connection.php_path) || cleanParam(this.connection.php) || 'php'
      const workingDirVal =
        cleanParam(this.connection.working_directory) || cleanParam(this.connection.path) || '/var/www/html'
      const clientPathVal = cleanParam(this.connection.client_path) || '/tmp/client.phar'

      const args = this.getContainerExecArgs(containerName, phpPathVal, clientPathVal, workingDirVal, 'info')
      if (loader) {
        args.push(`--loader=${base64Encode(loader)}`)
      }

      if (this.ssh) {
        return await this.ssh.exec(buildPosixCommand(await this.getDockerPath(), args), getExecutionTimeout())
      }

      return await this.runLocalDocker(args, getExecutionTimeout())
    } catch (error: unknown) {
      throw new Error(parseDockerErrorMessage(error))
    }
  }

  async disconnect(): Promise<void> {
    return new Promise(resolve => {
      resolve()
    })
  }

  // @ts-ignore
  private async getContainersAction(_data: any): Promise<any> {
    try {
      let result
      if (this.ssh) {
        result = (
          await this.ssh.exec(
            buildPosixCommand(await this.getDockerPath(), ['ps', '--format', '{{.ID}}|{{.Names}}|{{.Image}}'])
          )
        ).trim()
      } else {
        result = (
          await this.runLocalDocker(['ps', '--format', '{{.ID}}|{{.Names}}|{{.Image}}'], DOCKER_SETUP_TIMEOUT)
        ).trim()
      }

      if (result) {
        return result.split('\n').map(line => {
          const [id, name, image] = line.split('|')
          return { id, name, image }
        })
      }

      return null
    } catch (error: unknown) {
      throw new Error(parseDockerErrorMessage(error))
    }
  }

  // @ts-ignore
  private async getPHPVersionAction(_data: any): Promise<any> {
    return await this.getPHPVersion()
  }

  private async getPHPVersion(): Promise<string> {
    const containerName = cleanParam(this.connection.container_name)
    if (!containerName) {
      throw new Error('Container is not selected')
    }
    try {
      const args = this.getContainerExecArgs(
        containerName,
        'php',
        '-r',
        "echo PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION . PHP_EOL;"
      )
      let phpVersion
      if (this.ssh) {
        phpVersion = (await this.ssh.exec(buildPosixCommand(await this.getDockerPath(), args))).trim()
      } else {
        phpVersion = (await this.runLocalDocker(args, DOCKER_SETUP_TIMEOUT)).trim()
      }
      if (parseFloat(phpVersion) < 7.4) {
        throw new Error('PHP version must be 7.4 or higher')
      }

      return phpVersion
    } catch (error) {
      throw new Error(parseDockerErrorMessage(error))
    }
  }

  private async getDockerPath(): Promise<string> {
    try {
      if (this.ssh && this.connection.ssh) {
        if (dockerPathCache[this.connection.ssh.host]) {
          return dockerPathCache[this.connection.ssh.host]
        }

        const result = await this.ssh.exec('which docker')
        const dockerPath = result.toString().trim()
        dockerPathCache[this.connection.ssh.host] = dockerPath || 'docker'
        return dockerPathCache[this.connection.ssh.host]
      }

      return 'docker'
    } catch (error) {
      if (this.connection.ssh) {
        dockerPathCache[this.connection.ssh.host] = 'docker'
      }
      return 'docker'
    }
  }

  private async getPHPPath(): Promise<string> {
    try {
      const containerName = cleanParam(this.connection.container_name)
      if (!containerName) {
        throw new Error('Container is not selected')
      }
      const args = this.getContainerExecArgs(containerName, 'which', 'php')
      if (this.ssh) {
        return (await this.ssh.exec(buildPosixCommand(await this.getDockerPath(), args))).trim()
      }

      return (await this.runLocalDocker(args, DOCKER_SETUP_TIMEOUT)).trim()
    } catch (error: unknown) {
      throw new Error(parseDockerErrorMessage(error))
    }
  }

  private async getClientPath(): Promise<string> {
    const phpVersion = this.connection.php_version || '8.2'
    let getClient
    getClient = app.isPackaged
      ? path.join(process.resourcesPath, `public/client-${phpVersion}.phar`)
      : path.join(__dirname, `../public/client-${phpVersion}.phar`)

    if (this.ssh) {
      const tmpClientPath = `/tmp/client-${phpVersion}.phar`
      await this.ssh.uploadFile(getClient, tmpClientPath)
      getClient = tmpClientPath
    }

    try {
      const pharPath = `/tmp/client-${phpVersion}.phar`
      const containerName = cleanParam(this.connection.container_name)
      if (!containerName) {
        throw new Error('Container is not selected')
      }

      if (this.ssh) {
        await this.ssh.exec(
          buildPosixCommand(await this.getDockerPath(), ['cp', getClient, `${containerName}:${pharPath}`])
        )
      } else {
        await this.runLocalDocker(['cp', getClient, `${containerName}:${pharPath}`], DOCKER_SETUP_TIMEOUT)
      }

      return pharPath
    } catch (error) {
      throw new Error(parseDockerErrorMessage(error))
    }
  }

  private async runLocalDocker(args: string[], timeout: number): Promise<string> {
    return await new Promise((resolve, reject) => {
      execFile('docker', args, { encoding: 'utf8', shell: false, timeout }, (error, stdout, stderr) => {
        if (error) {
          const message = parseDockerErrorMessage(stderr || error)
          console.error('Docker command failed', { args, message })
          reject(new Error(message))
          return
        }
        resolve(stdout)
      })
    })
  }

  private async runLocalDockerStream(
    args: string[],
    timeoutMs: number,
    onData: (chunk: string) => void,
    hasStreamedOutput?: () => boolean,
    onChild?: (child: ChildProcess) => void
  ): Promise<void> {
    return await new Promise((resolve, reject) => {
      let stderr = ''
      let settled = false
      let timeout: ReturnType<typeof setTimeout> | undefined
      const child = spawn('docker', args, { shell: false, windowsHide: true })
      onChild?.(child)
      const fail = (error: Error) => {
        if (settled) return
        settled = true
        if (timeout) clearTimeout(timeout)
        const message = parseDockerErrorMessage(stderr || error)
        console.error('Docker stream command failed', { args, message })
        reject(new Error(message))
      }
      timeout = setTimeout(() => {
        child.kill()
        fail(new Error(`Docker command timed out after ${timeoutMs / 1000} seconds`))
      }, timeoutMs)

      child.stdout.on('data', chunk => onData(chunk.toString()))
      child.stderr.on('data', chunk => {
        stderr += chunk.toString()
      })
      child.on('error', fail)
      child.on('close', (code, signal) => {
        if (settled) return
        settled = true
        if (timeout) clearTimeout(timeout)
        if (code === 0 || hasStreamedOutput?.()) {
          resolve()
          return
        }
        const message = parseDockerErrorMessage(
          stderr || `Docker exited with code ${code ?? 'unknown'}${signal ? ` (${signal})` : ''}`
        )
        console.error('Docker stream command failed', { args, message })
        reject(new Error(message))
      })
    })
  }
}

const parseDockerErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    const endIndex = error.message.indexOf("See 'docker")
    return endIndex !== -1 ? error.message.slice(0, endIndex).trim() : error.message
  }

  if (typeof error === 'string') {
    const endIndex = error.indexOf("See 'docker")
    return endIndex !== -1 ? error.slice(0, endIndex).trim() : error
  }

  return 'An unknown error occurred'
}
