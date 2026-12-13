/**
 * pplay: the head of a block inside a game's options on the Games page (Boost, When the game starts, When I
 * play this game, NVIDIA driver settings): a small capital title with an accent mark, one line, actions on
 * the right. The page's own sections use components/layout.tsx `Section`; this is the same look one step
 * smaller, inside a game's card.
 */
import type { ReactNode } from 'react'

export function GameBlockHead({ title, sub, actions, id }: { title: string; sub?: ReactNode; actions?: ReactNode; id?: string }): ReactNode {
  return (
    <div className="pplay-head">
      <div className="pplay-head-text">
        <h3 id={id}>{title}</h3>
        {sub && <div className="pplay-head-sub">{sub}</div>}
      </div>
      {actions && <div className="btn-row">{actions}</div>}
    </div>
  )
}
