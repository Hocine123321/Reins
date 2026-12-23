import type { DesktopId } from '../shared/types'

/**
 * The desktop this machine has: Windows on Windows, macOS on the Mac, and
 * Wayland or X11 on Linux. The first-run screen starts on it, so the user
 * does not have to pick the desktop that is already in front of them.
 */
export function nativeDesktop(
  platform: NodeJS.Platform = process.platform,
  session: string | undefined = process.env['XDG_SESSION_TYPE']
): DesktopId {
  if (platform === 'win32') return 'windows'
  if (platform === 'darwin') return 'macos'
  return session === 'wayland' ? 'wayland' : 'x11'
}
