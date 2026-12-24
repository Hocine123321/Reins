import React from 'react'
import type { BrainChoice } from '../../product/brain'
import type { DesktopId, ExecutorCapability } from '../../shared/types'
import type { UpdateDownload, UpdateProgress, UpdateState } from '../../main/updates'
import { BrainCard } from './BrainControls'
import { DesktopAccess } from './DesktopAccess'
import { ReinsMark } from './ReinsMark'
import { UpdateLine } from './UpdateNotice'
import { Icon } from '../ui/Icon'
import { ThemeMenu } from '../ui/ThemeMenu'

interface Props {
  choice: BrainChoice
  setChoice: (value: BrainChoice) => void
  brainProblem: string | null
  desktop: DesktopId
  capability: ExecutorCapability | null
  onRecheck: () => void
  onOpenPrivacy: (kind: 'accessibility' | 'screen-recording') => void
  update: UpdateState | null
  download: UpdateDownload | null
  downloading: boolean
  progress: UpdateProgress | null
  onDownload: () => void
  onOpenRelease: () => void
  onStart: () => void
  starting: boolean
  error: string | null
}

/**
 * Product mode's first run: connect a brain, check the desktop it will
 * control, and get started. No fixture, mock, task ids or scores.
 */
export function ProductOnboarding({
  choice,
  setChoice,
  brainProblem,
  desktop,
  capability,
  onRecheck,
  onOpenPrivacy,
  update,
  download,
  downloading,
  progress,
  onDownload,
  onOpenRelease,
  onStart,
  starting,
  error
}: Props): React.ReactElement {
  const canStart = brainProblem === null && !starting

  return (
    <div className="product-onboarding">
      <div className="onboarding-top">
        <ThemeMenu />
      </div>
      <div className="product-onboarding-inner">
        <div className="hero product-hero">
          <ReinsMark size={64} />
          <h1>Reins</h1>
          <p className="lede">Tell Reins what to do. It works your desktop for you and checks the result.</p>
        </div>

        {error !== null && (
          <div className="banner error" role="alert">
            <Icon name="error" size={20} />
            <span>{error}</span>
          </div>
        )}

        <BrainCard
          engine={choice.engine}
          setEngine={(value) => {
            if (value !== 'mock') setChoice({ ...choice, engine: value })
          }}
          choice={choice}
          setChoice={setChoice}
          allowMock={false}
          keyStorage="encrypted"
        />

        <DesktopAccess
          desktop={desktop}
          capability={capability}
          onRecheck={onRecheck}
          onOpenPrivacy={onOpenPrivacy}
        />

        <div className="card product-onboarding-actions">
          <p className="muted" style={{ marginTop: 0 }}>
            Your screen goes only to the brain you choose. You can change the brain, models and permissions any time
            in Settings.
          </p>
          {brainProblem !== null && (
            <div className="banner warn">
              <Icon name="warning" size={20} />
              <span>{brainProblem}</span>
            </div>
          )}
          <div className="row">
            <button className="filled-button" disabled={!canStart} onClick={onStart}>
              {starting ? 'Saving…' : 'Get started'}
            </button>
          </div>
        </div>

        {update !== null && (
          <p className="muted" style={{ marginBottom: 0, textAlign: 'center' }}>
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
      </div>
    </div>
  )
}
