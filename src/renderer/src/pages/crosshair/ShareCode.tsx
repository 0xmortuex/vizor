/**
 * xhaircode: paste a share code (or a crosshair file), see the decoded crosshair, then save it to the
 * library (Basic) or open it in the designer (Advanced). Debug shows the decoded JSON.
 *
 * The code is decoded in the main process (`crosshair:decode`, zod-validated). It either returns a
 * whole, valid crosshair or raises a sentence that says what is wrong: nothing half-read is used.
 */
import { useState, type ReactNode } from 'react'
import { ClipboardCopy, Eye, FileDown, FileUp, ScanSearch, Save, Wand2, X } from 'lucide-react'
import { crosshairStyleLabel } from '../../../../shared/crosshair-presets'
import type { CrosshairSpec } from '../../../../shared/schemas'
import { errorMessage, invoke } from '../../api'
import { useT } from '../../i18n'
import { Level, useLevel } from '../../levels'
import { useApp } from '../../state'
import { AsyncButton, Button, Field, Notice } from '../../components/ui'
import { CrosshairThumb } from '../../components/CrosshairGame'
import './xhaircode.css'

interface Decoded {
  name: string
  spec: CrosshairSpec
}

export function ShareCodePanel({
  current,
  newId,
  onOpenInDesigner,
  onShow
}: {
  /** What the designer holds right now (Advanced: copy its code, save it as a file). */
  current: { name: string; spec: CrosshairSpec }
  newId: (name: string) => string
  onOpenInDesigner: (name: string, spec: CrosshairSpec) => void
  /** uxfix: "Show on screen": the page makes the decoded crosshair its current design, then shows it (its sync must not replace it). */
  onShow: (name: string, spec: CrosshairSpec) => Promise<void>
}): ReactNode {
  const t = useT()
  const { run, status } = useApp()
  const { allows } = useLevel()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [decoded, setDecoded] = useState<Decoded | null>(null)
  const [name, setName] = useState('')

  const accept = (d: Decoded): void => {
    setDecoded(d)
    setName(d.name.slice(0, 40))
    setError(null)
  }
  const clear = (): void => {
    setDecoded(null)
    setName('')
    setText('')
  }

  return (
    <div className="stack" data-search-id="xhaircode.code">
      <div className="grid cols-2">
        <div className="stack">
          <Field searchId="p.display.crosshair.presetlibrary.crosshair.lib.importField" label={t('crosshair.lib.importField')} htmlFor="xh-import" hint={t('crosshair.lib.importHint')}>
            <textarea
              id="xh-import"
              className="input mono"
              rows={3}
              value={text}
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'xh-import-err' : undefined}
              onChange={(e) => {
                setText(e.target.value)
                setError(null)
              }}
            />
          </Field>
          {error && (
            <Notice tone="danger" title={t('crosshair.notAccepted')}>
              <span id="xh-import-err">{error}</span>
            </Notice>
          )}
          <div className="row">
            <AsyncButton
              icon={ScanSearch}
              variant="primary"
              disabled={text.trim() === ''}
              onRun={async () => {
                try {
                  accept(await invoke('crosshair:decode', text))
                } catch (err) {
                  setDecoded(null)
                  setError(errorMessage(err))
                }
              }}
            >
              {t('crosshair.xc.read')}
            </AsyncButton>
            <AsyncButton
              icon={FileUp}
              disabled={status.safeMode}
              onRun={async () => {
                const r = await run(t('crosshair.lib.openFile'), () => invoke('crosshair:importFile'))
                if (r) accept(r)
              }}
            >
              {t('crosshair.lib.openFile')}
            </AsyncButton>
          </div>
        </div>

        <div className="stack">
          <Level min="advanced">
            <p className="small muted" style={{ margin: 0 }}>
              {t('crosshair.xc.designerShare', { name: current.name.trim() === '' ? t('crosshair.lib.defaultFileName') : current.name.trim() })}
            </p>
            <div className="row">
              <AsyncButton
                icon={ClipboardCopy}
                onRun={() =>
                  run(
                    t('crosshair.lib.copyCode'),
                    async () => {
                      const code = await invoke('crosshair:encode', current.spec)
                      await invoke('crosshair:copy', code)
                    },
                    t('crosshair.lib.codeCopied')
                  )
                }
              >
                {t('crosshair.xc.copyDesign')}
              </AsyncButton>
              <ExportButton current={current} />
            </div>
          </Level>
          <p className="small muted" style={{ margin: 0 }}>
            {t('crosshair.xc.copyHint')}
          </p>
          <p className="small muted" style={{ margin: 0 }}>
            {status.safeMode ? t('crosshair.lib.safeMode') : t('crosshair.lib.private')}
          </p>
        </div>
      </div>

      {decoded && (
        <section className="xc-decoded" aria-labelledby="xc-decoded-title">
          <CrosshairThumb spec={decoded.spec} size={72} />
          <div className="stack xc-decoded-main">
            <div>
              <h4 id="xc-decoded-title" className="xc-decoded-title">
                {t('crosshair.xc.decodedTitle', { style: crosshairStyleLabel(decoded.spec.style, t) })}
              </h4>
              <p className="small muted" style={{ margin: 0 }} role="status">
                {t('crosshair.xc.decodedHint')}
              </p>
            </div>
            <Field label={t('crosshair.xc.name')} htmlFor="xc-name">
              <input id="xc-name" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="row">
              <AsyncButton
                icon={Save}
                variant="primary"
                disabled={name.trim() === ''}
                onRun={async () => {
                  const n = name.trim()
                  const r = await run(t('crosshair.saveAction'), () => invoke('crosshair:save', { id: newId(n), name: n, spec: decoded.spec }), t('crosshair.savedNew', { name: n }))
                  if (r) clear()
                }}
              >
                {t('crosshair.xc.save')}
              </AsyncButton>
              <AsyncButton icon={Eye} onRun={() => onShow(name.trim() === '' ? decoded.name : name.trim(), decoded.spec)}>
                {t('crosshair.xc.show')}
              </AsyncButton>
              {allows('advanced') && (
                <Button
                  icon={Wand2}
                  onClick={() => {
                    onOpenInDesigner(name.trim() === '' ? decoded.name : name.trim(), decoded.spec)
                    clear()
                  }}
                >
                  {t('crosshair.xc.openInDesigner')}
                </Button>
              )}
              <Button variant="ghost" icon={X} onClick={clear}>
                {t('crosshair.xc.discard')}
              </Button>
            </div>
            <Level min="debug">
              <div className="stack tight">
                <span className="small muted" id="xc-json-label">
                  {t('crosshair.xc.decodedJson')}
                </span>
                <pre className="xh-code" aria-labelledby="xc-json-label" tabIndex={0}>
                  {JSON.stringify(decoded.spec, null, 2)}
                </pre>
              </div>
            </Level>
          </div>
        </section>
      )}
    </div>
  )
}

function ExportButton({ current }: { current: { name: string; spec: CrosshairSpec } }): ReactNode {
  const t = useT()
  const { run, status } = useApp()
  const [savedTo, setSavedTo] = useState<string | null>(null)
  return (
    <>
      <AsyncButton
        icon={FileDown}
        disabled={status.safeMode}
        onRun={async () => {
          const path = await run(t('crosshair.lib.saveFileAction'), () => invoke('crosshair:exportFile', current.name.trim() === '' ? t('crosshair.lib.defaultFileName') : current.name.trim(), current.spec))
          if (path) setSavedTo(path)
        }}
      >
        {t('crosshair.lib.saveFile')}
      </AsyncButton>
      {savedTo && (
        <span className="small muted" role="status">
          {t('crosshair.lib.savedTo', { path: savedTo })}
        </span>
      )}
    </>
  )
}
