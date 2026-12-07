import { dialog, ipcMain, OpenDialogOptions, shell } from 'electron'
import { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'

export interface PickFileOptions {
  defaultPath?: string
}

export const init = async () => {
  ipcMain.on('source.open', open)
  ipcMain.on('source.openPath', openPath)
  ipcMain.handle('source.pickDirectory', pickDirectory)
  ipcMain.handle('source.pickFile', pickFile)
}

export const open = async (event: IpcMainEvent) => {
  // Use shell.openPath to open the specified folder
  dialog.showOpenDialog({ properties: ['openDirectory'] }).then(result => {
    if (!result.canceled) {
      event.reply('source.open.reply', result.filePaths[0])
    }
  })
}

// Returns the directory selected by the user, or null when the dialog is cancelled
export const pickDirectory = async (): Promise<string | null> => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  if (result.canceled || result.filePaths.length === 0) {
    return null
  }
  return result.filePaths[0]
}

const resolveDefaultFilePath = (requestedPath?: string): string | undefined => {
  const trimmed = requestedPath?.trim()
  if (trimmed) {
    if (fs.existsSync(trimmed)) {
      return trimmed
    }
    const parentDir = path.dirname(trimmed)
    if (fs.existsSync(parentDir)) {
      return parentDir
    }
  }

  const sshDir = path.join(os.homedir(), '.ssh')
  if (fs.existsSync(sshDir)) {
    return sshDir
  }

  return os.homedir()
}

// Returns the file selected by the user, or null when the dialog is cancelled
export const pickFile = async (_event?: IpcMainInvokeEvent, options?: PickFileOptions): Promise<string | null> => {
  const dialogOptions: OpenDialogOptions = {
    properties: ['openFile', 'showHiddenFiles'],
    defaultPath: resolveDefaultFilePath(options?.defaultPath),
  }

  const result = await dialog.showOpenDialog(dialogOptions)
  if (result.canceled || result.filePaths.length === 0) {
    return null
  }
  return result.filePaths[0]
}

export const openPath = async (_event: IpcMainEvent, path: string) => {
  if (path) {
    const errorMessage = await shell.openPath(path)
    if (errorMessage) {
      console.error(`Impossible to open the path ${path}: ${errorMessage}`)
    }
  } else {
    console.warn('Tentative to open an empty or invalid path')
  }
}
