import type { Executor } from '../../shared/types'
import { LinuxX11Executor } from './linux-x11'
import { WindowsExecutor } from './windows'

/**
 * The executor for the desktop this machine is running.
 *
 * A mission drives the desktop the user is sitting in front of: the Windows
 * one on Windows, the Linux X11 one elsewhere for now — macOS has no
 * executor yet, so its capability report is what refuses the start.
 */
export function nativeExecutor(platform: NodeJS.Platform = process.platform): Executor {
  return platform === 'win32' ? new WindowsExecutor(platform) : new LinuxX11Executor()
}
