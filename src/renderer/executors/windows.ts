import type {
  ActResult,
  Command,
  Element,
  Executor,
  ExecutorCapability,
  Screenshot
} from '../../shared/types'
import { taskById, type Task } from '../../tasks/tasks'

/**
 * The Windows desktop, proxied to the Electron main process.
 *
 * Frames come from GDI CopyFromScreen and input goes through SendInput, both
 * run from Windows PowerShell in main. The renderer has no Node, so every
 * call crosses the preload bridge, and the runtime cannot tell this apart
 * from the fixture.
 */
export class WindowsProxyExecutor implements Executor {
  readonly id = 'windows'
  readonly label = 'Windows desktop'

  private task: Task | undefined

  /** The task the backend is pointed at, so the scripted brain can follow it. */
  get currentTask(): Task | undefined {
    return this.task
  }

  async capability(): Promise<ExecutorCapability> {
    return window.reins.windowsCapability()
  }

  async reset(taskId: string): Promise<void> {
    this.task = taskById(taskId)
    await window.reins.windowsReset(taskId)
  }

  async screenshot(): Promise<Screenshot> {
    return window.reins.windowsScreenshot()
  }

  async elements(): Promise<Element[]> {
    // No accessible tree through this path: the model works from pixels.
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    return window.reins.windowsAct(cmd)
  }

  async snapshot(): Promise<unknown> {
    return window.reins.windowsSnapshot()
  }

  async describe(): Promise<string> {
    return window.reins.windowsDescribe()
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return window.reins.windowsStats()
  }
}
