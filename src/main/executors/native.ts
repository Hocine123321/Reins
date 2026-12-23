import type { Executor } from '../../shared/types'
import { LinuxX11Executor } from './linux-x11'
import { MacExecutor } from './macos'
import { WindowsExecutor } from './windows'

/**
 * The executor for the desktop this machine is running.
 *
 * A mission drives the desktop the user is sitting in front of: the Windows
 * one on Windows, the macOS one on macOS, the Linux X11 one elsewhere.
 */
export function nativeExecutor(platform: NodeJS.Platform = process.platform): Executor {
  if (platform === 'win32') return new WindowsExecutor(platform)
  if (platform === 'darwin') return new MacExecutor(platform)
  return new LinuxX11Executor()
}
