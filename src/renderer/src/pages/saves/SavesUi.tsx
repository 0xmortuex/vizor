/**
 * saves: game save backups in the renderer (rules: src/shared/saves.ts). The wizard step ("Back up your game
 * saves after each session?"), the Settings card (the switch and the copies folder), each game's section (its
 * own choice, the save folder found, the last copy and Restore…) and the credit on Settings › About.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { FolderOpen, HardDriveDownload, RotateCcw } from 'lucide-react'
import type { GameProfile } from '../../../../shared/schemas'
import { agoText } from '../../../../shared/battery'
import { gameSaveChoice, KEEP_COPIES, savesOf, withGameSaveChoice, type FoundSaveGame, type GameSaveChoice, type GameSaves, type SaveFileKind, type SavesSettings, type SavesSnapshot } from '../../../../shared/saves'
import type { Translate } from '../../../../shared/i18n'
import { invoke } from '../../api'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { nodeMark, withNodes } from '../../overlay-view'
import { AsyncButton, Badge, Button, Card, CheckRow, Modal, Notice, Spinner, SwitchRow } from '../../components/ui'
import { Rows, Section, SettingRow } from '../../components/ds'

type Fmt = ReturnType<typeof useI18n>['fmt']

function sizeText(bytes: number, t: Translate, fmt: Fmt): string {
  const gb = bytes / 1024 ** 3
  if (gb >= 1) return t('saves.size.gb', { n: fmt.number(gb, { maximumFractionDigits: 1 }) })
  return t('saves.size.mb', { n: fmt.number(Math.max(bytes / 1024 ** 2, 0.1), { maximumFractionDigits: bytes < 10 * 1024 ** 2 ? 1 : 0 }) })
}

/** Saves the `saves` setting. */
function useSaveSettings(): (label: string, next: SavesSettings) => Promise<unknown> {
  const { run } = useApp()
  return useCallback((label, next) => run(label, () => invoke('settings:update', { saves: next })), [run])
}

function useSavesSnapshot(): [SavesSnapshot | null, () => Promise<void>] {
  const [snap, setSnap] = useState<SavesSnapshot | null>(null)
  const load = useCallback(async () => setSnap(await invoke('saves:get')), [])
  useEffect(() => void load(), [load])
  return [snap, load]
}

/** "Change…": pick the copies folder and save it. */
function ChangeFolderButton({ current, onChanged }: { current: SavesSettings; onChanged: () => Promise<void> }): ReactNode {
  const { run, info } = useApp()
  const { t } = useI18n()
  const save = useSaveSettings()
  return (
    <AsyncButton
      icon={FolderOpen}
      disabled={info.safeMode}
      onRun={async () => {
        const dir = await run(t('saves.settings.pickRun'), () => invoke('saves:pickFolder'))
        if (!dir) return
        await save(t('saves.settings.saveRun'), { ...current, dir })
        await onChanged()
      }}
    >
      {t('saves.settings.change')}
    </AsyncButton>
  )
}

// ---------------------------------------------------------------------------------------------- the wizard step

