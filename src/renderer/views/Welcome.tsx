import React from 'react'
import type { DesktopId, ExecutorCapability } from '../../shared/types'
import type { BrainChoice } from '../../product/brain'
import type { UpdateDownload, UpdateProgress, UpdateState } from '../../main/updates'
import { BrainCard } from '../product/BrainControls'
import { DesktopPicker, desktopShort } from '../product/DesktopPicker'
import { UpdateLine } from '../product/UpdateNotice'
import { ReinsMark } from '../product/ReinsMark'

interface Props {
  engine: 'mock' | 'openrouter' | 'local'
  setEngine: (value: 'mock' | 'openrouter' | 'local') => void
  choice: BrainChoice
  setChoice: (value: BrainChoice) => void
  /** Why the chosen brain cannot start a run, or null when it can. */
  brainProblem: string | null
  desktop: DesktopId
  setDesktop: (value: DesktopId) => void
  capability: ExecutorCapability | null
  onRecheck: () => void
  onOpenPrivacy: (kind: 'accessibility' | 'screen-recording') => void
  /** The first task, and the title it goes by. */
  firstTask: { id: string; title: string }
  /** Run the first task on the chosen desktop — the first action. */
  onFirstAction: () => void
  /** Leave the screen without running anything. */
  onSkip: () => void
  update: UpdateState | null
  download: UpdateDownload | null
  downloading: boolean
  progress: UpdateProgress | null
  onDownload: () => void
  onOpenRelease: () => void
}

/**
 * The first-run screen: the brain, the desktop, and what the desktop needs.
 *
 * Three things and the app is ready — a key (or a local endpoint, or the mock
 * brain), the desktop it will drive (starting on the one this machine has),
 * and the capability report that explains every permission it is missing.
 * The privacy line is one sentence, and it is the same sentence the README
 * states. "Run the first action" runs the first task on the chosen desktop;
 * "Skip" opens the tabs. The done mark is the only thing kept on disk.
 */
export function Welcome({
  engine,
  setEngine,
  choice,
  setChoice,
  brainProblem,
  desktop,
  setDesktop,
  capability,
  onRecheck,
  onOpenPrivacy,
  firstTask,
  onFirstAction,
  onSkip,
  update,
  download,
  downloading,
  progress,
  onDownload,
  onOpenRelease
}: Props): React.ReactElement {
  const desktopReady = desktop === 'fixture' || (capability !== null && capability.problems.length === 0)
  const brainReady = engine === 'mock' || brainProblem === null
  const ready = desktopReady && brainReady
  const name = desktopShort(desktop)

  return (
    <>
      <div className="hero">
        <ReinsMark size={72} />
        <h1>Reins</h1>
        <p className="lede">
          Three things and it is ready: the brain, the desktop, and what the desktop needs. The key stays in memory;
          the only thing kept on disk is this screen&apos;s “done” mark.
        </p>
      </div>

      <BrainCard engine={engine} setEngine={setEngine} choice={choice} setChoice={setChoice} />

      <DesktopPicker
        desktop={desktop}
        setDesktop={setDesktop}
        capability={capability}
        onRecheck={onRecheck}
        onOpenPrivacy={onOpenPrivacy}
      />

      <h2>The first action</h2>
      <div className="card">
        <p className="muted" style={{ marginTop: 0 }}>
          {desktop === 'fixture'
            ? `Runs ${firstTask.id} — ${firstTask.title} — on the in-app desktop: nothing on this machine is touched.`
            : `Runs ${firstTask.id} — ${firstTask.title} — on your ${name} desktop: the agent will capture the screen and click and type on it.`}
          {engine === 'mock' ? ' The mock brain replays a script — no key, no network, no model.' : ''}
        </p>
        <div className="row">
          <button className="primary" disabled={!ready} onClick={onFirstAction}>
            Run {firstTask.id} — the first action
          </button>
          <button className="ghost" onClick={onSkip}>
            Skip — open the app
          </button>
        </div>
        {engine !== 'mock' && brainProblem !== null && (
          <p className="muted" style={{ marginBottom: 0 }}>
            {brainProblem}
          </p>
        )}
        {desktop !== 'fixture' && capability === null && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Waiting for the {name} capability check.
          </p>
        )}
        {desktop !== 'fixture' && capability !== null && capability.problems.length > 0 && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Not ready until the {name} prerequisites are met: {capability.problems[0]}
          </p>
        )}
        <div className="note">
          {engine === 'mock'
            ? 'Privacy: the mock brain sends nothing anywhere — no screen, no key, no network.'
            : `Privacy: the screen — and the key, if you gave one — goes only to the brain you chose above: ${
                engine === 'local'
                  ? 'the local endpoint you typed'
                  : choice.fallback
                    ? 'OpenRouter, and the local endpoint you set as fallback'
                    : 'OpenRouter'
              }.`}
        </div>
      </div>

      {update !== null && (
        <p className="muted" style={{ marginBottom: 0 }}>
          <UpdateLine
            update={update}
            download={download}
            downloading={downloading}
            progress={progress}
            onDownload={onDownload}
            onOpenRelease={onOpenRelease}
          />
        </p>
      )}
    </>
  )
}
