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
 * The macOS desktop, proxied to the Electron main process.
 *
 * Frames come from the system's screencapture and input goes through
 * osascript's JXA bridge (CGEvent, and System Events for typed text), both
 * run in main. The renderer has no Node, so every call crosses the preload
 * bridge, and the runtime cannot tell this apart from the fixture.
 */
export class MacProxyExecutor implements Executor {
  readonly id = 'macos'
  readonly label = 'macOS desktop'

  private task: Task | undefined

  /** The task the backend is pointed at, so the scripted brain can follow it. */
  get currentTask(): Task | undefined {
    return this.task
  }

  async capability(): Promise<ExecutorCapability> {
    return window.reins.macosCapability()
  }

  async reset(taskId: string): Promise<void> {
    this.task = taskById(taskId)
    await window.reins.macosReset(taskId)
  }

  async screenshot(): Promise<Screenshot> {
    return window.reins.macosScreenshot()
  }

  async elements(): Promise<Element[]> {
    // No accessible tree through this path: the model works from pixels.
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    return window.reins.macosAct(cmd)
  }

  async snapshot(): Promise<unknown> {
    return window.reins.macosSnapshot()
  }

  async describe(): Promise<string> {
    return window.reins.macosDescribe()
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return window.reins.macosStats()
  }
}
