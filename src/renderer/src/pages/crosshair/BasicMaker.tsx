/**
 * xhairbasic: "Make your own" in Basic. A shape, a size, a thickness and a colour, a live preview, then
 * "Save to my crosshairs" or "Show on screen". The choices become an ordinary CrosshairSpec
 * (src/shared/crosshair-basic.ts), the same spec the designer edits and share codes carry.
 *
 * Every change is handed to the page as its current design (onDraft), so the page's "keep what is on
 * screen in step" logic follows these edits too, and switching to Advanced opens the design in the designer.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Brush, Eye, EyeOff, SaveAll } from 'lucide-react'
import { BASIC_COLORS, BASIC_PREVIEW, BASIC_SHAPES, BASIC_SIZE, BASIC_THICKNESS, basicSpec, clampBasicSize, DEFAULT_BASIC_CHOICE, themeAccentColor, type BasicChoice, type BasicShape } from '../../../../shared/crosshair-basic'
import type { CrosshairSpec } from '../../../../shared/schemas'
import { invoke } from '../../api'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { AsyncButton, Button, Card, Field, Segmented } from '../../components/ui'
import { CrosshairSvg } from '../../components/CrosshairSvg'
import { NumberField } from './Controls'

// The choices survive moving to another page and back, like the designer's design.
let remembered: { choice: BasicChoice; name: string } | null = null

export function BasicMaker({
  newId,
  previewOnScreen,
  onDraft,
  onSaved
}: {
  newId: (name: string) => string
  /** The page's design is on the screen right now. */
  previewOnScreen: boolean
  /** The current design, for the page (kept on screen while it is shown; opened in the designer in Advanced). */
  onDraft: (spec: CrosshairSpec, name: string) => void
  onSaved: (id: string, name: string) => void
}): ReactNode {
  const { t, fmt } = useI18n()
  const { data, run } = useApp()
  const [choice, setChoice] = useState<BasicChoice>(() => remembered?.choice ?? DEFAULT_BASIC_CHOICE)
  const [name, setName] = useState(() => remembered?.name ?? t('crosshair.myCrosshair'))
  const accent = useMemo(() => themeAccentColor(data.settings.theme, data.settings.themeContrast), [data.settings.theme, data.settings.themeContrast])
  const spec = useMemo(() => basicSpec(choice), [choice])

  const update = (next: BasicChoice, nextName = name): void => {
    setChoice(next)
    setName(nextName)
    remembered = { choice: next, name: nextName }
    onDraft(basicSpec(next), nextName.trim())
  }
  const shapeLabel = (s: BasicShape): string => t(`crosshair.basic.shape.${s}`)
  const colors = [...BASIC_COLORS.map((c) => ({ key: c.id, hex: c.hex, label: t(`crosshair.color.${c.id}`) })), { key: 'accent', hex: accent, label: t('crosshair.basic.accent') }]
  const size = BASIC_SIZE[choice.shape]

  return (
    <Card searchId="xhairbasic.make" title={t('crosshair.basic.title')} icon={Brush} className="span-all">
      <div className="xh-designer">
        <div className="stack">
          <p className="small muted" style={{ margin: 0 }}>
            {t('crosshair.basic.intro')}
          </p>
          <div className="xh-preview xh-bg-dark" role="img" aria-label={t('crosshair.basic.previewAria', { shape: shapeLabel(choice.shape), zoom: fmt.number(BASIC_PREVIEW.zoom) })}>
            <CrosshairSvg spec={spec} viewW={BASIC_PREVIEW.w} viewH={BASIC_PREVIEW.h} unit={BASIC_PREVIEW.zoom} />
          </div>
          <Field label={t('crosshair.basic.name')} htmlFor="xb-name">
            <input id="xb-name" className="input" value={name} maxLength={40} onChange={(e) => update(choice, e.target.value)} />
          </Field>
          <div className="row">
            <AsyncButton
              icon={SaveAll}
              variant="primary"
              disabled={name.trim() === ''}
              onRun={async () => {
                const n = name.trim()
                const id = newId(n)
                const r = await run(t('crosshair.saveAction'), () => invoke('crosshair:save', { id, name: n, spec }), t('crosshair.savedNew', { name: n }))
                if (r) onSaved(id, n)
              }}
            >
              {t('crosshair.basic.save')}
            </AsyncButton>
            {previewOnScreen ? (
              <Button icon={EyeOff} onClick={() => void run(t('crosshair.hide'), () => invoke('crosshair:hide'))}>
                {t('crosshair.basic.hide')}
              </Button>
            ) : (
              <AsyncButton
                icon={Eye}
                onRun={async () => {
                  onDraft(spec, name.trim())
                  await run(t('crosshair.showAction'), () => invoke('crosshair:preview', spec))
                }}
              >
                {t('crosshair.basic.show')}
              </AsyncButton>
            )}
          </div>
        </div>

        <div className="stack xh-controls">
          <div className="field">
            <span className="label">
              {t('crosshair.basic.shape')}
            </span>
            <Segmented<BasicShape>
              label={t('crosshair.basic.shape')}
              value={choice.shape}
              onChange={(shape) => update({ ...choice, shape, size: clampBasicSize(shape, choice.size) })}
              options={BASIC_SHAPES.map((s) => ({ value: s, label: shapeLabel(s) }))}
            />
          </div>
          <NumberField label={t('crosshair.basic.size')} value={choice.size} min={size.min} max={size.max} unit="px" onChange={(v) => update({ ...choice, size: v })} />
          {choice.shape !== 'dot' && (
            <NumberField label={t('crosshair.basic.thickness')} value={choice.thickness} min={BASIC_THICKNESS.min} max={BASIC_THICKNESS.max} unit="px" onChange={(v) => update({ ...choice, thickness: v })} />
          )}
          <div className="field">
            <span className="label" id="xb-colour-l">
              {t('crosshair.basic.colour')}
            </span>
            <div className="xh-swatches" role="group" aria-labelledby="xb-colour-l">
              {colors.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={`xh-swatch${c.key === 'accent' ? ' xb-accent' : ''}`}
                  style={{ background: c.hex }}
                  aria-label={c.label}
                  title={c.label}
                  aria-pressed={c.hex === choice.color}
                  onClick={() => update({ ...choice, color: c.hex })}
                />
              ))}
            </div>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {t('crosshair.basic.more')}
          </p>
        </div>
      </div>
    </Card>
  )
}
