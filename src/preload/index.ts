import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC, type LantermApi, type UpdateStatus } from '@shared/types';

function listen<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const handler = (_e: IpcRendererEvent, ...args: unknown[]) => cb(...(args as A));
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
}

const api: LantermApi = {
  state: {
    get: () => ipcRenderer.invoke(IPC.stateGet),
    save: (state) => ipcRenderer.send(IPC.stateSave, state),
  },
  shells: {
    list: () => ipcRenderer.invoke(IPC.shellsList),
  },
  pty: {
    spawn: (paneId, opts) => ipcRenderer.invoke(IPC.ptySpawn, paneId, opts),
    write: (paneId, data) => ipcRenderer.send(IPC.ptyWrite, paneId, data),
    resize: (paneId, cols, rows) => ipcRenderer.send(IPC.ptyResize, paneId, cols, rows),
    kill: (paneId) => ipcRenderer.send(IPC.ptyKill, paneId),
    pasteMode: (paneId) => ipcRenderer.invoke(IPC.ptyPasteMode, paneId),
    pasteNative: (paneId) => ipcRenderer.send(IPC.ptyPasteNative, paneId),
    busy: (paneIds) => ipcRenderer.invoke(IPC.ptyBusy, paneIds),
    command: (paneId) => ipcRenderer.invoke(IPC.ptyCommand, paneId),
    rerun: (paneId) => ipcRenderer.send(IPC.ptyRerun, paneId),
    onData: (cb) => listen<[string, string]>(IPC.ptyData, cb),
    onExit: (cb) => listen<[string, number]>(IPC.ptyExit, cb),
  },
  pane: {
    onCwd: (cb) => listen<[string, string]>(IPC.paneCwd, cb),
  },
  cli: {
    onRequest: (cb) => listen<[number, string, Record<string, unknown>]>(IPC.cliRequest, cb),
    reply: (id, ok, data) => ipcRenderer.send(IPC.cliReply, id, ok, data),
    ready: () => ipcRenderer.send(IPC.cliReady),
    pathGet: () => ipcRenderer.invoke(IPC.cliPathGet),
    pathSet: (on) => ipcRenderer.invoke(IPC.cliPathSet, on),
  },
  project: {
    onSlept: (cb) => listen<[string]>(IPC.projectSlept, cb),
    pickIcon: (folders) => ipcRenderer.invoke(IPC.projectPickIcon, folders),
    pickFolder: () => ipcRenderer.invoke(IPC.projectPickFolder),
  },
  app: {
    quit: () => ipcRenderer.send(IPC.appQuit),
  },
  update: {
    get: () => ipcRenderer.invoke(IPC.updateGet),
    check: () => ipcRenderer.send(IPC.updateCheck),
    install: () => ipcRenderer.send(IPC.updateInstall),
    onStatus: (cb) => listen<[UpdateStatus]>(IPC.updateStatus, cb),
  },
  clipboard: {
    readText: () => ipcRenderer.invoke(IPC.clipboardRead),
    writeText: (text) => ipcRenderer.send(IPC.clipboardWrite, text),
  },
};

contextBridge.exposeInMainWorld('lanterm', api);
