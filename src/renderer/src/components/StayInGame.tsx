// stayingame: a game's "While this game is in front" switches (all off until turned on)
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowBigUp, Keyboard, Monitor } from 'lucide-react'
import { buildAcProfile, presetForGame } from '../../../shared/acgate'
import type { GameProfile } from '../../../shared/schemas'
import type { StayChoice } from '../../../shared/stayingame'
import { invoke } from '../api'
import { errorMessage } from '../errors'
import { useT } from '../i18n'
import { useApp } from '../state'
import { Card, Switch } from './ui'
import { Rows, Section, SettingRow } from './ds'
import { readPresets, readTable } from './AntiCheatPanel'

/** true: a kernel anti-cheat is documented for the game (the Windows key stays untouched); a string: the list could not be read. */
function useKernelAc(game: GameProfile): boolean | string | null {
  const t = useT()
  const [kernel, setKernel] = useState<boolean | string | null>(null)
  useEffect(() => {
    let alive = true
    Promise.all([readTable(), readPresets()]).then(
      ([table, presets]) => alive && setKernel(buildAcProfile(presetForGame(presets, game), table, t).kernel === true),
      (e: unknown) => alive && setKernel(errorMessage(e))
    )
    return () => {
      alive = false
    }
  }, [game, t])
  return kernel
}

export function GameStayInGame({ game }: { game: GameProfile }): ReactNode {
  const { run } = useApp()
  const t = useT()
  const kernel = useKernelAc(game)
  const c = game.stayInGame ?? {}
  const save = (patch: StayChoice): void => {
    void run(t('games.save'), () => invoke('games:save', { ...game, stayInGame: { ...c, ...patch } }))
  }
  const label = (what: string): string => t('games.stay.switchLabel', { what, game: game.name })
  const winKeyBlocked = kernel !== false
  const winKeyDesc = kernel === true ? t('games.stay.winKeyKernel', { game: game.name }) : typeof kernel === 'string' ? t('games.stay.winKeyCheckFailed', { error: kernel }) : kernel === null ? t('games.stay.winKeyChecking') : t('games.stay.winKeySub')
  return (
    <Section title={t('games.stay.title')} sub={t('games.stay.sub')}>
      <Card>
        <Rows>
          <SettingRow icon={Monitor} tint="play" title={t('games.stay.mouse')} desc={t('games.stay.mouseSub')}>
            <Switch label={label(t('games.stay.mouse'))} checked={c.keepMouse === true} onChange={(v) => save({ keepMouse: v })} />
          </SettingRow>
          <SettingRow icon={Keyboard} tint="play" title={t('games.stay.winKey')} desc={winKeyDesc}>
            <Switch label={label(t('games.stay.winKey'))} checked={c.noWinKey === true && !winKeyBlocked} disabled={winKeyBlocked} onChange={(v) => save({ noWinKey: v })} />
          </SettingRow>
          <SettingRow icon={ArrowBigUp} tint="play" title={t('games.stay.sticky')} desc={t('games.stay.stickySub')}>
            <Switch label={label(t('games.stay.sticky'))} checked={c.noStickyKeys === true} onChange={(v) => save({ noStickyKeys: v })} />
          </SettingRow>
        </Rows>
      </Card>
    </Section>
  )
}
