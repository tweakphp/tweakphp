import { app } from 'electron'
import path from 'path'
import { createHash, randomBytes } from 'crypto'
import { readFileSync } from 'fs'
import { ChildProcess } from 'child_process'
import { BaseClient } from './client.base'
import { base64Encode } from '../utils/base64-encode'
import { createStreamOutputParser } from './stream-output'
import { buildPosixCommand, quotePosixShellArg } from '../utils/shell'
import { getSettings } from '../settings'

const queryLogArg = () => {
  const { queryLog, outputMode } = getSettings()
  return `--query-log=${queryLog === true && (outputMode === 'stacked' || outputMode === 'full')}`
}

export abstract class RemoteClient extends BaseClient {
  abstract remoteExec(command: string): Promise<string>
  abstract remoteUploadFile(localPath: string, remotePath: string): Promise<void>
  abstract getHomePath(): Promise<string>

  protected async preSetupChecks(): Promise<void> {}

  async setup(): Promise<void> {
    await this.preSetupChecks()

    const phpVersion = (
      await this.remoteExec(`php -r "echo PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION . PHP_EOL;"`)
    ).trim()
    if (parseFloat(phpVersion) < 7.4) {
      throw new Error('PHP version must be 7.4 or higher')
    }
    this.connection.php = phpVersion

    const pharClientLocalPath = app.isPackaged
      ? path.join(process.resourcesPath, `public/client-${phpVersion}.phar`)
      : path.join(__dirname, `../public/client-${phpVersion}.phar`)

    let homePath = ''
    let homePathError: unknown
    try {
      homePath = await this.getHomePath()
    } catch (error) {
      homePathError = error
    }

    const candidates = this.getPharClientPathCandidates(homePath, phpVersion)
    const errors: string[] = homePathError ? [String(homePathError)] : []
    for (const pharClientRemotePath of candidates) {
      try {
        const checkClient = (
          await this.remoteExec(`[ -e ${quotePosixShellArg(pharClientRemotePath)} ] || printf '%s\\n' not_found`)
        ).trim()
        if (checkClient === 'not_found') {
          await this.remoteExec(buildPosixCommand('mkdir', ['-p', path.posix.dirname(pharClientRemotePath)]))
          await this.remoteUploadFile(pharClientLocalPath, pharClientRemotePath)
        }
        this.connection.client_path = pharClientRemotePath
        return
      } catch (error) {
        errors.push(`${pharClientRemotePath}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    throw new Error(
      `Unable to provision the TweakPHP client. Tried: ${candidates.join(', ') || 'no writable path'}. ${errors.join(' ')}`
    )
  }

  protected getPharClientPathCandidates(homePath: string, phpVersion: string): string[] {
    return homePath ? [`${homePath}/.tweakphp/client-${phpVersion}.phar`] : []
  }

  protected command(projectPath?: string): string {
    return buildPosixCommand('php', [this.connection.client_path, projectPath || this.connection.path])
  }

  remoteExecStream?(
    command: string,
    onData: (chunk: string) => void,
    hasStreamedOutput?: () => boolean,
    onChild?: (child: ChildProcess) => void
  ): Promise<void>

  async execute(code: string, loader?: string): Promise<string> {
    if (!this.connection.php) return 'PHP version not found'
    if (!this.connection.client_path) return 'Client path not found'
    const optionalArgs = [loader ? `--loader=${base64Encode(loader!)}` : '', queryLogArg()].filter(Boolean).join(' ')
    const cmd = `${this.command()} execute ${base64Encode(code)} ${optionalArgs}`
    return this.remoteExec(cmd)
  }

  private async provisionStreamingClient(): Promise<void> {
    const version = String(this.connection.php ?? '').match(/^\d+\.\d+/)?.[0]
    if (!version) throw new Error('PHP version not found')
    const localPath = app.isPackaged
      ? path.join(process.resourcesPath, `public/client-${version}.phar`)
      : path.join(__dirname, `../public/client-${version}.phar`)
    const hash = createHash('sha256').update(readFileSync(localPath)).digest('hex')
    let home = ''
    try {
      home = await this.getHomePath()
    } catch {}
    const candidates = this.getPharClientPathCandidates(home, version)
    const errors: string[] = []
    for (const candidate of candidates) {
      const target = candidate.replace(/\.phar$/, `-${hash}.phar`)
      const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`
      const check = (file: string) =>
        `php -r ${quotePosixShellArg('$f=$argv[1]; echo is_file($f) ? hash_file("sha256", $f) : "";')} ${quotePosixShellArg(file)}`
      try {
        if ((await this.remoteExec(check(target))).trim() !== hash) {
          await this.remoteExec(buildPosixCommand('mkdir', ['-p', path.posix.dirname(target)]))
          await this.remoteUploadFile(localPath, temporary)
          if ((await this.remoteExec(check(temporary))).trim() !== hash) throw new Error('Client checksum mismatch')
          await this.remoteExec(buildPosixCommand('mv', ['-f', temporary, target]))
        }
        this.connection.client_path = target
        return
      } catch (error) {
        errors.push(`${target}: ${String(error)}`)
        try {
          await this.remoteExec(buildPosixCommand('rm', ['-f', temporary]))
        } catch {}
      }
    }
    throw new Error(`Unable to update the remote TweakPHP client: ${errors.join('; ')}`)
  }

  async executeStreaming(
    code: string,
    loader?: string,
    onEvent?: (event: any) => void,
    onChild?: (child: ChildProcess) => void,
    isCancelled?: () => boolean
  ): Promise<void> {
    if (!this.connection.php || !this.connection.client_path) return
    if (typeof this.remoteExecStream !== 'function') {
      throw new Error('Streaming is not supported by this connection')
    }

    await this.provisionStreamingClient()
    if (isCancelled?.()) return
    const optionalArgs = [loader ? `--loader=${base64Encode(loader!)}` : '', queryLogArg()].filter(Boolean).join(' ')
    const cmd = `${this.command()} execute-stream ${base64Encode(code)} ${optionalArgs} --tweakphp-run=${this.executionToken}`
    const parser = createStreamOutputParser(onEvent)
    await this.remoteExecStream(
      cmd,
      (chunk: string) => {
        parser.push(chunk)
      },
      () => parser.hasStreamOutput(),
      onChild
    )
    parser.finish()
  }

  async info(loader?: string): Promise<string> {
    if (!this.connection.php || !this.connection.client_path) return '{}'
    const cmd = `${this.command()} info ${loader ? `--loader=${base64Encode(loader!)}` : ''}`
    return this.remoteExec(cmd)
  }
}