export function SavesWizardStep({ onAnswered }: { onAnswered: () => void }): ReactNode {
  const { data, run } = useApp()
  const { t, fmt } = useI18n()
  const [snap, reload] = useSavesSnapshot()
  const [found, setFound] = useState<FoundSaveGame[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const current = savesOf(data.settings)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        await invoke('saves:loadList')
        const f = await invoke('saves:found')
        if (live) setFound(f)
      } catch (err) {
        if (live) setFailed((err as Error).message)
      }
    })()
    return () => {
      live = false
    }
  }, [])

  const answer = async (on: boolean): Promise<void> => {
    const r = await run(t('saves.wizard.run'), () => invoke('settings:update', { saves: { ...current, on } }))
    if (r) onAnswered()
  }
  const names = found?.slice(0, 3).map((g) => g.name).join(', ') ?? ''
  const shown = found && found.length > 3 ? t('saves.wizard.more', { names, n: found.length - 3 }) : names

  return (
    <div className="stack">
      {failed && <Notice tone="danger" title={t('saves.wizard.listFailed')}>{failed}</Notice>}
      <Card>
        <Rows>
          <SettingRow title={t('saves.wizard.where')} desc={snap?.dirLabel ?? ''}>
            <ChangeFolderButton current={current} onChanged={reload} />
          </SettingRow>
          <SettingRow
            title={t('saves.wizard.found')}
            desc={found === null ? (failed ? '' : t('saves.wizard.looking')) : found.length === 0 ? t('saves.wizard.noneFound') : t('saves.wizard.foundList', { names: shown, size: sizeText(found.reduce((s, g) => s + g.bytes, 0) * KEEP_COPIES, t, fmt) })}
          >
            {found === null && !failed ? <Spinner label={t('saves.wizard.looking')} /> : <span />}
          </SettingRow>
        </Rows>
      </Card>
      <div className="btn-row">
        <AsyncButton variant="primary" icon={HardDriveDownload} onRun={() => answer(true)}>
          {t('saves.wizard.yes')}
        </AsyncButton>
        <AsyncButton onRun={() => answer(false)}>{t('saves.wizard.no')}</AsyncButton>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------- Settings

export function SavesSettingsCard(): ReactNode {
  const { data, run } = useApp()
  const { t, fmt } = useI18n()
  const save = useSaveSettings()
  const [snap, reload] = useSavesSnapshot()
  const current = savesOf(data.settings)
  const list = snap?.list
  const listLine =
    !list ? '' : list.state === 'failed' ? t('saves.settings.listFailed', { error: list.error ?? '' }) : list.state === 'none' ? t('saves.settings.listNone') : list.fetchedAt ? t('saves.settings.list', { count: list.games, date: fmt.date(Date.parse(list.fetchedAt)) }) : t('saves.settings.listFixture', { count: list.games })
  return (
    <Section title={t('saves.settings.sec')} sub={t('saves.settings.secSub')}>
      <Card title={t('saves.settings.title')} icon={HardDriveDownload} searchId="saves.settings">
        <div className="stack">
          <SwitchRow
            title={t('saves.settings.switch')}
            desc={t('saves.settings.switchDesc')}
            checked={current.on}
            onChange={(on) =>
              void (async () => {
                await save(t('saves.settings.saveRun'), { ...current, on })
                if (on) await run(t('saves.settings.loadRun'), () => invoke('saves:loadList'))
                await reload()
              })()
            }
          />
          <Rows>
            <SettingRow title={t('saves.settings.where')} desc={snap?.dirLabel ?? ''}>
              <ChangeFolderButton current={current} onChanged={reload} />
            </SettingRow>
          </Rows>
          {list?.state === 'failed' ? <Notice tone="danger">{listLine}</Notice> : <p className="small muted">{listLine}</p>}
        </div>
      </Card>
    </Section>
  )
}

/** Settings › About: where the save locations come from. */
export function SavesCredit(): ReactNode {
  const { t } = useI18n()
  return (
    <p className="muted small" style={{ margin: 0 }}>
      {withNodes(t('saves.about.credit', { ludusavi: nodeMark('ludusavi'), pcgw: nodeMark('pcgw') }), {
        ludusavi: (
          <a href="https://github.com/mtkennerly/ludusavi-manifest" target="_blank" rel="noreferrer">
            Ludusavi
          </a>
        ),
        pcgw: (
          <a href="https://www.pcgamingwiki.com/" target="_blank" rel="noreferrer">
            PCGamingWiki
          </a>
        )
      })}
    </p>
  )
}

// ---------------------------------------------------------------------------------------------- a game's page

function RestoreModal({ game, saves, running, onClose, onRestored }: { game: GameProfile; saves: GameSaves; running: boolean; onClose: () => void; onRestored: (g: GameSaves) => void }): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const [chosen, setChosen] = useState<string | null>(null)
  // as in the mockup: saves ticked, settings not
  const [withSaves, setWithSaves] = useState(true)
  const [withSettings, setWithSettings] = useState(false)
  const copy = saves.copies.find((c) => c.id === chosen) ?? null
  const kinds: SaveFileKind[] = copy ? [...(withSaves && copy.saves > 0 ? (['save'] as const) : []), ...(withSettings && copy.settings > 0 ? (['config'] as const) : [])] : []
  return (
    <Modal
      title={t('saves.restore.title', { game: game.name })}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('saves.restore.cancel')}</Button>
          <AsyncButton
            variant="danger"
            icon={RotateCcw}
            disabled={chosen === null || kinds.length === 0 || running}
            onRun={async () => {
              if (chosen === null) return
              const r = await run(t('saves.restore.run'), () => invoke('saves:restore', game.id, chosen, kinds), t('saves.restore.done'))
              if (r) onRestored(r)
            }}
          >
            {t('saves.restore.confirm')}
          </AsyncButton>
        </>
      }
    >
      <div className="stack">
        <p>{t('saves.restore.text')}</p>
        {running && <Notice tone="warn">{t('saves.restore.running', { game: game.name })}</Notice>}
        <fieldset className="stack">
          <legend className="small muted">{t('saves.restore.copies')}</legend>
          {saves.copies.map((c) => (
            <div key={c.id} className="check-row">
              <input id={`saves-${game.id}-${c.id}`} type="radio" name={`saves-${game.id}`} checked={chosen === c.id} onChange={() => setChosen(c.id)} />
              <label htmlFor={`saves-${game.id}-${c.id}`}>
                <span className="check-title">
                  {fmt.date(Date.parse(c.at), { dateStyle: 'medium', timeStyle: 'short' })} {c.reason === 'before-restore' && <Badge>{t('saves.restore.safety')}</Badge>}
                </span>
                <span className="check-desc">
                  {t('saves.restore.files', { count: c.files })} · {sizeText(c.bytes, t, fmt)}
                </span>
              </label>
            </div>
          ))}
        </fieldset>
        {copy && (
          <fieldset className="stack">
            <legend className="small muted">{t('saves.restore.what')}</legend>
            <CheckRow label={t('saves.restore.saves', { count: copy.saves })} checked={withSaves && copy.saves > 0} disabled={copy.saves === 0} onChange={setWithSaves} />
            <CheckRow label={t('saves.restore.settings', { count: copy.settings })} checked={withSettings && copy.settings > 0} disabled={copy.settings === 0} onChange={setWithSettings} />
          </fieldset>
        )}
      </div>
    </Modal>
  )
}

