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
 * The Wayland desktop, proxied to the Electron main process.
 *
 * Frames come from xdg-desktop-portal's screen cast; input goes through the
 * X11 backend (xdotool over XWayland). The renderer has no Node, so every
 * call crosses the preload bridge, and the runtime cannot tell this apart
 * from the fixture.
 */
export class WaylandProxyExecutor implements Executor {
  readonly id = 'wayland'
  readonly label = 'Wayland desktop (portal)'

  private task: Task | undefined

  /** The task the backend is pointed at, so the scripted brain can follow it. */
  get currentTask(): Task | undefined {
    return this.task
  }

  async capability(): Promise<ExecutorCapability> {
    return window.harnessLab.waylandCapability()
  }

  async reset(taskId: string): Promise<void> {
    this.task = taskById(taskId)
    await window.harnessLab.waylandReset(taskId)
  }

  async screenshot(): Promise<Screenshot> {
    return window.harnessLab.waylandScreenshot()
  }

  async elements(): Promise<Element[]> {
    // Wayland has no accessibility tree here: the model works from pixels.
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    return window.harnessLab.waylandAct(cmd)
  }

  async snapshot(): Promise<unknown> {
    return window.harnessLab.waylandSnapshot()
  }

  async describe(): Promise<string> {
    return window.harnessLab.waylandDescribe()
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return window.harnessLab.waylandStats()
  }
}
