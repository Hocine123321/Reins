import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  parsePortalResponse,
  parseRequestPath,
  parseRestoreToken,
  parseSessionHandle,
  parseStreams
} from '../src/main/wayland/portal'
import { LinuxWaylandExecutor, type ScreenCast } from '../src/main/wayland/executor'

const SESSION_LINE =
  "/org/freedesktop/portal/desktop/request/1_997/harnesslab1: org.freedesktop.portal.Request.Response (uint32 0, {'session_handle': <objectpath '/org/freedesktop/portal/desktop/session/1_997/harnesslab2'>})"

const START_LINE =
  "/org/freedesktop/portal/desktop/request/1_997/harnesslab3: org.freedesktop.portal.Request.Response (uint32 0, {'streams': <[(uint32 47, {'position': <(0, 0)>, 'size': <(1920, 1080)>, 'source_type': <uint32 1>})]>, 'restore_token': <'abc123'>})"

describe('the ScreenCast portal', () => {
  it('reads the request path, the session handle, the streams and the restore token', () => {
    const created = "(objectpath '/org/freedesktop/portal/desktop/request/1_997/harnesslab1',)"
    expect(parseRequestPath(created)).toBe('/org/freedesktop/portal/desktop/request/1_997/harnesslab1')

    const session = parsePortalResponse(SESSION_LINE)
    expect(session?.code).toBe(0)
    expect(parseSessionHandle(session?.results ?? '')).toBe(
      '/org/freedesktop/portal/desktop/session/1_997/harnesslab2'
    )

    const started = parsePortalResponse(START_LINE)
    expect(started?.code).toBe(0)
    expect(parseStreams(started?.results ?? '')).toEqual([{ node: 47, width: 1920, height: 1080 }])
    expect(parseRestoreToken(started?.results ?? '')).toBe('abc123')
  })

  it('reads a dismissed permission dialog as a cancellation', () => {
    const line =
      '/org/freedesktop/portal/desktop/request/1_997/harnesslab4: org.freedesktop.portal.Request.Response (uint32 1, {})'
    expect(parsePortalResponse(line)?.code).toBe(1)
  })
})

describe('the Wayland executor', () => {
  it('refuses with a reason when the portal prerequisites are missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'harness-lab-wayland-'))
    const whichShim = join(dir, 'which')
    await writeFile(whichShim, '#!/bin/sh\nexit 1\n', 'utf8')
    await chmod(whichShim, 0o755)

    const savedPath = process.env.PATH
    const savedSession = process.env.XDG_SESSION_TYPE
    process.env.PATH = dir
    process.env.XDG_SESSION_TYPE = 'wayland'

    try {
      const capability = await new LinuxWaylandExecutor().capability()
      expect(capability.kind).toBe('unavailable')
      expect(capability.problems.join(' ')).toMatch(/gdbus/)
    } finally {
      if (savedPath === undefined) delete process.env.PATH
      else process.env.PATH = savedPath
      if (savedSession === undefined) delete process.env.XDG_SESSION_TYPE
      else process.env.XDG_SESSION_TYPE = savedSession
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('says on the input check that it reaches XWayland windows only', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'harness-lab-wayland-'))
    await writeFile(join(dir, 'gdbus'), '#!/bin/sh\necho "(true,)"\n', 'utf8')
    await writeFile(join(dir, 'gst-launch-1.0'), '#!/bin/sh\nexit 0\n', 'utf8')
    await writeFile(join(dir, 'xdotool'), '#!/bin/sh\nexit 0\n', 'utf8')
    for (const name of ['gdbus', 'gst-launch-1.0', 'xdotool']) {
      await chmod(join(dir, name), 0o755)
    }

    const savedPath = process.env.PATH
    const savedSession = process.env.XDG_SESSION_TYPE
    const savedDisplay = process.env.DISPLAY
    process.env.PATH = `${dir}:${savedPath ?? ''}`
    process.env.XDG_SESSION_TYPE = 'wayland'
    process.env.DISPLAY = ':1'

    try {
      const capability = await new LinuxWaylandExecutor().capability()
      expect(capability.kind).toBe('wayland')
      expect(capability.problems).toEqual([])
      const input = capability.checks.find((c) => c.label.startsWith('Input'))
      expect(input?.ok).toBe(true)
      expect(input?.detail).toMatch(/XWayland/)
      expect(input?.detail).toMatch(/X11 windows only/)
    } finally {
      if (savedPath === undefined) delete process.env.PATH
      else process.env.PATH = savedPath
      if (savedSession === undefined) delete process.env.XDG_SESSION_TYPE
      else process.env.XDG_SESSION_TYPE = savedSession
      if (savedDisplay === undefined) delete process.env.DISPLAY
      else process.env.DISPLAY = savedDisplay
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('restores the stream after sleep by asking the portal for a new one', async () => {
    const starts: (string | undefined)[] = []
    let closes = 0

    const cast: ScreenCast = {
      start: async (token) => {
        starts.push(token)
        return {
          session: `session-${starts.length}`,
          streams: [{ node: 7, width: 1280, height: 720 }],
          restoreToken: 'tok'
        }
      },
      frame: async () => Buffer.from('png'),
      close: async () => {
        closes += 1
      }
    }

    const executor = new LinuxWaylandExecutor(cast)
    const first = await executor.screenshot()
    expect(starts).toHaveLength(1)
    expect(first.width).toBe(1280)

    await executor.restore()
    expect(closes).toBe(1)

    await executor.screenshot()
    expect(starts).toHaveLength(2)
    expect(starts[1]).toBe('tok')
  }, 30_000)

  it('asks the portal again when the stream died', async () => {
    let starts = 0
    let fail = true

    const cast: ScreenCast = {
      start: async () => {
        starts += 1
        return { session: `s-${starts}`, streams: [{ node: 3, width: 800, height: 600 }] }
      },
      frame: async () => {
        if (fail) {
          fail = false
          throw new Error('the PipeWire stream is dead')
        }
        return Buffer.from('png')
      },
      close: async () => undefined
    }

    const executor = new LinuxWaylandExecutor(cast)
    const shot = await executor.screenshot()
    expect(starts).toBe(2)
    expect(shot.dataUrl).toBe(`data:image/png;base64,${Buffer.from('png').toString('base64')}`)
  }, 30_000)
})
