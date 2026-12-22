import { contextBridge, ipcRenderer } from 'electron'

/**
 * The only surface the renderer can reach. Everything else — the providers, the
 * runtime, the scorer — is plain TypeScript imported directly, which is why the
 * app and the CI run share one implementation.
 */
const api = {
  renderFixture: (): Promise<{ dataUrl: string; frameId: number }> => ipcRenderer.invoke('fixture:render'),
  listTasks: (): Promise<{ id: string; title: string; category: string; goal: string }[]> =>
    ipcRenderer.invoke('tasks:list'),
  x11Capability: (): Promise<{ kind: string; capture: string; input: string; problems: string[] }> =>
    ipcRenderer.invoke('x11:capability'),
  setKey: (value: string): Promise<boolean> => ipcRenderer.invoke('key:set', value),
  hasKey: (): Promise<boolean> => ipcRenderer.invoke('key:present'),
  version: (): Promise<string> => ipcRenderer.invoke('app:version')
}

contextBridge.exposeInMainWorld('harnessLab', api)

export type HarnessLabApi = typeof api
