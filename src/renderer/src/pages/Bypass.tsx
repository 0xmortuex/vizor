import { Level } from '../levels'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FileDown, Plus, Save, ScrollText, ShieldCheck, Trash } from 'lucide-react'
import type { BypassProfile } from '../../../shared/schemas'
import type { LogLine } from '../../../shared/types'
import { DEPS, type DepStatus } from '../../../shared/deps'
import type { Translate } from '../../../shared/i18n'
import { findErrorFix, invoke, on } from '../api'
import { useApp, useNow } from '../state'
import { AsyncButton, Badge, Button, Card, Field, Notice, Segmented } from '../components/ui'
import { HelpLine, Page, PageHeader, PageHero, Section, type HeroTone } from '../components/ds' // pplay
import { BYPASS_TEST_NAMES, BYPASS_TEST_SERVICES, serviceReachable, type BypassTestService } from '../../../shared/bypass-test'
import './pplay/pplay.css' // pplay
import { BypassBadge } from '../components/status'
import { slug } from '../format'
import { useI18n, useT } from '../i18n'
// zapret: begin
import { BypassExtra, useZapretOverview } from './bypass-extra/BypassExtra'
// zapret: end
import { HelperSetupButton } from '../components/HelperSetupButton'
import { DependencyCard } from '../components/DependencyCard' // deps
import { BypassAutoCard } from './bypass-auto/BypassAutoCard' // dashwarn

function useBypassLog(): LogLine[] {
  const { run } = useApp()
  const t = useT()
  const [lines, setLines] = useState<LogLine[]>([])
  useEffect(() => {
    let alive = true
    void run(t('bypass.log.title'), () => invoke('bypass:logs')).then((l) => alive && l && setLines(l))
    const off = on('bypass:log', (line) => setLines((prev) => [...prev.slice(-999), line]))
    return () => {
      alive = false
      off()
    }
  }, [run, t])
  return lines
}

