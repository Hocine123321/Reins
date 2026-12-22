import React from 'react'
import type { Task } from '../../tasks/tasks'

interface Props {
  tasks: Task[]
  screen: string
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  onPreview: (taskId: string) => void
  onRunOne: (taskId: string) => void
  running: boolean
}

const CATEGORY_NOTE: Record<Task['category'], string> = {
  'multi-item': 'many rows must stay correct at once',
  conflict: 'two sources disagree; one is stale',
  implicit: 'the answer is derived, not stated',
  dynamic: 'the world changes mid-task',
  tutorial: 'a procedure must be followed',
  'long-horizon': 'many steps, state must survive',
  staleness: 'the target moves under the cursor'
}

/**
 * The Lab: inspect a task, look at the desktop it starts from, run it alone.
 */
export function Lab({ tasks, screen, canvasRef, onPreview, onRunOne, running }: Props): React.ReactElement {
  return (
    <>
      <h1>Lab</h1>
      <p className="lede">
        Twenty tasks drawn from the ways long-horizon computer-use agents actually fail — not from the easy cases.
        Each one is scored by a predicate over real desktop state, never by what the agent says about itself.
      </p>

      <h2>Desktop under test</h2>
      <div className="card">
        <canvas ref={canvasRef} style={{ display: 'none' }} />
        {screen ? (
          <div className="screen">
            <img src={screen} alt="The fixture desktop at the task's starting state" />
          </div>
        ) : (
          <p className="muted">Pick a task below to render its starting screen.</p>
        )}
      </div>

      <h2>Tasks</h2>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Id</th>
              <th>Task</th>
              <th>Category</th>
              <th>What makes it hard</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => (
              <tr key={task.id}>
                <td className="num">{task.id}</td>
                <td>
                  {task.title}
                  <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                    {task.goal}
                  </div>
                </td>
                <td>
                  <span className="pill">{task.category}</span>
                </td>
                <td className="muted">{CATEGORY_NOTE[task.category]}</td>
                <td>
                  <div className="row">
                    <button className="ghost" onClick={() => onPreview(task.id)}>
                      Preview
                    </button>
                    <button className="ghost" disabled={running} onClick={() => onRunOne(task.id)}>
                      Run
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="note">
        The mock brain replays a scripted sequence, so it exercises the loop, the executor and the scorer but cannot
        show a quality gain. Any claim about the harness has to come from a real-model run.
      </div>
    </>
  )
}
