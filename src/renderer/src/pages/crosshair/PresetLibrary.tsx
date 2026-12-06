import { useState, type ReactNode } from 'react'
import { Check, ClipboardCopy, Copy, Eye, LibraryBig, Pencil, Trash2, Wand2 } from 'lucide-react'
import { crosshairName, crosshairStyleLabel, STOCK_CROSSHAIRS } from '../../../../shared/crosshair-presets'
import type { CrosshairSpec, UserCrosshair } from '../../../../shared/schemas'
import { invoke } from '../../api'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { AsyncButton, Badge, Button, Card, Field, Modal } from '../../components/ui'
import { CrosshairThumb } from '../../components/CrosshairGame'
import { Level, useLevel } from '../../levels'
import { ShareCodePanel } from './ShareCode'

interface Entry {
  id: string
  name: string
  spec: CrosshairSpec
  stock: boolean
}

function IconButton({ label, icon: Icon, onClick, disabled }: { label: string; icon: typeof Eye; onClick: () => void; disabled?: boolean }): ReactNode {
  return <Button size="small" variant="ghost" iconOnly icon={Icon} aria-label={label} title={label} disabled={disabled} onClick={onClick} />
}

export function PresetLibrary({
  onEdit,
  onImported,
  newId,
  current,
  onShowShared
}: {
  /** Load a crosshair into the designer. `saved` is false for stock ones (they are copied, not edited). */
  onEdit: (e: { id: string; name: string; spec: CrosshairSpec; stock: boolean }) => void
  onImported: (name: string, spec: CrosshairSpec) => void
  newId: (name: string) => string
  /** What the designer holds right now (for "save as a file"). */
  current: { name: string; spec: CrosshairSpec }
  /** uxfix: the share-code panel's "Show on screen". */
  onShowShared: (name: string, spec: CrosshairSpec) => Promise<void>
}): ReactNode {
  const t = useT()
  const { data, run } = useApp()
  const { allows } = useLevel() // xhairbasic
  const [undo, setUndo] = useState<UserCrosshair | null>(null)
  const [renaming, setRenaming] = useState<UserCrosshair | null>(null)
  const [renameText, setRenameText] = useState('')
  const defaultId = data.settings.crosshair.defaultPresetId

  const entries: Entry[] = [
    ...data.crosshairs.map((c) => ({ id: c.id, name: c.name, spec: c.spec, stock: false })),
    ...STOCK_CROSSHAIRS.map((c) => ({ id: c.id, name: crosshairName(c, t), spec: c.spec, stock: true }))
  ]
  const setDefault = (id: string): void => {
    void run(t('crosshair.lib.setDefault'), () => invoke('settings:update', { crosshair: { ...data.settings.crosshair, defaultPresetId: id } }), t('crosshair.lib.defaultSet'))
  }
  const copyCode = (spec: CrosshairSpec): Promise<unknown> =>
    run(
      t('crosshair.lib.copyCode'),
      async () => {
        const code = await invoke('crosshair:encode', spec)
        await invoke('crosshair:copy', code)
      },
      t('crosshair.lib.codeCopied')
    )
  const remove = (c: UserCrosshair): void => {
    void run(t('crosshair.lib.delete'), () => invoke('crosshair:delete', c.id)).then((r) => {
      if (r) setUndo(c)
    })
  }

  return (
    <Card searchId="p.display.crosshair.presetlibrary.crosshair.lib.title" title={t('crosshair.lib.title')} icon={LibraryBig} className="span-all">
      <div className="stack">
        {undo && (
          <div className="notice" role="status">
            <Trash2 size={18} aria-hidden="true" />
            <div className="notice-body">
              <strong>{t('crosshair.lib.deleted', { name: undo.name })}</strong>
              <div className="row" style={{ marginTop: 6 }}>
                <AsyncButton
                  size="small"
                  variant="primary"
                  onRun={async () => {
                    const r = await run(t('crosshair.lib.undoAction'), () => invoke('crosshair:save', undo), t('crosshair.lib.back', { name: undo.name }))
                    if (r) setUndo(null)
                  }}
                >
                  {t('crosshair.lib.undo')}
                </AsyncButton>
                <Button size="small" variant="ghost" onClick={() => setUndo(null)}>
                  {t('common.dismiss')}
                </Button>
              </div>
            </div>
          </div>
        )}

        <h3 className="xh-h">{t('crosshair.yourCrosshairs')}</h3>
        {data.crosshairs.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>
            {t(allows('advanced') ? 'crosshair.lib.none' : 'crosshair.basic.libNone') /* xhairbasic */}
          </p>
        ) : null}
        <ul className="xh-list" aria-label={t('crosshair.yourCrosshairs')}>
          {entries
            .filter((e) => !e.stock)
            .map((e) => (
              <PresetItem key={e.id} e={e} isDefault={e.id === defaultId} onEdit={onEdit} onDefault={setDefault} onCopy={copyCode} run={run}>
                <IconButton
                  label={t('crosshair.lib.duplicate', { name: e.name })}
                  icon={Copy}
                  onClick={() => {
                    const copyName = t('crosshair.lib.copyName', { name: e.name })
                    void run(t('crosshair.lib.duplicateAction'), () => invoke('crosshair:save', { id: newId(copyName), name: copyName.slice(0, 40), spec: e.spec }), t('crosshair.lib.duplicated', { name: copyName }))
                  }}
                />
                <IconButton
                  label={t('crosshair.lib.rename', { name: e.name })}
                  icon={Pencil}
                  onClick={() => {
                    const c = data.crosshairs.find((x) => x.id === e.id)
                    if (c) {
                      setRenaming(c)
                      setRenameText(c.name)
                    }
                  }}
                />
                <IconButton
                  label={t('crosshair.lib.deleteItem', { name: e.name })}
                  icon={Trash2}
                  onClick={() => {
                    const c = data.crosshairs.find((x) => x.id === e.id)
                    if (c) remove(c)
                  }}
                />
              </PresetItem>
            ))}
        </ul>

        <h3 className="xh-h">{t('crosshair.stockCrosshairs')}</h3>
        <ul className="xh-list" aria-label={t('crosshair.stockCrosshairs')}>
          {entries
            .filter((e) => e.stock)
            .map((e) => (
              <PresetItem key={e.id} e={e} isDefault={e.id === defaultId} onEdit={onEdit} onDefault={setDefault} onCopy={copyCode} run={run} />
            ))}
        </ul>

        <div className="divider" />
        <h3 className="xh-h">{t('crosshair.lib.share')}</h3>
        <ShareCodePanel current={current} newId={newId} onOpenInDesigner={onImported} onShow={onShowShared} />
      </div>

      {renaming && (
        <Modal
          title={t('crosshair.lib.renameTitle', { name: renaming.name })}
          onClose={() => setRenaming(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRenaming(null)}>
                {t('crosshair.lib.cancel')}
              </Button>
              <AsyncButton
                variant="primary"
                icon={Check}
                disabled={renameText.trim() === ''}
                onRun={async () => {
                  const r = await run(t('crosshair.lib.renameAction'), () => invoke('crosshair:save', { ...renaming, name: renameText.trim() }), t('crosshair.lib.renamed'))
                  if (r) setRenaming(null)
                }}
              >
                {t('crosshair.lib.renameAction')}
              </AsyncButton>
            </>
          }
        >
          <Field label={t('crosshair.lib.newName')} htmlFor="xh-rename">
            <input id="xh-rename" className="input" value={renameText} maxLength={40} onChange={(e) => setRenameText(e.target.value)} />
          </Field>
        </Modal>
      )}
    </Card>
  )
}