function LogView({ lines }: { lines: LogLine[] }): ReactNode {
  const { t, fmt } = useI18n()
  const [filter, setFilter] = useState<'all' | 'winws' | 'app'>('all')
  const ref = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const shown = lines.filter((l) => filter === 'all' || (filter === 'app' ? l.stream === 'app' : l.stream !== 'app'))
  useEffect(() => {
    const el = ref.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [shown.length])
  return (
    <div className="stack">
      <Segmented
        label={t('bypass.log.filter')}
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: t('bypass.log.all') },
          { value: 'winws', label: t('bypass.log.winws') },
          { value: 'app', label: t('bypass.log.app') }
        ]}
      />
      <div
        className="log"
        ref={ref}
        role="log"
        aria-label={t('bypass.log.aria')}
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
      >
        {shown.length === 0 ? (
          <span className="faint">{t('bypass.log.empty')}</span>
        ) : (
          shown.map((l, i) => (
            <div key={`${l.at}-${i}`} className="line">
              <span className="time">{fmt.time(l.at, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              <span className={l.stream === 'stdout' ? '' : l.stream}>{l.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

/** How long the bypass has run: "1h 05m" / "4m 09s". */
function uptime(t: Translate, startedAt: string | null, now: number): string {
  if (!startedAt) return '-'
  const s = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h > 0 ? t('bypass.page.uptimeHours', { h, m: String(m).padStart(2, '0') }) : t('bypass.page.uptimeMinutes', { m, s: String(sec).padStart(2, '0') })
}

export function BypassPage(): ReactNode {
  const { data, status, run, info } = useApp()
  const { t, fmt } = useI18n()
  const now = useNow()
  const lines = useBypassLog()
  const [selectedId, setSelectedId] = useState<string>(data.bypassProfiles[0]?.id ?? '')
  const selected = data.bypassProfiles.find((p) => p.id === selectedId) ?? null
  const [draft, setDraft] = useState<{ name: string; args: string } | null>(null)
  const [batName, setBatName] = useState('roblox.bat')
  const b = status.bypass
  // zapret: begin
  const { overview, reload } = useZapretOverview()
  const noZapret = overview?.bundle.settingsPointsHere && overview.bundle.record === null
  const [showReceipt, setShowReceipt] = useState(false)
  // Zapret was imported once but its files are gone or changed (often an antivirus): the download is offered again.
  const [zapretBroken, setZapretBroken] = useState(false)
  // A download started from an error's "Download Zapret" button: its progress and the files to confirm are in the card.
  const [zapretBusy, setZapretBusy] = useState(false)
  useEffect(() => {
    const take = (s: DepStatus): void => {
      if (s.id === 'zapret' && s.phase !== 'idle' && s.phase !== 'installed') setZapretBusy(true)
    }
    void run(DEPS.zapret.name, async () => take(await invoke('deps:status', 'zapret')))
    return on('deps:state', take)
  }, [run])
  const failure = b.state === 'error' ? b.message : null
  useEffect(() => {
    let live = true
    setZapretBroken(false)
    if (failure) void findErrorFix(failure).then((f) => live && setZapretBroken(f.id === 'zapretGet' || f.id === 'zapretAgain'))
    return () => {
      live = false
    }
  }, [failure])
  // zapret: end
  const [test, setTest] = useState<{ at: number; results: { service: BypassTestService; ok: boolean }[] } | null>(null)
  // The result belongs to the bypass as it was tested: a start, stop or profile change drops it, also one still on its way.
  const testEpoch = useRef(0)
  useEffect(() => {
    testEpoch.current += 1
    setTest(null)
  }, [b.state, b.profileId])
  const runTest = async (): Promise<void> => {
    const epoch = testEpoch.current
    const r = await run(t('bypass.page.testRun'), async () => {
      const results = await Promise.all(BYPASS_TEST_SERVICES.map(async (service) => ({ service, ok: serviceReachable(await invoke('netfix:check', { kind: service }), service) })))
      return { at: Date.now(), results }
    })
    if (r && epoch === testEpoch.current) setTest(r)
  }

  useEffect(() => {
    setDraft(selected ? { name: selected.name, args: selected.args.join('\n') } : null)
  }, [selected])

  const draftProfile = (): BypassProfile | null =>
    selected && draft
      ? {
          id: selected.id,
          name: draft.name.trim(),
          args: draft.args
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter((s) => s !== ''),
          builtIn: selected.builtIn
        }
      : null
  const dirty = selected !== null && draft !== null && (draft.name !== selected.name || draft.args !== selected.args.join('\n'))

  const newProfile = async (): Promise<void> => {
    const base = 'custom'
    let id = base
    for (let i = 2; data.bypassProfiles.some((p) => p.id === id); i++) id = `${base}-${i}`
    const r = await run(t('bypass.page.newProfileRun'), () =>
      invoke('bypass:saveProfile', { id, name: t('bypass.page.customProfileName'), args: ['--wf-tcp=443', '--filter-tcp=443', '--hostlist=list.txt', '--dpi-desync=fake,split2'], builtIn: false })
    )
    if (r) setSelectedId(id)
  }

  const running = b.state === 'running'
  const startBlocked = b.state === 'external' || b.state === 'starting' || b.state === 'stopping' || info.safeMode || status.helper.state === 'not-installed'

  // pplay: the hero is the selected profile's state with Start / Stop (moved here from the editor's head)
  const selectedState = selected && (b.profileId === selected.id || b.state === 'external') ? b : { ...b, state: 'stopped' as const }
  const heroTone: HeroTone = selectedState.state === 'running' ? 'ok' : selectedState.state === 'error' ? 'danger' : selectedState.state === 'external' ? 'warn' : 'accent'
  const selectedRuns = running && selected !== null && b.profileId === selected.id
  return (
    <Page>
      <PageHeader title={t('shell.nav.bypass')} description={t('pplay.bypass.sub')} />
      <PageHero
        label={t('pplay.bypass.hero.label')}
        icon={ShieldCheck}
        tone={heroTone}
        eyebrow={t('pplay.bypass.hero.eyebrow')}
        title={selected ? selected.name : t('pplay.bypass.hero.none')}
        status={selected ? <BypassBadge s={selectedState} /> : undefined}
        actions={
          <>
          {(b.state === 'running' || b.state === 'external') && (
            <AsyncButton onRun={runTest}>{t('bypass.page.test')}</AsyncButton>
          )}
          {selected && draft ? (
            selectedRuns ? (
              <AsyncButton variant="danger" onRun={() => run(t('bypass.page.stopRun'), () => invoke('bypass:stop'))}>
                {t('bypass.page.stop')}
              </AsyncButton>
            ) : (
              <AsyncButton variant="primary" disabled={startBlocked || running || dirty} title={status.helper.state === 'not-installed' ? t('bypass.page.noHelperText') : undefined} onRun={() => run(t('bypass.page.startRun'), () => invoke('bypass:start', selected.id))}>
                {t('bypass.page.start')}
              </AsyncButton>
            )
          ) : undefined}
          </>
        }
      >
        {selectedRuns && (
          <div className="stat-row">
            <div className="stat">
              <span className="label">{t('bypass.page.pid')}</span>
              <span className="value">{b.pid}</span>
            </div>
            <div className="stat">
              <span className="label">{t('bypass.page.uptime')}</span>
              <span className="value">{uptime(t, b.startedAt, now)}</span>
            </div>
            {b.autoStartedFor && (
              <div className="stat">
                <span className="label">{t('bypass.page.autoStartedFor')}</span>
                <span className="value">{b.autoStartedFor}</span>
              </div>
            )}
          </div>
        )}
        <div className="pplay-hero-line">
          <HelpLine text={t('bypass.page.sub', { dir: data.settings.zapretDir })} title={t('shell.nav.bypass')} />
        </div>
        {test && (
          <div className="row wrap" role="status">
            {test.results.map((r) => (
              <Badge key={r.service} tone={r.ok ? 'ok' : 'warn'}>
                {t(r.ok ? 'bypass.page.testOk' : 'bypass.page.testFail', { service: BYPASS_TEST_NAMES[r.service] })}
              </Badge>
            ))}
            <span className="small faint">{t('bypass.page.tested', { time: fmt.time(test.at, { hour: '2-digit', minute: '2-digit' }) })}</span>
          </div>
        )}
      </PageHero>

      <div className="lyt-stack">
        {b.state === 'external' && (
          <Notice tone="info" title={t('bypass.page.externalTitle', { pids: b.externalPids.join(', ') })}>
            {t('bypass.page.externalText')}
          </Notice>
        )}
        {b.state === 'error' && b.message && <Notice tone="danger" title={t('bypass.page.problem')}>{b.message}</Notice>}
        {noZapret && (
          <Notice tone="warn" title={t('bypass.page.noZapretTitle')}>
            {t('bypass.page.noZapretText')}
          </Notice>
        )}
        {(noZapret || showReceipt || zapretBroken || zapretBusy) && (
          <DependencyCard id="zapret" onImported={async () => {
            setShowReceipt(true)
            await reload()
          }} />
        )}
        {status.helper.state === 'not-installed' && !info.safeMode && (
          <Notice tone="warn" title={t('bypass.page.noHelperTitle')}>
            {t('bypass.page.noHelperText')}
            <HelperSetupButton />
          </Notice>
        )}
      </div>

      <Section title={t('dashwarn.auto.title')} sub={t('pplay.bypass.sec.autoSub')}>
        <BypassAutoCard /> {/* dashwarn: start with Roblox / Discord */}
      </Section>

      <Section title={t('pplay.bypass.sec.profiles')} sub={t('pplay.bypass.sec.profilesSub')}>
      <div className="grid sidebar-layout">
        <Card searchId="p.perf.bypass.bypass.page.profiles" title={t('bypass.page.profiles')} icon={ShieldCheck} actions={<Button size="small" icon={Plus} onClick={() => void newProfile()}>{t('bypass.page.new')}</Button>}>
          <div className="list" role="listbox" aria-label={t('bypass.page.profilesAria')}>
            {data.bypassProfiles.map((p) => (
              <button key={p.id} type="button" role="option" className="list-item" aria-selected={p.id === selectedId} onClick={() => setSelectedId(p.id)}>
                <div className="grow">
                  <div className="title">{p.name}</div>
                  <div className="sub">{p.builtIn ? t('bypass.page.argCountBuiltIn', { count: p.args.length }) : t('bypass.page.argCount', { count: p.args.length })}</div>
                </div>
                {b.profileId === p.id && running && (
                  <Badge tone="ok" live>
                    {t('bypass.page.on')}
                  </Badge>
                )}
              </button>
            ))}
          </div>
          <div className="divider" />
          {!data.bypassProfiles.some((p) => p.id === 'roblox') && (
            <AsyncButton
              size="small"
              icon={Plus}
              onRun={async () => {
                const r = await run(t('bypass.page.addRoblox'), () => invoke('bypass:addRobloxPreset'))
                if (r) setSelectedId('roblox')
              }}
            >
              {t('bypass.page.addRoblox')}
            </AsyncButton>
          )}
          <p className="faint small" style={{ margin: 0 }}>
            {t('bypass.page.gamesHint')}
          </p>
        </Card>

        <div className="stack">
          {selected && draft && (
            <Card title={selected.name}>{/* pplay: the state and Start / Stop are in the hero */}
              <div className="stack">
                <Field searchId="p.perf.bypass.bypass.page.name" label={t('bypass.page.name')} htmlFor="bp-name">
                  <input id="bp-name" className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </Field>
                <Field searchId="p.perf.bypass.bypass.page.args"
                  label={t('bypass.page.args')}
                  htmlFor="bp-args"
                  hint={<HelpLine text={t('bypass.page.argsHint')} />}
                >
                  <textarea id="bp-args" className="input" rows={9} spellCheck={false} value={draft.args} onChange={(e) => setDraft({ ...draft, args: e.target.value })} />
                </Field>
                <div className="row between">
                  <Level min="advanced"><div className="btn-row">
                    <input aria-label={t('bypass.page.batAria')} className="input" style={{ width: 160 }} value={batName} onChange={(e) => setBatName(e.target.value)} />
                    <AsyncButton
                      icon={FileDown}
                      onRun={() =>
                        run(t('bypass.page.readBatRun'), async () => {
                          const args = await invoke('bypass:readBat', batName.trim())
                          setDraft({ ...draft, args: args.join('\n') })
                        })
                      }
                    >
                      {t('bypass.page.loadBat')}
                    </AsyncButton>
                  </div></Level>
                  {/* Save at every level: the name and arguments are editable at Basic; Load .bat and Delete stay Advanced */}
                  <div className="btn-row" style={{ marginLeft: 'auto' }}>
                    <Level min="advanced">{!selected.builtIn && (
                      <AsyncButton
                        variant="ghost"
                        icon={Trash}
                        onRun={() =>
                          run(t('bypass.page.deleteRun'), async () => {
                            await invoke('bypass:deleteProfile', selected.id)
                            setSelectedId(data.bypassProfiles[0]?.id ?? '')
                          })
                        }
                      >
                        {t('bypass.page.delete')}
                      </AsyncButton>
                    )}</Level>
                    <AsyncButton
                      variant="primary"
                      icon={Save}
                      disabled={!dirty}
                      onRun={() =>
                        run(
                          t('bypass.page.saveRun'),
                          async () => {
                            const p = draftProfile()
                            if (!p) return
                            await invoke('bypass:saveProfile', { ...p, id: p.id || slug(p.name) })
                          },
                          t('bypass.page.saved')
                        )
                      }
                    >
                      {t('common.save')}
                    </AsyncButton>
                  </div>
                </div>
              </div>
            </Card>
          )}

          <Card searchId="p.perf.bypass.bypass.log.title" min="debug" title={t('bypass.log.title')} icon={ScrollText}>
            <LogView lines={lines} />
          </Card>
        </div>
      </div>
      </Section>
      {/* zapret: begin */}
      <Level min="advanced"><BypassExtra overview={overview} reload={reload} /></Level>
      {/* zapret: end */}
    </Page>
  )
}
