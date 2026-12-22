import type {
  ActResult,
  Command,
  Element,
  Executor,
  ExecutorCapability,
  Screenshot
} from '../../shared/types'
import { taskById, type Task } from '../../tasks/tasks'

/** The part of the preload bridge this executor uses. */
interface X11Bridge {
  x11Capability: () => Promise<ExecutorCapability>
  x11Reset: (taskId: string) => Promise<boolean>
  x11Screenshot: () => Promise<Screenshot>
  x11Act: (cmd: Command) => Promise<ActResult>
  x11Snapshot: () => Promise<unknown>
  x11Describe: () => Promise<string>
  x11Stats: () => Promise<{ noChangeClicks: number; interrupts: number }>
}

declare global {
  interface Window {
    harnessLab: X11Bridge
  }
}

/**
 * The real X11 desktop, proxied to the Electron main process.
 *
 * The renderer has no Node, so xdotool and the screenshot tool live in main and
 * every call crosses the preload bridge. This class satisfies the same
 * `Executor` contract as the fixture, so the runtime cannot tell them apart.
 */
export class X11ProxyExecutor implements Executor {
  readonly id = 'x11'
  readonly label = 'Linux X11 desktop'

  private task: Task | undefined

  /** The task the backend is pointed at, so the scripted brain can follow it. */
  get currentTask(): Task | undefined {
    return this.task
  }

  async capability(): Promise<ExecutorCapability> {
    return window.harnessLab.x11Capability()
  }

  async reset(taskId: string): Promise<void> {
    this.task = taskById(taskId)
    await window.harnessLab.x11Reset(taskId)
  }

  async screenshot(): Promise<Screenshot> {
    return window.harnessLab.x11Screenshot()
  }

  async elements(): Promise<Element[]> {
    // X11 has no accessibility tree without AT-SPI: the model works from pixels.
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    return window.harnessLab.x11Act(cmd)
  }

  async snapshot(): Promise<unknown> {
    return window.harnessLab.x11Snapshot()
  }

  async describe(): Promise<string> {
    return window.harnessLab.x11Describe()
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return window.harnessLab.x11Stats()
  }
}
