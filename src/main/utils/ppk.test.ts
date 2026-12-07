import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { utils } from 'ssh2'
import type { ParsedKey } from 'ssh2'
import { convertPpkToOpenSshKey, isPpkPrivateKey } from './ppk'

const PASSPHRASE = 'tweakphp'

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./__fixtures__/ppk/${name}`, import.meta.url)), 'utf8')

const parse = (content: string) => {
  const key = utils.parseKey(content)
  if (key instanceof Error) {
    throw key
  }
  return key as ParsedKey
}

// Public keys exported independently by `puttygen -O public-openssh`, used to
// prove the converted private key belongs to the original PPK key pair.
const cases = [
  {
    name: 'rsa-v2.ppk',
    passphrase: undefined,
    type: 'ssh-rsa',
    publicKey:
      'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQDMmy1qvsAlSpEKPkxy3asoXPa7mIuNEB0Xh2/25rFAC6DAmgxqwfVvdkb+z+Q9UEhp7uahx/v3RpQwH062ggr7YwrwumVUvaYbf41CTNEVLNHXxSzGAU+kkPmbWZQvY0NJKpVVp+hPGD8CvlIgGCiLY/bcO7jn2zJdKU0fkwunAnLxqkerSqJ4ZqCJ8Gpv3t+/VfuuM2I6unwymF9b5qtTLRGT7NEEeTxfJClHJSrmMR5I58x7/7Y1z9igHV4W5FWY3j/j2kyAKy7YJ+QcH4Sf/mu90zQdUuUA+QPvEEW45MPQGD9GScn0whOyL9XvgKM1T1WPgV4FkUwP3AZ8M29B tweakphp rsa v2',
  },
  {
    name: 'rsa-v2-encrypted.ppk',
    passphrase: PASSPHRASE,
    type: 'ssh-rsa',
    publicKey:
      'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQDKye562E5jRaX5GceshViyn0YHKXRbQEmQcNX3Rpn4xBe/WVb9NqdbT9S2RdllSlCb0RJF43tjh4R37TCnEyegcvuVQNhBNRRcwTUlbA0VRXEtfLwpgoC/CY0zEPuOHTHfhZ7fV9OTPeDPwYLd4K3SEszNWmPKNhrUIylS/8XwTye5YxMZssH373efsLgIlPLKEaZNcissqmYyI0v/K/3A4Tk9mWWgTO1MjKrrrXfHESJqKM+qZKvPdvKHIMHzVe5st1bLxR+U7Iu1apM5iPvoj4mmFjgUaskbFZyOYmACwfIkBDr1dodMHzd2g6djfOgsoKCCQ8rQNGPCXetoYWRH tweakphp rsa v2 enc',
  },
  {
    name: 'rsa-v3-encrypted.ppk',
    passphrase: PASSPHRASE,
    type: 'ssh-rsa',
    publicKey:
      'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQCFgQ6pLIzx7m0SmfLfPJ1MKOujOudTWQRNeXi5XeekyGOsxMhpfhrGvlyU/+u2BuVvLvFr/+k/PditX02ObJdmFLAkUP8eldbry97ypvxa8hLL5W4athBohXi1SrHwfTf7EUzP11x1D61mGRw0uN0CtotcGSohGgpKd1Yczw+AdogR7j3GRuj1FctC3hpyu0SKV6py8lmSqt0wpQlIdX+MZdGcf94chSq5RvtIbRdT3aSyL0L6P2z3en7DJXdIHK2N4nxqB2AxldmhsHZ9N4OznhY1twUd0Sg86GD7KdNyK6bFmGD1zgzNyBkH1cyL+e+JJVnwJb4X0BaHo8zs2pQz tweakphp rsa v3 enc',
  },
  {
    name: 'ed25519-v3.ppk',
    passphrase: undefined,
    type: 'ssh-ed25519',
    publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIF9o9T71cWd/s4siRqt76t/dLJAhw1VzizHczL/pmazg tweakphp ed25519',
  },
  {
    name: 'ed25519-v3-encrypted.ppk',
    passphrase: PASSPHRASE,
    type: 'ssh-ed25519',
    publicKey:
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICLV5OgK8HNwvGvrTtPWWq1aWIvgvuk9UDoy6yCfojFB tweakphp ed25519 v3 enc',
  },
  {
    name: 'ecdsa-v3-encrypted.ppk',
    passphrase: PASSPHRASE,
    type: 'ecdsa-sha2-nistp256',
    publicKey:
      'ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBMjv34uZb9ip8IyMHHiQqYouRPueXyA4ghju1ivFirOP5+dF6IQnRFwArQv/18A/jUOjySmTeSV5DqET0ElA6ss= tweakphp ecdsa v3 enc',
  },
  {
    name: 'dsa-v3-encrypted.ppk',
    passphrase: PASSPHRASE,
    type: 'ssh-dss',
    publicKey:
      'ssh-dss AAAAB3NzaC1kc3MAAACBANBcLPk8TRDuQsaRKPi0Qq0KxB3jXhTtcpIylGE1VxUGIcVYzJwoQHk9DEUn7Y7si2Nrtcq5hffviayHKlM0f9ZLDZghn//pdP2PGza9Zt8dDWTpnTgU0uNU7oGnp3b5jjimD0HNqvLPMsYneKThJ9qE+VMDKeF57tWKPsiNyXmDAAAAFQCFD+XFw2Wqkf/SVJmLPfR83YhhawAAAIEAwXgmxMZm/tEvDKPmO5LZ+97MmATcLyCB6rpL0ldHnWvM8M3j/hN+vEisVZinqXvVGF3JbtSw10uIykb5VrClK8Xb/6VQapQHrDVit+9rrZqZfob/C1rP7mDaLil3HSE5YGEz7/s7uC5MZgDizDEES7uSvZ3IAfSBR/tv1CVOHVkAAACAbF1r38WiyVz749UH74/Iq93PkmKCtmrzGnEHkedm2g8pwBH0tTZzy00LhxcpUfVm4SRY7tSJFaGVYF9dr3q81mTvhn+bavyzmRRSVZhOR+oe38LqfktMKFI1x3i/mCdmBVIff4qhZLMM1wyjnJj5rD9GaO8QWXVvSxusmAE3ygQ= tweakphp dsa v3 enc',
  },
]

describe('isPpkPrivateKey', () => {
  it('detects PuTTY key files', () => {
    expect(isPpkPrivateKey(fixture('rsa-v2.ppk'))).toBe(true)
    expect(isPpkPrivateKey(fixture('ed25519-v3-encrypted.ppk'))).toBe(true)
  })

  it('ignores OpenSSH and PEM keys', () => {
    expect(isPpkPrivateKey('-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----')).toBe(false)
    expect(isPpkPrivateKey('-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----')).toBe(false)
  })
})

describe('convertPpkToOpenSshKey', () => {
  for (const testCase of cases) {
    it(`converts ${testCase.name}`, async () => {
      const pem = await convertPpkToOpenSshKey(fixture(testCase.name), testCase.passphrase)
      const key = parse(pem)

      expect(pem.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----')).toBe(true)
      expect(key.type).toBe(testCase.type)

      const exported = parse(testCase.publicKey)
      expect(key.getPublicSSH().equals(exported.getPublicSSH())).toBe(true)

      // A signature made with the converted private key must verify against the
      // public key exported by puttygen, proving the private part is intact.
      const data = Buffer.from(`tweakphp:${testCase.name}`)
      expect(exported.verify(data, key.sign(data))).toBe(true)
    })
  }

  it('keeps the key comment', async () => {
    const pem = await convertPpkToOpenSshKey(fixture('ed25519-v3.ppk'), undefined)
    expect(parse(pem).comment).toBe('tweakphp ed25519')
  })

  it('handles Windows (CRLF) line endings', async () => {
    const content = fixture('ed25519-v3-encrypted.ppk').replace(/\n/g, '\r\n')
    const key = parse(await convertPpkToOpenSshKey(content, PASSPHRASE))
    expect(key.type).toBe('ssh-ed25519')
  })

  it('rejects an encrypted key without a passphrase', async () => {
    await expect(convertPpkToOpenSshKey(fixture('ed25519-v3-encrypted.ppk'))).rejects.toThrow(
      'This PuTTY key is encrypted: enter the key passphrase'
    )
  })

  it('rejects a wrong passphrase', async () => {
    await expect(convertPpkToOpenSshKey(fixture('ed25519-v3-encrypted.ppk'), 'nope')).rejects.toThrow(
      'Wrong passphrase for the PuTTY key'
    )
  })

  it('rejects a tampered private MAC', async () => {
    const content = fixture('ed25519-v3-encrypted.ppk')
    const tampered = content.replace(
      /Private-MAC: ([0-9a-f]{2})/,
      (_match, first: string) => `Private-MAC: ${first === '00' ? 'ff' : '00'}`
    )
    await expect(convertPpkToOpenSshKey(tampered, PASSPHRASE)).rejects.toThrow('Wrong passphrase for the PuTTY key')
  })

  it('rejects unsupported key format versions', async () => {
    const content = fixture('rsa-v2.ppk').replace('PuTTY-User-Key-File-2', 'PuTTY-User-Key-File-1')
    await expect(convertPpkToOpenSshKey(content)).rejects.toThrow('PuTTY key format version 1 is not supported')

    const future = fixture('rsa-v2.ppk').replace('PuTTY-User-Key-File-2', 'PuTTY-User-Key-File-9')
    await expect(convertPpkToOpenSshKey(future)).rejects.toThrow('Unsupported PuTTY key format version 9')
  })

  it('rejects unsupported encryption', async () => {
    const content = fixture('rsa-v2.ppk').replace('Encryption: none', 'Encryption: chacha20-poly1305')
    await expect(convertPpkToOpenSshKey(content)).rejects.toThrow('Unsupported PuTTY key encryption: chacha20-poly1305')
  })

  it('rejects truncated key data', async () => {
    const content = fixture('rsa-v2.ppk').split('\n').slice(0, 6).join('\n')
    await expect(convertPpkToOpenSshKey(content)).rejects.toThrow('Invalid PuTTY key file')
  })

  it('rejects a file that is not a PuTTY key', async () => {
    await expect(convertPpkToOpenSshKey('-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n')).rejects.toThrow(
      'Not a PuTTY private key file'
    )
  })
})