function PresetItem({
  e,
  isDefault,
  onEdit,
  onDefault,
  onCopy,
  run,
  children
}: {
  e: Entry
  isDefault: boolean
  onEdit: (e: Entry) => void
  onDefault: (id: string) => void
  onCopy: (spec: CrosshairSpec) => Promise<unknown>
  run: ReturnType<typeof useApp>['run']
  children?: ReactNode
}): ReactNode {
  const t = useT()
  const { allows } = useLevel()
  return (
    <li className="xh-item">
      <CrosshairThumb spec={e.spec} />
      <div className="xh-item-main">
        <span className="xh-item-name">{e.name}</span>
        <div className="row xh-item-badges">
          {isDefault && <Badge tone="accent">{t('crosshair.lib.defaultBadge')}</Badge>}
          <span className="faint small">{crosshairStyleLabel(e.spec.style, t)}</span>
        </div>
        <Level min="debug">
          <span className="faint small xc-id">{t('crosshair.xc.id', { id: e.id })}</span>
        </Level>
        <div className="row xh-item-actions" role="group" aria-label={t('crosshair.lib.actions', { name: e.name })}>
          {allows('advanced') && <IconButton label={e.stock ? t('crosshair.lib.useStock', { name: e.name }) : t('crosshair.lib.edit', { name: e.name })} icon={Wand2} onClick={() => onEdit(e)} />}
          <IconButton label={t('crosshair.lib.showItem', { name: e.name })} icon={Eye} onClick={() => void run(t('crosshair.showAction'), () => invoke('crosshair:show', e.id))} />
          <IconButton label={t('crosshair.lib.makeDefault', { name: e.name })} icon={Check} disabled={isDefault} onClick={() => onDefault(e.id)} />
          <IconButton label={t('crosshair.lib.copyItemCode', { name: e.name })} icon={ClipboardCopy} onClick={() => void onCopy(e.spec)} />
          {children}
        </div>
      </div>
    </li>
  )
}
