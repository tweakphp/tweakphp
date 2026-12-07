import { beforeEach, describe, expect, it, vi } from 'vitest'

const { showOpenDialog, existsSync, homedir, ipcMainHandle, ipcMainOn } = vi.hoisted(() => ({
  showOpenDialog: vi.fn(),
  existsSync: vi.fn(),
  homedir: vi.fn(() => '/mock/home'),
  ipcMainHandle: vi.fn(),
  ipcMainOn: vi.fn(),
}))

vi.mock('electron', () => ({
  dialog: { showOpenDialog },
  ipcMain: { handle: ipcMainHandle, on: ipcMainOn },
  shell: { openPath: vi.fn() },
}))

vi.mock('fs', () => ({
  default: { existsSync },
  existsSync,
}))

vi.mock('os', () => ({
  default: { homedir },
  homedir,
}))

import path from 'path'
import { init, pickDirectory, pickFile } from './source'

describe('source file and directory pickers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    homedir.mockReturnValue('/mock/home')
  })

  it('registers source.pickDirectory and source.pickFile handlers on init', async () => {
    await init()

    expect(ipcMainHandle).toHaveBeenCalledWith('source.pickDirectory', pickDirectory)
    expect(ipcMainHandle).toHaveBeenCalledWith('source.pickFile', pickFile)
  })

  it('opens the file picker in ~/.ssh with showHiddenFiles when no defaultPath is given', async () => {
    const sshDir = path.join('/mock/home', '.ssh')
    existsSync.mockImplementation((target: string) => target === sshDir)
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path.join(sshDir, 'id_ed25519')] })

    const selected = await pickFile(undefined)

    expect(showOpenDialog).toHaveBeenCalledWith({
      properties: ['openFile', 'showHiddenFiles'],
      defaultPath: sshDir,
    })
    expect(selected).toBe(path.join(sshDir, 'id_ed25519'))
  })

  it('falls back to os.homedir() when ~/.ssh does not exist', async () => {
    existsSync.mockReturnValue(false)
    showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })

    const selected = await pickFile(undefined)

    expect(showOpenDialog).toHaveBeenCalledWith({
      properties: ['openFile', 'showHiddenFiles'],
      defaultPath: '/mock/home',
    })
    expect(selected).toBeNull()
  })

  it('uses an existing defaultPath or its parent directory when provided', async () => {
    const keyPath = path.join('/keys', 'server.ppk')
    existsSync.mockImplementation((target: string) => target === keyPath)
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [keyPath] })

    await pickFile(undefined, { defaultPath: keyPath })

    expect(showOpenDialog).toHaveBeenLastCalledWith({
      properties: ['openFile', 'showHiddenFiles'],
      defaultPath: keyPath,
    })

    const keysDir = path.dirname(keyPath)
    const missingKey = path.join(keysDir, 'missing.ppk')
    existsSync.mockImplementation((target: string) => target === keysDir)
    await pickFile(undefined, { defaultPath: missingKey })

    expect(showOpenDialog).toHaveBeenLastCalledWith({
      properties: ['openFile', 'showHiddenFiles'],
      defaultPath: keysDir,
    })
  })
})
