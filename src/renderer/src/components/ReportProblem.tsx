/** "Report a problem": saves the masked diagnostics report, then helps the person post it on GitHub. Vizor sends nothing. */
import { useState, type ReactNode } from 'react'
import { Bug } from 'lucide-react'
import { problemFormUrl } from '../../../shared/report-problem'
import { invoke } from '../api'
import { useT } from '../i18n'
import { useApp } from '../state'
import { SettingRow } from './ds'
import { AsyncButton, Button } from './ui'

/** The pressed button is gone once the steps show, so the keyboard focus moves to them. */
const focusSteps = (el: HTMLDivElement | null): void => el?.focus()

/** `row`: the settings row on the About page; without it only the button, next to an error. */
export function ReportProblem({ row = false }: { row?: boolean }): ReactNode {
  const { run, info } = useApp()
  const t = useT()
  const title = t('doctor.problem.title')
  const [file, setFile] = useState<string | null>(null)

  const button = file === null && (
    <AsyncButton
      variant={row ? 'primary' : 'default'}
      icon={Bug}
      onRun={async () => {
        const saved = await run(t('doctor.diag.run'), () => invoke('doctor:diagnostics'))
        if (saved) setFile(saved.path.split(/[\\/]/).pop() ?? saved.path)
      }}
    >
      {title}
    </AsyncButton>
  )
  const steps = file !== null && (
    <div className="stack tight" role="group" aria-label={title} tabIndex={-1} ref={focusSteps} style={{ outline: 'none' }}>
      <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
        <li>
          {t('doctor.problem.saved', { file })}{' '}
          <button type="button" className="link-btn" onClick={() => void run(t('doctor.problem.show'), () => invoke('doctor:showDiagnostics'))}>
            {t('doctor.problem.show')}
          </button>
        </li>
        <li>{t('doctor.problem.read')}</li>
      </ol>
      <p className="small muted" style={{ margin: 0 }}>
        {t('doctor.problem.public')}
      </p>
      <div className="btn-row">
        <Button onClick={() => setFile(null)}>{t('doctor.problem.close')}</Button>
        <Button variant="primary" onClick={() => window.open(problemFormUrl(t, info.version, info.windows), '_blank')}>
          {t('doctor.problem.open')}
        </Button>
      </div>
    </div>
  )
  if (!row) return steps || <div className="btn-row">{button}</div>
  return (
    <SettingRow title={title} desc={t('doctor.problem.desc')} extra={steps}>
      {button}
    </SettingRow>
  )
}