export function GameSavesSection({ game, running }: { game: GameProfile; running: boolean }): ReactNode {
  const { data, run } = useApp()
  const { t, fmt } = useI18n()
  const save = useSaveSettings()
  const [saves, setSaves] = useState<GameSaves | null>(null)
  const [restoring, setRestoring] = useState(false)
  const current = savesOf(data.settings)
  const choice = gameSaveChoice(current, game.id)

  const load = useCallback(() => run(t('saves.game.loadRun'), async () => setSaves(await invoke('saves:game', game.id))), [run, t, game.id])
  // read again when the game closes (a new copy) or the setting changes
  useEffect(() => void load(), [load, running, current.on])

  const last = saves?.copies[0]
  const folderLine = !saves ? '' : saves.entry === null ? (current.on || choice === 'on' ? t('saves.game.unknown') : t('saves.game.noList')) : saves.folders.length > 0 ? t('saves.game.folder', { folder: saves.folders.join(', ') }) : t('saves.game.noFolder')
  const copiesLine = !saves ? '' : last ? [t('saves.game.last', { ago: agoText(Date.parse(last.at), Date.now(), t) }), t('saves.game.copies', { count: saves.copies.length }), sizeText(saves.bytes, t, fmt)].join(' · ') : t('saves.game.none')

  return (
    <Section title={t('saves.game.sec')} sub={t('saves.game.secSub')}>
      <Card>
        <Rows>
          <SettingRow icon={HardDriveDownload} tint="play" title={t('saves.game.choice')} desc={folderLine}>
            <select
              className="input"
              aria-label={t('saves.game.choice')}
              value={choice}
              onChange={(e) => void save(t('saves.game.saveRun'), withGameSaveChoice(current, game.id, e.target.value as GameSaveChoice))}
            >
              <option value="follow">{t('saves.game.follow', { state: current.on ? t('saves.game.followOn') : t('saves.game.followOff') })}</option>
              <option value="on">{t('saves.game.on')}</option>
              <option value="off">{t('saves.game.off')}</option>
            </select>
          </SettingRow>
          <SettingRow icon={RotateCcw} tint="play" title={copiesLine}>
            <Button disabled={!saves || saves.copies.length === 0 || running} onClick={() => setRestoring(true)}>
              {t('saves.game.restore')}
            </Button>
          </SettingRow>
        </Rows>
      </Card>
      {restoring && saves && (
        <RestoreModal
          game={game}
          saves={saves}
          running={running}
          onClose={() => setRestoring(false)}
          onRestored={(g) => {
            setSaves(g)
            setRestoring(false)
          }}
        />
      )}
    </Section>
  )
}
