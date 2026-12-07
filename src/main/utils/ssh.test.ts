import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { fileURLToPath } from 'url'
import { join } from 'path'
import { utils } from 'ssh2'
import { loadPrivateKeyAuth } from './ssh'

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./__fixtures__/ppk/${name}`, import.meta.url)), 'utf8')

describe('loadPrivateKeyAuth', () => {
  let directory: string

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'tweakphp-ssh-'))
  })

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  const write = (name: string, content: string): string => {
    const path = join(directory, name)
    writeFileSync(path, content)
    return path
  }

  it('passes OpenSSH keys through untouched', async () => {
    const content = '-----BEGIN OPENSSH PRIVATE KEY-----\nZm9v\n-----END OPENSSH PRIVATE KEY-----\n'
    const path = write('id_ed25519', content)

    await expect(loadPrivateKeyAuth(path, 'secret')).resolves.toEqual({ privateKey: content, passphrase: 'secret' })
  })

  it('converts PuTTY keys and drops the passphrase', async () => {
    const path = write('key.ppk', fixture('ed25519-v3-encrypted.ppk'))

    const auth = await loadPrivateKeyAuth(path, 'tweakphp')

    expect(auth.privateKey.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----')).toBe(true)
    expect(auth.passphrase).toBeUndefined()
    expect(utils.parseKey(auth.privateKey)).not.toBeInstanceOf(Error)
  })

  it('requires a private key path', async () => {
    await expect(loadPrivateKeyAuth(undefined, undefined)).rejects.toThrow('Private key path is required')
    await expect(loadPrivateKeyAuth('', undefined)).rejects.toThrow('Private key path is required')
  })

  it('reports unreadable key files', async () => {
    await expect(loadPrivateKeyAuth(join(directory, 'missing'), undefined)).rejects.toThrow(
      'Unable to read the private key:'
    )
  })

  it('reports a missing passphrase for encrypted PuTTY keys', async () => {
    const path = write('encrypted.ppk', fixture('ed25519-v3-encrypted.ppk'))

    await expect(loadPrivateKeyAuth(path, undefined)).rejects.toThrow(
      'This PuTTY key is encrypted: enter the key passphrase'
    )
  })
})
