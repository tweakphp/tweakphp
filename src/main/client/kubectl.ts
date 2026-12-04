import { ConnectionConfig } from '../../types/kubectl.type'
import { ChildProcess } from 'child_process'
import { base64Encode } from '../utils/base64-encode'
import { Kubectl } from '../utils/kubectl'
import { RemoteClient } from './client.remote'
import { buildPosixCommand } from '../utils/shell'
import { parseProcessStatus, processStatusPhp, StopSignal } from '../utils/stop-command'
import { getSettings } from '../settings'

const queryLogArg = () => {
  const { queryLog, outputMode } = getSettings()
  return `--query-log=${queryLog === true && (outputMode === 'stacked' || outputMode === 'full')}`
}

export default class KubectlClient extends RemoteClient {
  private kubectl: Kubectl

  constructor(public connection: ConnectionConfig) {
    super(connection)
    this.kubectl = new Kubectl()
  }

  async remoteExec(command: string): Promise<string> {
    return this.kubectl.exec(command, this.connection)
  }

  async remoteExecStream(
    command: string,
    onData: (chunk: string) => void,
    hasStreamedOutput?: () => boolean,
    onChild?: (child: ChildProcess) => void
  ): Promise<void> {
    await this.kubectl.execStream(command, this.connection, onData, this.executionTimeout, hasStreamedOutput, onChild)
  }

  preserveTransportOnStop(): boolean {
    return true
  }

  async checkProcess(pid: number) {
    const command = buildPosixCommand('php', ['-r', processStatusPhp(pid, this.executionToken)])
    return parseProcessStatus(await this.kubectl.exec(command, this.connection, 5000))
  }

  async stop(pid?: number, signal: StopSignal = 'TERM'): Promise<void> {
    if (!pid) return
    try {
      await this.kubectl.kill(pid, this.connection, signal, `--tweakphp-run=${this.executionToken}`)
    } catch (error) {
      console.error('Failed to stop the remote PHP process', error)
    }
  }

  execute(code: string, loader?: string, projectPath?: string): Promise<string> {
    return new Promise(async resolve => {
      const optionalArgs = [loader ? `--loader=${base64Encode(loader || '')}` : '', queryLogArg()]
        .filter(Boolean)
        .join(' ')
      const command = `${this.command(projectPath)} execute ${base64Encode(code)} ${optionalArgs}`
      const result = await this.kubectl.exec(command, this.connection, this.executionTimeout)
      resolve(result)
    })
  }

  async info(loader?: string): Promise<string> {
    return new Promise(async resolve => {
      const command = `${this.command()} info ${loader ? `--loader=${base64Encode(loader || '')}` : ''}`
      const result = await this.kubectl.exec(command, this.connection, this.executionTimeout)
      resolve(result)
    })
  }

  protected command(projectPath?: string): string {
    const phpPath = 'php'
    const path = projectPath || this.connection.path
    const clientPath = this.connection.client_path
    return buildPosixCommand(phpPath, [clientPath || '', path || ''])
  }

  private get executionTimeout(): number {
    return getSettings().dockerKubectlExecutionTimeoutSeconds * 1000
  }

  async remoteUploadFile(localPath: string, remotePath: string): Promise<void> {
    await this.kubectl.uploadFile(localPath, remotePath, this.connection)
  }

  async getHomePath(): Promise<string> {
    return (await this.kubectl.exec('printf %s "$HOME"', this.connection)).trim()
  }

  protected getPharClientPathCandidates(homePath: string, phpVersion: string): string[] {
    const clientFileName = `client-${phpVersion}.phar`
    return [
      ...(homePath && homePath !== '/' ? [`${homePath}/.tweakphp/${clientFileName}`] : []),
      `/tmp/.tweakphp/${clientFileName}`,
    ]
  }

  // @ts-ignore
  private async getContextsAction(_data: any): Promise<any> {
    return this.kubectl.getContexts()
  }

  // @ts-ignore
  private async getNamespacesAction(_data: any): Promise<any> {
    return this.kubectl.getNamespaces(this.connection)
  }

  // @ts-ignore
  private async getPodsAction(_data: any): Promise<any> {
    return this.kubectl.getPods(this.connection)
  }
}
