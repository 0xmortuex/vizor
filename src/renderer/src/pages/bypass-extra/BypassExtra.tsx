import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { ZapretOverview } from '../../../../shared/zapret'
import { invoke } from '../../api'
import { useApp } from '../../state'
import { useT } from '../../i18n'
import { useSearchTab } from '../../search/tabs'
import { Notice, Segmented } from '../../components/ui'
import { More, Section as LytSection } from '../../components/ds' // pplay
import { Term } from '../../components/Term'
import { Autostart } from './Autostart'
import { Hostlists } from './Hostlists'
import { OtherStarters } from './OtherStarters'
import { ZapretFiles } from './ZapretFiles'

const SECTIONS = ['files', 'hostlists', 'autostart', 'others'] as const
type Section = (typeof SECTIONS)[number]

/** A translated sentence with one marked spot ("\u0001") where an element (a glossary term) goes. */
function around(text: string, node: ReactNode): ReactNode {
  const [before, after = ''] = text.split('\u0001')
  return (
    <>
      {before}
      {node}
      {after}
    </>
  )
}

export function useZapretOverview() {
  const { run } = useApp()
  const t = useT()
  const [overview, setOverview] = useState<ZapretOverview | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    const o = await run(t('bypass.extra.readStatus'), () => invoke('zapret:overview'))
    if (o) setOverview(o)
  }, [run, t])

  useEffect(() => {
    void reload()
  }, [reload])

  return { overview, reload }
}

export function BypassExtra({ overview, reload }: ReturnType<typeof useZapretOverview>): ReactNode {
  const t = useT()
  const [section, setSection] = useSearchTab<Section>('bypass', SECTIONS, 'files') // a fix button can open one
  return (
    <LytSection title={t('bypass.extra.title')} sub={t('pplay.bypass.sec.zapretSub')}>
      {/* pplay: the longer introduction behind More */}
      <div className="pplay-intro">
        <More title={t('bypass.extra.title')}>{around(t('bypass.extra.intro', { hostlists: '\u0001' }), <Term id="hostlist">{t('bypass.extra.introHostlists')}</Term>)}</More>
      </div>
      <Notice tone="warn" title={t('bypass.extra.oneToolTitle')}>
        {around(t('bypass.extra.oneToolText', { windivert: '\u0001' }), <Term id="windivert" />)}
      </Notice>
      <div style={{ margin: '12px 0' }}>
        <Segmented
          label={t('bypass.extra.sections')}
          value={section}
          onChange={setSection}
          options={[
            { value: 'files', label: t('bypass.extra.files') },
            { value: 'hostlists', label: t('bypass.extra.hostlists') },
            { value: 'autostart', label: t('bypass.extra.autostart') },
            { value: 'others', label: t('bypass.extra.others') }
          ]}
        />
      </div>
      {section === 'files' && <ZapretFiles overview={overview} reload={reload} />}
      {section === 'hostlists' && <Hostlists />}
      {section === 'autostart' && <Autostart overview={overview} reload={reload} />}
      {section === 'others' && <OtherStarters overview={overview} />}
    </LytSection>
  )
}
