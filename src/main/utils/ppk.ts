import { createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { argon2d, argon2i, argon2id } from 'hash-wasm'

/**
 * PuTTY (.ppk) private key support.
 *
 * ssh2 only understands PPK files written in the legacy version 2 format, and
 * only for RSA/DSA keys. PuTTY 0.68+ writes version 3 by default (Argon2 + a
 * MAC over the whole file) and supports Ed25519/ECDSA, so those keys fail with
 * "Unsupported key format". We parse the PPK container ourselves and re-encode
 * the key as an OpenSSH (openssh-key-v1) private key, which ssh2 accepts.
 */

const PPK_HEADER = /^PuTTY-User-Key-File-(\d+)\s*:\s*(\S+)/
const MAC_KEY_PREFIX = 'putty-private-key-file-mac-key'
const CIPHER_KEY_LENGTH = 32
const CIPHER_IV_LENGTH = 16
const CIPHER_BLOCK_LENGTH = 16
const MAC_KEY_LENGTH = 32

export const isPpkPrivateKey = (content: string): boolean => /^\s*PuTTY-User-Key-File-\d+\s*:/.test(content)

interface PpkFile {
  version: number
  algorithm: string
  encryption: string
  comment: string
  publicBlob: Buffer
  privateBlob: Buffer
  mac: Buffer
  argon2?: {
    flavour: 'Argon2d' | 'Argon2i' | 'Argon2id'
    memory: number
    passes: number
    parallelism: number
    salt: Buffer
  }
}

const splitLines = (content: string): string[] => content.split(/\r\n|\r|\n/)

const readHeader = (lines: string[], index: number, name: string): { value: string; next: number } => {
  const line = lines[index]
  if (line === undefined || !line.startsWith(`${name}:`)) {
    throw new Error(`Invalid PuTTY key file: missing "${name}" header`)
  }
  return { value: line.slice(name.length + 1).trim(), next: index + 1 }
}

const readUInt = (lines: string[], index: number, name: string): { value: number; next: number } => {
  const header = readHeader(lines, index, name)
  const value = Number(header.value)
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid PuTTY key file: bad "${name}" value`)
  }
  return { value, next: header.next }
}

const readBlob = (lines: string[], index: number, count: number): { blob: Buffer; next: number } => {
  const chunk = lines.slice(index, index + count)
  if (chunk.length !== count) {
    throw new Error('Invalid PuTTY key file: truncated key data')
  }
  const base64 = chunk.join('').trim()
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
    throw new Error('Invalid PuTTY key file: bad base64 data')
  }
  return { blob: Buffer.from(base64, 'base64'), next: index + count }
}

const parsePpkFile = (content: string): PpkFile => {
  const lines = splitLines(content)
  const header = PPK_HEADER.exec(lines[0] ?? '')
  if (!header) {
    throw new Error('Not a PuTTY private key file')
  }

  const version = Number(header[1])
  if (version === 1) {
    throw new Error('PuTTY key format version 1 is not supported: re-save the key with PuTTYgen 0.75 or newer')
  }
  if (version < 2 || version > 3) {
    throw new Error(`Unsupported PuTTY key format version ${version}: re-save the key with PuTTYgen 0.75 or newer`)
  }

  const encryption = readHeader(lines, 1, 'Encryption')
  const comment = readHeader(lines, encryption.next, 'Comment')
  const publicLines = readUInt(lines, comment.next, 'Public-Lines')
  const publicBlob = readBlob(lines, publicLines.next, publicLines.value)

  let next = publicBlob.next
  let argon2: PpkFile['argon2']

  if (version >= 3 && encryption.value !== 'none') {
    const derivation = readHeader(lines, next, 'Key-Derivation')
    const flavour = derivation.value
    if (flavour !== 'Argon2d' && flavour !== 'Argon2i' && flavour !== 'Argon2id') {
      throw new Error(`Unsupported PuTTY key derivation function: ${flavour}`)
    }
    const memory = readUInt(lines, derivation.next, 'Argon2-Memory')
    const passes = readUInt(lines, memory.next, 'Argon2-Passes')
    const parallelism = readUInt(lines, passes.next, 'Argon2-Parallelism')
    const salt = readHeader(lines, parallelism.next, 'Argon2-Salt')
    if (!/^([0-9a-fA-F]{2})+$/.test(salt.value)) {
      throw new Error('Invalid PuTTY key file: bad Argon2 salt')
    }
    argon2 = {
      flavour,
      memory: memory.value,
      passes: passes.value,
      parallelism: parallelism.value,
      salt: Buffer.from(salt.value, 'hex'),
    }
    next = salt.next
  }

  const privateLines = readUInt(lines, next, 'Private-Lines')
  const privateBlob = readBlob(lines, privateLines.next, privateLines.value)
  const mac = readHeader(lines, privateBlob.next, 'Private-MAC')
  if (!/^([0-9a-fA-F]{2})+$/.test(mac.value)) {
    throw new Error('Invalid PuTTY key file: bad private MAC')
  }

  return {
    version,
    algorithm: header[2],
    encryption: encryption.value,
    comment: comment.value,
    publicBlob: publicBlob.blob,
    privateBlob: privateBlob.blob,
    mac: Buffer.from(mac.value, 'hex'),
    argon2,
  }
}

const writeUInt32 = (value: number): Buffer => {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(value)
  return buffer
}

const writeString = (value: Buffer | string): Buffer => {
  const data = typeof value === 'string' ? Buffer.from(value, 'utf8') : value
  return Buffer.concat([writeUInt32(data.length), data])
}

const writeMpint = (value: Buffer): Buffer => {
  let start = 0
  while (start < value.length - 1 && value[start] === 0) start++
  let data = value.subarray(start)
  if (data.length === 0) {
    data = Buffer.from([0])
  }
  return writeString(data[0] & 0x80 ? Buffer.concat([Buffer.from([0]), data]) : data)
}

class BlobReader {
  private offset = 0

  constructor(private readonly buffer: Buffer) {}

  readUInt32(): number {
    if (this.offset + 4 > this.buffer.length) {
      throw new Error('Invalid PuTTY key file: truncated key data')
    }
    const value = this.buffer.readUInt32BE(this.offset)
    this.offset += 4
    return value
  }

  readString(): Buffer {
    const length = this.readUInt32()
    if (this.offset + length > this.buffer.length) {
      throw new Error('Invalid PuTTY key file: truncated key data')
    }
    const value = this.buffer.subarray(this.offset, this.offset + length)
    this.offset += length
    return value
  }
}

const buildPrivateSection = (algorithm: string, publicBlob: Buffer, privateBlob: Buffer): Buffer => {
  const publicReader = new BlobReader(publicBlob)
  const type = publicReader.readString().toString('utf8')
  if (type !== algorithm) {
    throw new Error(`Invalid PuTTY key file: public key type "${type}" does not match "${algorithm}"`)
  }
  const privateReader = new BlobReader(privateBlob)

  switch (type) {
    case 'ssh-rsa': {
      const exponent = publicReader.readString()
      const modulus = publicReader.readString()
      const privateExponent = privateReader.readString()
      const prime1 = privateReader.readString()
      const prime2 = privateReader.readString()
      const coefficient = privateReader.readString()
      return Buffer.concat([
        writeString(type),
        writeMpint(modulus),
        writeMpint(exponent),
        writeMpint(privateExponent),
        writeMpint(coefficient),
        writeMpint(prime1),
        writeMpint(prime2),
      ])
    }
    case 'ssh-dss': {
      const prime = publicReader.readString()
      const groupOrder = publicReader.readString()
      const generator = publicReader.readString()
      const publicValue = publicReader.readString()
      const privateValue = privateReader.readString()
      return Buffer.concat([
        writeString(type),
        writeMpint(prime),
        writeMpint(groupOrder),
        writeMpint(generator),
        writeMpint(publicValue),
        writeMpint(privateValue),
      ])
    }
    case 'ecdsa-sha2-nistp256':
    case 'ecdsa-sha2-nistp384':
    case 'ecdsa-sha2-nistp521': {
      const curve = publicReader.readString()
      const point = publicReader.readString()
      const privateValue = privateReader.readString()
      return Buffer.concat([writeString(type), writeString(curve), writeString(point), writeMpint(privateValue)])
    }
    case 'ssh-ed25519': {
      const publicKey = publicReader.readString()
      const seed = privateReader.readString()
      if (seed.length !== 32 || publicKey.length !== 32) {
        throw new Error('Invalid PuTTY key file: malformed Ed25519 key')
      }
      return Buffer.concat([writeString(type), writeString(publicKey), writeString(Buffer.concat([seed, publicKey]))])
    }
    default:
      throw new Error(`Unsupported PuTTY key type: ${type}`)
  }
}

const buildOpenSshPrivateKey = (publicBlob: Buffer, privateSection: Buffer, comment: string): string => {
  const checkInt = randomBytes(4)
  const body = Buffer.concat([checkInt, checkInt, privateSection, writeString(comment)])
  const paddingLength = 8 - (body.length % 8)
  const padding = Buffer.alloc(paddingLength)
  for (let i = 0; i < paddingLength; i++) {
    padding[i] = i + 1
  }

  const file = Buffer.concat([
    Buffer.from('openssh-key-v1\0', 'binary'),
    writeString('none'),
    writeString('none'),
    writeString(''),
    writeUInt32(1),
    writeString(publicBlob),
    writeString(Buffer.concat([body, padding])),
  ])

  const lines = file.toString('base64').match(/.{1,70}/g) ?? []
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${lines.join('\n')}\n-----END OPENSSH PRIVATE KEY-----\n`
}

const sha1 = (...parts: (Buffer | string)[]): Buffer => {
  const hash = createHash('sha1')
  for (const part of parts) hash.update(part)
  return hash.digest()
}

const deriveArgon2Material = async (file: PpkFile, passphrase: string): Promise<Buffer> => {
  const argon2 = file.argon2
  if (!argon2) {
    throw new Error('Invalid PuTTY key file: missing Argon2 parameters')
  }
  const derive = { Argon2d: argon2d, Argon2i: argon2i, Argon2id: argon2id }[argon2.flavour]
  const material = await derive({
    password: passphrase,
    salt: argon2.salt,
    parallelism: argon2.parallelism,
    iterations: argon2.passes,
    memorySize: argon2.memory,
    hashLength: CIPHER_KEY_LENGTH + CIPHER_IV_LENGTH + MAC_KEY_LENGTH,
    outputType: 'binary',
  })
  return Buffer.from(material)
}

const decryptPrivateBlob = async (file: PpkFile, passphrase: string): Promise<Buffer> => {
  if (file.encryption === 'none') {
    const macKey = file.version >= 3 ? Buffer.alloc(0) : sha1(MAC_KEY_PREFIX, passphrase)
    return verifyMac(file, file.privateBlob, macKey)
  }

  if (file.encryption !== 'aes256-cbc') {
    throw new Error(`Unsupported PuTTY key encryption: ${file.encryption}`)
  }

  if (!passphrase) {
    throw new Error('This PuTTY key is encrypted: enter the key passphrase')
  }

  let cipherKey: Buffer
  let cipherIv: Buffer
  let macKey: Buffer

  if (file.version >= 3) {
    const material = await deriveArgon2Material(file, passphrase)
    cipherKey = material.subarray(0, CIPHER_KEY_LENGTH)
    cipherIv = material.subarray(CIPHER_KEY_LENGTH, CIPHER_KEY_LENGTH + CIPHER_IV_LENGTH)
    macKey = material.subarray(CIPHER_KEY_LENGTH + CIPHER_IV_LENGTH)
  } else {
    cipherKey = Buffer.concat([sha1(writeUInt32(0), passphrase), sha1(writeUInt32(1), passphrase)]).subarray(0, 32)
    cipherIv = Buffer.alloc(CIPHER_IV_LENGTH)
    macKey = sha1(MAC_KEY_PREFIX, passphrase)
  }

  if (file.privateBlob.length % CIPHER_BLOCK_LENGTH !== 0) {
    throw new Error('Invalid PuTTY key file: bad encrypted key length')
  }

  const decipher = createDecipheriv('aes-256-cbc', cipherKey, cipherIv)
  decipher.setAutoPadding(false)
  const plain = Buffer.concat([decipher.update(file.privateBlob), decipher.final()])

  return verifyMac(file, plain, macKey)
}

const verifyMac = (file: PpkFile, privatePlain: Buffer, macKey: Buffer): Buffer => {
  const macData = Buffer.concat([
    writeString(file.algorithm),
    writeString(file.encryption),
    writeString(file.comment),
    writeString(file.publicBlob),
    writeString(privatePlain),
  ])
  const expected = createHmac(file.version >= 3 ? 'sha256' : 'sha1', macKey)
    .update(macData)
    .digest()

  const matches = expected.length === file.mac.length && timingSafeEqual(expected, file.mac)
  if (!matches) {
    throw new Error(
      file.encryption === 'none' ? 'Invalid PuTTY key file: MAC mismatch' : 'Wrong passphrase for the PuTTY key'
    )
  }
  return privatePlain
}

export const convertPpkToOpenSshKey = async (content: string, passphrase?: string): Promise<string> => {
  const file = parsePpkFile(content.replace(/^\uFEFF/, ''))
  const privatePlain = await decryptPrivateBlob(file, passphrase ?? '')
  const privateSection = buildPrivateSection(file.algorithm, file.publicBlob, privatePlain)
  return buildOpenSshPrivateKey(file.publicBlob, privateSection, file.comment)
}
