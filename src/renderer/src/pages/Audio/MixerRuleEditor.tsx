/**
 * The mixer's rule of one game ("when it runs: this app at this volume, that app muted"). volmerge: used by
 * Audio › App volumes and by a game's "When I play this game" panel; both save through mixer:saveRule,
 * so both show the same rule.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { setsVolume, type MixerApp, type MixerRuleEntry } from '../../../../shared/mixer' // appout: setsVolume
import { Badge, Button } from '../../components/ui'
import { useI18n } from '../../i18n'
import { useAppOutOutputs } from './appout-devices' // appout
import './mixer-rule.css'

/** The rule of one game: "when it runs: this app at this volume, that app muted". Saved with the button. */
export function RuleEditor({
  gameId,
  gameName,
  saved,
  apps,
  onSave
}: {
  gameId: string
  gameName: string
  saved: MixerRuleEntry[]
  apps: MixerApp[]
  onSave: (gameId: string, entries: MixerRuleEntry[] | null) => void
}): ReactNode {
  const { t, fmt } = useI18n()
  const [rows, setRows] = useState<MixerRuleEntry[]>(saved)
  const [adding, setAdding] = useState('')
  const outputs = useAppOutOutputs() // appout
  const savedKey = JSON.stringify(saved)
  // The rule can be changed from the other page (or by a migration): show what is saved when it changes.
  useEffect(() => setRows(JSON.parse(savedKey) as MixerRuleEntry[]), [savedKey])
  const dirty = JSON.stringify(rows) !== savedKey
  const listId = `mx-apps-${gameId}`
  const add = (): void => {
    const exe = adding.trim().toLowerCase()
    if (exe === '' || rows.some((r) => r.app === exe)) return
    setRows([...rows, { app: exe, volume: 50 }])
    setAdding('')
  }
  return (
    <div className="mixer-rule">
      <div className="mixer-rule-head">
        <strong>{gameName}</strong>
        {saved.length > 0 ? <Badge tone="ok">{t('audio.mixer.ruleOn')}</Badge> : <span className="small muted">{t('audio.mixer.noRule')}</span>}
      </div>
      {rows.map((r, i) => (
        <div key={r.app} className="mixer-rule-line">
          <span className="mixer-rule-app">{r.app}</span>
          <label className="small">
            {t('audio.mixer.volume')}{' '}
            <select
              className="input"
              aria-label={t('audio.mixer.volumeFor', { app: r.app })}
              value={r.volume === undefined ? '' : String(r.volume)}
              onChange={(e) => {
                const { volume: _v, ...rest } = r
                void _v
                setRows(rows.map((x, j) => (j === i ? (e.target.value === '' ? rest : { ...rest, volume: Number(e.target.value) }) : x)))
              }}
            >
              <option value="">{t('audio.mixer.leave')}</option>
              {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((n) => (
                <option key={n} value={n}>
                  {fmt.percent(n)}
                </option>
              ))}
            </select>
          </label>
          <label className="small">
            {t('audio.mixer.muteLabel')}{' '}
            <select
              className="input"
              aria-label={t('audio.mixer.muteFor', { app: r.app })}
              value={r.mute === undefined ? '' : r.mute ? 'mute' : 'unmute'}
              onChange={(e) => {
                const { mute: _m, ...rest } = r
                void _m
                setRows(rows.map((x, j) => (j === i ? (e.target.value === '' ? rest : { ...rest, mute: e.target.value === 'mute' }) : x)))
              }}
            >
              <option value="">{t('audio.mixer.leave')}</option>
              <option value="mute">{t('audio.mixer.muteIt')}</option>
              <option value="unmute">{t('audio.mixer.unmute')}</option>
            </select>
          </label>
          {/* appout: begin (the app's own output device while the game runs) */}
          <label className="small">
            {t('appout.rule.output')}{' '}
            <select
              className="input mixer-rule-output"
              aria-label={t('appout.rule.outputFor', { app: r.app })}
              value={r.output?.id ?? ''}
              disabled={outputs.devices.length === 0 && r.output === undefined}
              onChange={(e) => {
                const { output: _o, ...rest } = r
                void _o
                const d = outputs.devices.find((x) => x.id === e.target.value)
                setRows(rows.map((x, j) => (j === i ? (d ? { ...rest, output: { id: d.id, name: d.name.slice(0, 120) } } : rest) : x)))
              }}
            >
              <option value="">{t('audio.mixer.leave')}</option>
              {outputs.devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
              {r.output && !outputs.devices.some((d) => d.id === r.output?.id) && <option value={r.output.id}>{t('appout.rule.missing', { name: r.output.name })}</option>}
            </select>
          </label>
          {/* appout: end */}
          <Button size="small" variant="ghost" icon={Trash2} iconOnly aria-label={t('audio.mixer.removeFromRule', { app: r.app })} onClick={() => setRows(rows.filter((_, j) => j !== i))} />
          {!setsVolume(r) && r.output === undefined && <span className="small muted">{t('audio.mixer.chooseOne')}</span>} {/* appout: or an output device */}
        </div>
      ))}
      {rows.some((r) => r.output !== undefined) && outputs.problem !== null && <p className="small muted" style={{ margin: '4px 0 0' }}>{t('appout.rule.problem', { problem: outputs.problem })}</p>} {/* appout */}
      <div className="mixer-rule-add">
        <input
          className="input"
          list={listId}
          placeholder={t('audio.mixer.programPlaceholder')}
          aria-label={t('audio.mixer.addTo', { game: gameName })}
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add()
          }}
        />
        <datalist id={listId}>
          {apps
            .filter((a) => a.protectedReason === null)
            .map((a) => (
              <option key={a.exe} value={a.exe}>
                {a.name}
              </option>
            ))}
        </datalist>
        <Button size="small" icon={Plus} onClick={add} disabled={adding.trim() === ''}>
          {t('audio.mixer.addProgram')}
        </Button>
        <Button size="small" variant="primary" disabled={!dirty || rows.some((r) => !setsVolume(r) && r.output === undefined)} /* appout: or an output device */ onClick={() => onSave(gameId, rows.length === 0 ? null : rows)}>
          {t('audio.mixer.saveRule')}
        </Button>
      </div>
    </div>
  )
}
