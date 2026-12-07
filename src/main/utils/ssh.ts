import { Client, ConnectConfig, SFTPWrapper } from 'ssh2'
import { readFileSync } from 'fs'
import { ConnectionConfig } from '../../types/ssh.type'
import { convertPpkToOpenSshKey, isPpkPrivateKey } from './ppk'
import fs from 'fs'

export interface PrivateKeyAuth {
  privateKey: string
  passphrase: string | undefined
}

export const loadPrivateKeyAuth = async (
  privateKeyPath: string | undefined,
  passphrase: string | undefined
): Promise<PrivateKeyAuth> => {
  if (!privateKeyPath) {
    throw new Error('Private key path is required')
  }

  let content: string
  try {
    content = readFileSync(privateKeyPath, 'utf8')
  } catch {
    throw new Error(`Unable to read the private key: ${privateKeyPath}`)
  }

  if (isPpkPrivateKey(content)) {
    // The converted key is unencrypted, so the passphrase must not be handed to ssh2
    return { privateKey: await convertPpkToOpenSshKey(content, passphrase), passphrase: undefined }
  }

  return { privateKey: content, passphrase }
}

export class SSH {
  private readonly config: ConnectConfig
  private readonly connectionConfig: ConnectionConfig
  private conn: Client
  private isConnected: boolean
  private authPrepared: boolean
  private activeStream: any | undefined

  constructor(connectionConfig: ConnectionConfig) {
    this.connectionConfig = connectionConfig
    this.config = {
      host: connectionConfig.host,
      port: connectionConfig.port,
      username: connectionConfig.username,
      password: '',
      privateKey: '',
      passphrase: '',
      authHandler: undefined,
    }
    this.conn = new Client()
    this.isConnected = false
    this.authPrepared = false
    this.activeStream = undefined
  }

  private async prepareAuth(): Promise<void> {
    const { auth_type, password, privateKey, passphrase } = this.connectionConfig

    if (auth_type === 'password' && password) {
      this.config.password = password
      this.config.authHandler = ['password']
      return
    }

    if (auth_type !== 'key') {
      return
    }

    this.config.authHandler = ['publickey']
    const key = await loadPrivateKeyAuth(privateKey, passphrase)
    this.config.privateKey = key.privateKey
    this.config.passphrase = key.passphrase
  }

  async connect(): Promise<void> {
    if (!this.authPrepared) {
      await this.prepareAuth()
      this.authPrepared = true
    }

    return new Promise((resolve, reject) => {
      this.conn
        .on('ready', () => {
          this.isConnected = true
          resolve()
        })
        .on('error', (error: any) => {
          reject(error.message)
        })
        .connect(this.config)
    })
  }

  async exec(command: string, timeout?: number): Promise<string> {
    if (!this.isConnected) {
      throw new Error('SSH client is not connected')
    }

    return new Promise((resolve, reject) => {
      this.conn.exec(command, (error: any, stream: any) => {
        if (error) {
          return reject(error)
        }
        let output = ''
        const timer = timeout
          ? setTimeout(() => {
              stream.close()
              reject(new Error(`SSH command timed out after ${timeout / 1000} seconds`))
            }, timeout)
          : undefined
        stream
          .on('close', () => {
            if (timer) clearTimeout(timer)
            resolve(output)
          })
          .on('data', (data: any) => {
            output += data.toString()
          })
          .on('error', (streamError: any) => {
            if (timer) clearTimeout(timer)
            reject(streamError)
          })
      })
    })
  }

  async execStream(command: string, onData: (data: string) => void, timeout?: number): Promise<void> {
    if (!this.isConnected) {
      throw new Error('SSH client is not connected')
    }

    return new Promise((resolve, reject) => {
      this.conn.exec(command, (error: any, stream: any) => {
        if (error) {
          return reject(error)
        }
        this.activeStream = stream
        const clearActiveStream = () => {
          if (this.activeStream === stream) {
            this.activeStream = undefined
          }
        }
        const timer = timeout
          ? setTimeout(() => {
              stream.close()
              reject(new Error(`SSH command timed out after ${timeout / 1000} seconds`))
            }, timeout)
          : undefined
        stream
          .on('close', () => {
            clearActiveStream()
            if (timer) clearTimeout(timer)
            resolve()
          })
          .on('data', (data: any) => {
            onData(data.toString())
          })
          .on('error', (err: any) => {
            clearActiveStream()
            if (timer) clearTimeout(timer)
            reject(err)
          })
      })
    })
  }

  hasActiveStream(): boolean {
    return this.activeStream !== undefined
  }

  interrupt(): void {
    const stream = this.activeStream
    this.activeStream = undefined
    try {
      stream?.close?.()
    } catch {}
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    if (!this.isConnected) {
      throw new Error('SSH client is not connected')
    }

    return new Promise((resolve, reject) => {
      this.conn.sftp((error: any, sftp: SFTPWrapper) => {
        if (error) return reject(error)

        const readStream = fs.createReadStream(localPath)
        const writeStream = sftp.createWriteStream(remotePath)

        writeStream
          .on('close', () => {
            resolve()
          })
          .on('error', (error: any) => {
            reject(error)
          })

        readStream.pipe(writeStream)
      })
    })
  }

  disconnect() {
    if (this.isConnected) {
      this.conn.end()
      this.isConnected = false
    }
  }
}
