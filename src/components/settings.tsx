'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ago, api } from '@/lib/api'
import { lockStore } from '@/lib/lock'
import { addPasskey, canUseFaceId, faceName } from '@/lib/passkey'
import { addDays, formatDay, formatDayMonth, type Day } from '@/lib/dates'
import { formatMinutes, maxHeartRate } from '@/lib/scores'
import type { Schedule } from '@/server/schedule'
import type { TodayView } from '@/server/today'
import type { Category, Settings } from '@/server/training'
import { CategoryTile } from './calendar'
import { Book, Check, Close, Drop, Globe, Lock, Plus, Pulse, Repeat, Share, Sync, Tag, Unlinked, Warning, Trash } from './icons'
import { nav } from './nav'
import { Confirm, Field, GlassButton, Group, Loaded, Menu, Row, Screen, Segmented, Sheet, Stepper, Switch, Tile, useCloseSheet, useToast } from './ui'

const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api<Settings>('/settings') })
const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') })
type HealthType = { dataType: string; allowed: boolean; latest: Day | null; from: Day | null; source: string | null; lastSuccessAt: string | null; lastError: string | null }
type HealthInfo = {
  configured: boolean; status: 'connected' | 'needs_reconnect' | 'disconnected'; lastSyncAt: string | null; lastError: string | null; connectedAt: string | null; syncing: boolean; historyFrom: Day | null; redirectUri: string
  deviceAllowed: boolean; device: { name: string; batteryLevel: number | null; lastSyncTime: string | null } | null; types: HealthType[]
}
const useHealth = () => useQuery({ queryKey: ['health'], queryFn: () => api<HealthInfo>('/health') })
function useSave(message = 'Saved') {
  const toast = useToast()
  return useMutation({ mutationFn: (body: Partial<Settings>) => api('/settings', { method: 'PATCH', body }), onSuccess: () => toast(message), onError: (e) => toast(e.message, undefined, 'error') })
}

export function SettingsHome() {
  const s = useSettings(), c = useCategories(), h = useHealth(), save = useSave('Time zone changed')
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  const live = c.data?.filter((x) => !x.deleted), week = useQuery({ queryKey: ['schedule'], queryFn: () => api<Schedule>('/schedule') }).data
  const activities = new Set(week?.items.filter((i) => i.kind === 'training').map((i) => i.seriesId)).size
  const health = !h.data ? '' : h.data.status === 'connected' ? 'Connected' : h.data.status === 'needs_reconnect' ? 'Reconnect' : 'Not connected'
  return (
    <Screen title="Settings" large>
      <Loaded query={s}>{(d) => (
        <>
          <Group title="Training"><Row href="/settings/schedule" icon={<Tile><Repeat size={19} /></Tile>} title="Training schedule" value={!week ? '' : week.paused ? 'Paused' : activities ? `${activities} a week` : 'Not set up'} /></Group>
          <Group title="Health"><Row href="/settings/health" icon={<Tile><Sync size={19} /></Tile>} title="Google Health" value={health} /><Row href="/settings/scores" icon={<Tile><Pulse size={19} /></Tile>} title="Scores and sleep goal" value={formatMinutes(d.sleepGoalMin)} /></Group>
          <Group title="Logging"><Row href="/settings/categories" icon={<Tile><Tag size={19} /></Tile>} title="Activity categories" value={live && <span style={{ display: 'inline-flex', gap: 4, verticalAlign: 'middle' }}><span className="sr">{live.length}</span>{live.slice(0, 6).map((x) => <i key={x.id} className="dot" style={{ background: x.color }} />)}</span>} /><Row href="/settings/water" icon={<Tile><Drop size={18} /></Tile>} title="Water amounts" value={d.waterQuickAdd.length === 1 ? `${d.waterQuickAdd[0]} ml` : `${d.waterQuickAdd.length} buttons`} /></Group>
          <Group title="App and data" footer="The export is one JSON file with every workout, measurement and setting. Passwords and Google keys are not included.">
            <label className="row"><Tile><Globe size={19} /></Tile><span className="row-main" style={{ flex: '0 0 auto' }}>Time zone</span><select className="input" value={d.timezone} onChange={(e) => save.mutate({ timezone: e.target.value })}>{(zones.includes(d.timezone) ? zones : [d.timezone, ...zones]).map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</select></label>
            <Row href="/settings/access" icon={<Tile><Lock size={19} /></Tile>} title="Access and Face ID" />
            <a className="row" href="/api/v1/export" download><Tile><Share size={19} /></Tile><span className="row-main">Export all data</span></a>
          </Group>
        </>
      )}</Loaded>
    </Screen>
  )
}

/* ── Categories ── */
/** Muted, and checked on the dark card: the first three stay apart for every kind of colour vision. */
const COLORS: [string, string][] = [['#708ED4', 'Blue'], ['#2B8560', 'Green'], ['#D18C55', 'Orange'], ['#C0668A', 'Pink'], ['#8C74C4', 'Purple'], ['#3E9AA6', 'Teal'], ['#B79A4E', 'Gold'], ['#B95B54', 'Red'], ['#85935A', 'Olive'], ['#A1836B', 'Brown'], ['#8A93A0', 'Grey']]
export function Categories() {
  const q = useCategories()
  const [edit, setEdit] = useState<Category | 'new' | null>(null), [remove, setRemove] = useState<Category | null>(null)
  const live = q.data?.filter((c) => !c.deleted) ?? []
  return (
    <Screen title="Categories" back="Settings" trailing={<GlassButton label="New category" onClick={() => setEdit('new')}><Plus size={22} /></GlassButton>}>
      <Loaded query={q}>{() => <Group label="Categories" footer="A colour is the same everywhere: in the calendar, in lists and in the widgets.">{live.map((c) => <Row tall chevron key={c.id} onClick={() => setEdit(c)} icon={<CategoryTile cat={c} />} title={c.name} sub={`${c.sessions} ${c.sessions === 1 ? 'workout' : 'workouts'}, ${c.mode === 'sets' ? 'sets and weights' : 'duration and distance'}`} />)}</Group>}</Loaded>
      {edit && <CategorySheet key={edit === 'new' ? 'new' : edit.id} c={edit === 'new' ? undefined : edit} live={live} onClose={() => setEdit(null)} onDelete={setRemove} />}
      {remove && <DeleteCategory c={remove} live={live} onClose={() => setRemove(null)} />}
    </Screen>
  )
}

function CategorySheet({ c, live, onClose, onDelete }: { c?: Category; live: Category[]; onClose: () => void; onDelete: (c: Category) => void }) {
  const [first] = useState(() => ({ name: c?.name ?? '', mode: c?.mode ?? ('session' as const), color: c?.color ?? COLORS.find(([x]) => !live.some((l) => l.color.toUpperCase() === x))?.[0] ?? COLORS[0]![0] }))
  const [v, setV] = useState<{ name: string; mode: Category['mode']; color: string }>(first), [busy, setBusy] = useState(false)
  const dirty = v.name !== first.name || v.mode !== first.mode || v.color !== first.color
  return (
    <Sheet title={c ? 'Edit category' : 'New category'} onClose={onClose} dirty={dirty} trailing={<GlassButton type="submit" form="category" prominent busy={busy} disabled={!v.name.trim() || (Boolean(c) && !dirty)}>Save</GlassButton>}>
      <CategoryForm {...{ c, v, live, onDelete, setBusy }} set={(p) => setV((x) => ({ ...x, ...p }))} />
    </Sheet>
  )
}
function CategoryForm({ c, v, set, live, onDelete, setBusy }: { c?: Category; v: { name: string; mode: Category['mode']; color: string }; set: (p: Partial<typeof v>) => void; live: Category[]; onDelete: (c: Category) => void; setBusy: (b: boolean) => void }) {
  const toast = useToast(), close = useCloseSheet()
  const [error, setError] = useState('')
  const save = useMutation({ mutationFn: () => api(c ? `/categories/${c.id}` : '/categories', { method: c ? 'PUT' : 'POST', body: v }), onMutate: () => setBusy(true), onSettled: () => setBusy(false), onSuccess: () => { toast('Category saved'); close() }, onError: (e) => setError(e.message) })
  const custom = !COLORS.some(([x]) => x === v.color.toUpperCase())
  return (
    <form id="category" style={{ display: 'grid', gap: 18 }} onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="card list"><Field label="Name"><input className="input" value={v.name} maxLength={24} required placeholder="Swimming" enterKeyHint="done" autoCapitalize="words" onChange={(e) => { setError(''); set({ name: e.target.value }) }} /></Field></div>
      <div className="card swatches" role="group" aria-label="Colour">
        {COLORS.map(([x, name]) => { const on = x === v.color.toUpperCase(); return <button type="button" key={x} className="swatch" style={{ background: x }} aria-label={name} aria-pressed={on} onClick={() => set({ color: x })}>{on && <Check size={20} />}</button> })}
        <span className={`swatch${custom ? ' on' : ''}`} style={{ background: custom ? v.color : 'conic-gradient(#d9534a,#d9a520,#12805c,#2fb5c4,#4c8dff,#d65ba0,#d9534a)' }}><input type="color" aria-label="Custom colour" value={v.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} /></span>
      </div>
      <div><p className="foot" style={{ padding: '0 4px 8px' }}>What you log</p><div style={{ marginBottom: -18 }}><Segmented label="What you log" value={v.mode} onChange={(mode) => set({ mode })} options={[{ value: 'session', label: 'Time, distance' }, { value: 'sets', label: 'Sets, weights' }]} /></div></div>
      {c && live.length > 1 && <button type="button" className="btn danger" onClick={() => close(() => onDelete(c))}>Delete category</button>}
    </form>
  )
}
function DeleteCategory({ c, live, onClose }: { c: Category; live: Category[]; onClose: () => void }) {
  return <Sheet title={`Delete ${c.name}?`} onClose={onClose}><DeleteCategoryBody c={c} live={live} /></Sheet>
}
function DeleteCategoryBody({ c, live }: { c: Category; live: Category[] }) {
  const toast = useToast(), close = useCloseSheet()
  const [moveTo, setMoveTo] = useState('')
  const remove = useMutation({ mutationFn: () => api(`/categories/${c.id}${moveTo ? `?moveTo=${moveTo}` : ''}`, { method: 'DELETE' }), onSuccess: () => { toast('Category deleted'); close() }, onError: (e) => toast(e.message, undefined, 'error') })
  const option = (id: string, label: string) => <button type="button" role="radio" aria-checked={moveTo === id} className="row" key={id} onClick={() => setMoveTo(id)}><span className="row-main">{label}</span>{moveTo === id && <span className="accent"><Check size={20} /></span>}</button>
  return (
    <>
      {c.sessions > 0 && <div className="card list" role="radiogroup" aria-label={`Its ${c.sessions} workouts`}>{option('', `Keep its ${c.sessions} ${c.sessions === 1 ? 'workout' : 'workouts'} as ${c.name}`)}{live.filter((x) => x.id !== c.id).map((x) => option(x.id, `Move to ${x.name}`))}</div>}
      <p className="foot">No workouts are deleted.{moveTo ? '' : ' Its templates and planned workouts are.'}</p>
      <button type="button" className="btn danger" disabled={remove.isPending} onClick={() => remove.mutate()}>Delete category</button>
    </>
  )
}

/* ── Google Health ── */
const RESULTS: Record<string, string> = { connected: 'Google Health is connected', cancelled: 'You cancelled the connection', invalid_state: 'That attempt expired. Try again', no_scopes: 'No permissions were given, so nothing can be imported' }
const TYPES: Record<string, string> = { steps: 'Steps', 'steps-hourly': 'Steps per hour', 'total-calories': 'Calories burned', 'active-zone-minutes': 'Active zone minutes', 'daily-resting-heart-rate': 'Resting heart rate', 'daily-heart-rate-variability': 'Heart rate variability', 'daily-respiratory-rate': 'Respiratory rate', 'daily-oxygen-saturation': 'Blood oxygen', 'daily-sleep-temperature-derivations': 'Skin temperature', sleep: 'Sleep', 'heart-rate': 'Heart rate' }
const State = ({ icon, title, text, tone = 'accent' }: { icon: React.ReactNode; title: string; text: string; tone?: string }) => <section className="card pad" style={{ display: 'flex', gap: 14 }}><span className="tile big" style={{ color: `var(--${tone})` }}>{icon}</span><div><h2 className="card-title">{title}</h2><p className="muted" style={{ font: 'var(--t-sub)', marginTop: 2 }}>{text}</p></div></section>
/** Shown together where the owner would look for them together. */
const METRIC_GROUPS: [string, string[]][] = [
  ['Activity', ['steps', 'steps-hourly', 'total-calories', 'active-zone-minutes']],
  ['Heart', ['heart-rate', 'daily-resting-heart-rate', 'daily-heart-rate-variability']],
  ['Night', ['sleep', 'daily-respiratory-rate', 'daily-oxygen-saturation', 'daily-sleep-temperature-derivations']],
]
const SPANS: [number, string][] = [[90, '3 months'], [365, '1 year'], [1095, '3 years']]
export function Health() {
  const q = useHealth(), toast = useToast(), qc = useQueryClient()
  const [asking, setAsking] = useState<'cut' | 'wipe' | null>(null), [open, setOpen] = useState<HealthType | null>(null)
  const fail = (e: Error) => toast(e.message, undefined, 'error')
  // Google refuses to open inside a frame, so the desktop preview hands over the whole window.
  const connect = useMutation({ mutationFn: () => api<{ url: string }>('/health/connect', { method: 'POST' }), onSuccess: ({ url }) => { (window.top ?? window).location.href = url }, onError: fail })
  const sync = useMutation({ mutationFn: () => api<{ status: string; failed: unknown[] }>('/health/sync', { method: 'POST' }), onSuccess: (r) => toast(r.status === 'busy' ? 'A sync is already running' : r.failed.length ? 'Synced, but some metrics are missing' : 'Everything is up to date'), onError: fail })
  const first = sync.mutate
  useEffect(() => {
    const r = new URLSearchParams(location.search).get('result')
    if (!r) return
    toast(RESULTS[r] ?? 'Connecting did not work. Try again', undefined, r === 'connected' ? 'done' : 'error')
    history.replaceState(history.state, '', location.pathname)
    if (r === 'connected') first() // the first import does not wait for another tap
  }, [toast, first])
  const cut = useMutation({ mutationFn: () => api('/health', { method: 'DELETE' }), onSuccess: () => toast('Google Health disconnected'), onError: fail })
  const wipe = useMutation({ mutationFn: () => api('/health?data=1', { method: 'DELETE' }), onSuccess: () => toast('Google Health data deleted'), onError: fail })
  // The server works for a while and says how far it got; asking again continues. Leaving the screen loses nothing.
  const past = useMutation({
    mutationFn: async (days?: number) => {
      let r = await api<{ done: boolean; failed: unknown[] }>('/health/history', { method: 'POST', body: { days } }), failed = r.failed.length
      while (!r.done) { await qc.invalidateQueries({ queryKey: ['health'] }); r = await api('/health/history', { method: 'POST', body: {} }); failed += r.failed.length }
      return failed
    },
    onSuccess: (failed) => toast(failed ? 'Older data imported, but not for every metric' : 'Older data is imported'), onError: fail,
  })
  const today = useQuery({ queryKey: ['today'], queryFn: () => api<TodayView>('/today') }).data?.date
  const when = (d: Day | null) => (!d ? 'No data yet' : d === today ? 'Today' : today && d === addDays(today, -1) ? 'Yesterday' : formatDayMonth(d))
  return (
    <Screen title="Google Health" back="Settings">
      <Loaded query={q}>{(h) => {
        const on = h.status === 'connected', missing = on && h.types.some((t) => !t.allowed), since = h.types.map((t) => t.from).filter((d) => d !== null).sort().at(-1)
        return (
          <>
            <div className="cards">
              {on ? (
                <>
                  <State icon={<Check size={26} />} title="Connected" text={h.lastSyncAt ? `Last synced ${ago(h.lastSyncAt)}. WRKOUT asks for new data when you open it, when a widget refreshes and once every morning.` : 'Not synced yet. The first import brings in six weeks of history.'} />
                  {h.lastError && <p className="notice" role="status" style={{ margin: 0 }}><Warning size={20} />{h.lastError}</p>}
                  <button type="button" className="btn primary" disabled={sync.isPending || h.syncing} onClick={() => sync.mutate()}>{sync.isPending || h.syncing ? 'Syncing' : 'Sync now'}</button>
                </>
              ) : !h.configured ? <State icon={<Unlinked size={25} />} tone="text-2" title="Not set up yet" text="Workouts, water and the calendar work without it. Steps, sleep and recovery appear once Google Health is set up." />
                : h.status === 'needs_reconnect' ? <State icon={<Warning size={25} />} tone="danger" title="Connection ended" text="Google ended the connection. Reconnect to continue. Everything already imported is still here." />
                : <State icon={<Unlinked size={25} />} tone="text-2" title="Not connected" text="Connect to bring in steps, calories, heart rate and sleep from your Fitbit Air. WRKOUT only reads. It never changes anything in Google Health." />}
              {h.configured && !on && <button type="button" className="btn primary" disabled={connect.isPending} onClick={() => connect.mutate()}>{h.status === 'needs_reconnect' ? 'Reconnect' : 'Connect Google Health'}</button>}
              {h.configured && !on && <p className="foot">Used only to show you your own statistics. What is stored and how to delete it: <a className="accent" href="/privacy">privacy policy</a>.</p>}
            </div>
            {on && h.device && <Group title="Tracker" footer="Your phone reads the tracker first and then passes it on to Google. Old data here usually means the Google Health app on your phone has to be opened."><Row title={h.device.name} value={h.device.batteryLevel === null ? undefined : `${h.device.batteryLevel}%`} sub={h.device.lastSyncTime ? `Read by your phone ${ago(h.device.lastSyncTime)}` : undefined} tall /></Group>}
            {missing && <Group title="Missing permission" footer="Google asks again and shows every permission. Leave them all ticked."><Row accent chevron={false} title="Allow all metrics" onClick={() => connect.mutate()} /></Group>}
            {(on || h.types.some((t) => t.latest)) && METRIC_GROUPS.map(([title, keys]) => <Group key={title} title={title}>{keys.flatMap((k) => h.types.filter((t) => t.dataType === k)).map((t) => <Row key={t.dataType} tall chevron onClick={() => setOpen(t)} title={TYPES[t.dataType] ?? t.dataType} sub={t.source ?? (t.latest ? 'Google Health' : undefined)} value={on && !t.allowed ? 'Not allowed' : t.lastError ? <span style={{ color: 'var(--danger)' }}>Not updated</span> : when(t.latest)} />)}</Group>)}
            <Group title="Calculated by WRKOUT" footer="Estimates that WRKOUT makes from the measurements above. They are not Fitbit scores, and they stay empty when a measurement is missing.">
              <Row href="/settings/scores" title="Recovery, sleep score and strain" />
            </Group>
            {on && <Group title="History" footer={past.isPending ? `Importing. ${since ? `Complete from ${formatDay(since)} so far. ` : ''}You can leave this screen.` : h.historyFrom ? 'This import was interrupted. It continues with the daily sync, or now if you tap it.' : 'How far back depends on what Google still has. Days without data stay empty.'}>
              <Row title="Imported from" value={since ? formatDayMonth(since) + (since.slice(0, 4) === today?.slice(0, 4) ? '' : ` ${since.slice(0, 4)}`) : 'Nothing yet'} />
              {h.historyFrom && !past.isPending ? <Row accent chevron={false} title="Continue importing" onClick={() => past.mutate(undefined)} />
                : <div className="row"><span className="row-main">Import older data</span><Menu className="pill" label="Import older data" items={SPANS.map(([days, label]) => ({ label, disabled: past.isPending, onClick: () => past.mutate(days) }))}>{past.isPending ? 'Busy' : 'Choose'}</Menu></div>}
            </Group>}
            <Group label="More"><Row href="/settings/health/setup" icon={<Tile><Book size={19} /></Tile>} title="Set-up and technical details" />{on && <Row danger chevron={false} onClick={() => setAsking('cut')} icon={<Tile><Close size={18} /></Tile>} title="Disconnect" />}{(on || h.types.some((t) => t.latest)) && <Row danger chevron={false} onClick={() => setAsking('wipe')} icon={<Tile><Trash size={18} /></Tile>} title="Delete Google Health data" />}</Group>
            {open && <Sheet title={TYPES[open.dataType] ?? open.dataType} onClose={() => setOpen(null)}>
              <div className="card list">
                <Row title="Permission" value={open.allowed ? 'Allowed' : on ? 'Not allowed' : 'Not connected'} />
                <Row title="Recorded by" value={open.source ?? 'Not known yet'} />
                <Row title="Latest data" value={when(open.latest)} />
                <Row title="Imported from" value={open.from ? formatDay(open.from) : 'Nothing yet'} />
                <Row title="Last checked" value={open.lastSuccessAt ? ago(open.lastSuccessAt) : 'Never'} />
              </div>
              {open.lastError && <p className="notice" style={{ margin: 0 }}><Warning size={20} />{open.lastError}</p>}
              <p className="foot">{open.latest ? 'Shown exactly as Google Health has it.' : open.lastSuccessAt ? 'Google answered, but it has no data of this kind. Some values only appear after a few nights with the tracker on.' : 'Nothing was imported yet.'}</p>
            </Sheet>}
            {asking === 'wipe' && <Confirm title="Delete all Google Health data?" text="This disconnects Google and deletes every imported measurement from WRKOUT. Your workouts, plans and water stay, and so does everything in Google Health itself." action="Delete" onConfirm={() => wipe.mutate()} onCancel={() => setAsking(null)} />}
            {asking === 'cut' && <Confirm title="Disconnect Google Health?" text="New measurements stop coming in. Everything already imported stays." action="Disconnect" onConfirm={() => cut.mutate()} onCancel={() => setAsking(null)} />}
          </>
        )
      }}</Loaded>
    </Screen>
  )
}
/** The technical side, away from the everyday screen. The full version is docs/GOOGLE_HEALTH.md. */
export function HealthSetup() {
  const q = useHealth(), toast = useToast(), address = q.data?.redirectUri ?? ''
  const steps = [
    ['Create a project', 'On console.cloud.google.com, make a project named WRKOUT and enable the Google Health API.'],
    ['Describe the app', 'Under Google Auth Platform, choose audience External and add the four read-only Google Health scopes. Then publish it: while it is in testing, Google ends the connection every 7 days.'],
    ['Create a client', 'Under Clients, add one of type Web application and paste the redirect address below. It has to match to the letter.'],
    ['Give the keys to WRKOUT', 'In Vercel, under Settings, Environment Variables, fill in GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and HEALTH_TOKEN_KEY. Then redeploy.'],
    ['Connect', 'Go back to Google Health in Settings and tap Connect. Leave every permission ticked.'],
  ]
  const errors = q.data?.types.filter((t) => t.lastError) ?? []
  return (
    <Screen title="Set-up" back="Google Health">
      <Group title="Once, on a computer" footer="The same steps with more detail are in docs/GOOGLE_HEALTH.md.">{steps.map(([t, s], i) => <div className="row wrap" key={t} style={{ alignItems: 'flex-start', paddingBlock: 13 }}><Tile><b className="num" style={{ font: 'var(--t-sub)', fontWeight: 600 }}>{i + 1}</b></Tile><span className="row-main"><span className="row-title">{t}</span><span className="row-sub" style={{ userSelect: 'text', WebkitUserSelect: 'text', overflowWrap: 'anywhere' }}>{s}</span></span></div>)}</Group>
      <Group title="Redirect address" footer="Tap to copy."><button type="button" className="row" onClick={() => void navigator.clipboard?.writeText(address).then(() => toast('Copied'), () => undefined)}><span className="row-main" style={{ overflowWrap: 'anywhere', font: 'var(--t-sub)' }}>{address}</span></button></Group>
      <Group title="Diagnostics"><Row title="Server keys" value={!q.data ? '' : q.data.configured ? 'Present' : 'Missing'} />{errors.map((t) => <div className="row wrap" key={t.dataType}><span className="row-main"><span className="row-title">{TYPES[t.dataType] ?? t.dataType}</span><span className="row-sub">{t.lastError}</span></span></div>)}{q.data && errors.length === 0 && <Row title="Import errors" value="None" />}</Group>
    </Screen>
  )
}

/* ── Scores ── */
export function Scores() {
  const q = useSettings()
  return q.data ? <ScoresForm s={q.data} /> : <Screen title="Scores" back="Settings"><Loaded query={q}>{() => null}</Loaded></Screen>
}
function ScoresForm({ s }: { s: Settings }) {
  const save = useSave()
  const [goal, setGoal] = useState(s.sleepGoalMin), [year, setYear] = useState(s.birthYear ? String(s.birthYear) : ''), [sex, setSex] = useState<'female' | 'male' | 'none'>(s.sex ?? 'none'), [own, setOwn] = useState(s.maxHeartRate !== null), [max, setMax] = useState(s.maxHeartRate ? String(s.maxHeartRate) : '')
  const age = year.length === 4 ? new Date().getFullYear() - Number(year) : null
  const body = { sleepGoalMin: goal, birthYear: year ? Number(year) : null, sex: sex === 'none' ? null : sex, maxHeartRate: own && max ? Number(max) : null } as const
  const dirty = body.sleepGoalMin !== s.sleepGoalMin || body.birthYear !== s.birthYear || body.sex !== s.sex || body.maxHeartRate !== s.maxHeartRate
  const digits = (set: (v: string) => void, n: number) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, '').slice(0, n))
  return (
    <Screen title="Scores" back="Settings" trailing={<GlassButton prominent disabled={!dirty} busy={save.isPending} onClick={() => save.mutate(body)}>Save</GlassButton>}>
      <Group title="Sleep"><div className="row tall"><span className="row-main"><span className="row-title">Goal</span><span className="row-sub num">{formatMinutes(goal)}</span></span><Stepper less="15 minutes less" more="15 minutes more" canLess={goal > 240} canMore={goal < 720} onStep={(d) => setGoal(goal + 15 * d)} /></div></Group>
      <Group title="Heart rate" footer="Strain counts minutes in heart rate zones, and those follow from your maximum. Without one it is estimated from your birth year.">
        <Field label="Birth year"><input className="input num" inputMode="numeric" enterKeyHint="done" placeholder="Not set" value={year} onChange={digits(setYear, 4)} /></Field>
        <div className="row"><span className="row-main">Set my own maximum</span><Switch label="Set my own maximum" checked={own} onChange={setOwn} /></div>
        {own ? <Field label="Maximum heart rate"><input className="input num" inputMode="numeric" enterKeyHint="done" placeholder={age && age > 9 && age < 110 ? String(maxHeartRate(age)) : 'bpm'} value={max} onChange={digits(setMax, 3)} /></Field> : age && age > 9 && age < 110 ? <Row title="Estimated maximum" value={`${maxHeartRate(age)} bpm`} /> : null}
      </Group>
      <section className="group" aria-label="Sex"><div className="group-head"><h2>Sex</h2></div><Segmented label="Sex" value={sex} onChange={setSex} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'none', label: 'Not set' }]} /><p className="group-foot" style={{ marginTop: -10 }}>Only used for how much deep sleep is typical at your age.</p></section>
      <p className="group-foot" style={{ marginTop: 22 }}>Strain, recovery and sleep are WRKOUT estimates. They use the inputs Bevel describes for its scores, with weights chosen for WRKOUT, so the numbers will not match Bevel or Fitbit exactly.</p>
    </Screen>
  )
}

/* ── Water ── */
export function WaterSettings() {
  const q = useSettings()
  return q.data ? <WaterForm s={q.data} /> : <Screen title="Water amounts" back="Settings"><Loaded query={q}>{() => null}</Loaded></Screen>
}
function WaterForm({ s }: { s: Settings }) {
  const save = useSave()
  const [list, setList] = useState(s.waterQuickAdd.map(String))
  const next = list.filter(Boolean).map(Number), dirty = next.join() !== s.waterQuickAdd.join()
  return (
    <Screen title="Water amounts" back="Settings" trailing={<GlassButton prominent disabled={!dirty || !next.length} busy={save.isPending} onClick={() => save.mutate({ waterQuickAdd: next })}>Save</GlassButton>}>
      <Group label="Amounts" footer="These buttons appear on Today and in the water widget. You can have up to four.">
        {list.map((v, i) => <div className="row field" key={i}><span className="row-main">Button {i + 1}</span><input className="input num" inputMode="numeric" enterKeyHint="done" aria-label={`Amount ${i + 1} in millilitres`} placeholder="0" value={v} onChange={(e) => setList(list.map((x, j) => (j === i ? e.target.value.replace(/\D/g, '').slice(0, 4) : x)))} /><span className="muted">ml</span>{list.length > 1 && <button type="button" className="icon-btn" style={{ margin: '-6px -12px -6px -6px' }} aria-label={`Remove amount ${i + 1}`} onClick={() => setList(list.filter((_, j) => j !== i))}><Close size={18} /></button>}</div>)}
        {list.length < 4 && <Row accent onClick={() => setList([...list, ''])} title="Add amount" />}
      </Group>
    </Screen>
  )
}

/* ── Access ── */
type SessionRow = { id: string; kind: 'web' | 'device'; name: string; lastUsedAt: string; current: boolean }
type PasskeyRow = { id: string; name: string; createdAt: string; lastUsedAt: string | null }
const AWAY: [number, string][] = [[5, '5 minutes'], [15, '15 minutes'], [60, '1 hour'], [240, '4 hours'], [1440, '1 day']]
export function Access() {
  const q = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionRow[]>('/sessions') }), keys = useQuery({ queryKey: ['passkeys'], queryFn: () => api<PasskeyRow[]>('/auth/passkeys') }), s = useSettings(), toast = useToast()
  const [revoking, setRevoking] = useState<SessionRow | null>(null), [leaving, setLeaving] = useState(false), [changing, setChanging] = useState(false), [removing, setRemoving] = useState<PasskeyRow | null>(null)
  const [can, setCan] = useState<boolean | null>(null), [face, setFace] = useState('Face ID')
  useEffect(() => { setFace(faceName()); void canUseFaceId().then(setCan) }, [])
  const fail = (e: Error) => toast(e.message, undefined, 'error')
  const revoke = useMutation({ mutationFn: (id: string) => api(`/sessions/${id}`, { method: 'DELETE' }), onSuccess: () => toast('Signed out'), onError: fail })
  const out = useMutation({ mutationFn: () => api('/auth/logout', { method: 'POST' }), onSuccess: () => location.replace('/login'), onError: fail })
  const add = useMutation({ mutationFn: addPasskey, onSuccess: (ok) => { if (ok) toast(`${face} is set up`) }, onError: fail })
  const remove = useMutation({ mutationFn: (id: string) => api(`/auth/passkeys/${id}`, { method: 'DELETE' }), onSuccess: () => { if (keys.data?.length === 1) lockStore.setAfter(null); toast('Removed') }, onError: fail })
  // Choosing a lock sets up Face ID on the way when that was not done yet, so it is one step for the owner.
  const choose = useMutation({
    mutationFn: async (after: number | null) => {
      if (after !== null && !keys.data?.length && !(await addPasskey())) return undefined
      await api('/settings', { method: 'PATCH', body: { lockAfterMin: after } }); return after
    },
    onSuccess: (after) => { if (after !== undefined) { lockStore.setAfter(after); toast(after === null ? 'Opens immediately' : `${face} is on`) } }, onError: fail,
  })
  const after = s.data?.lockAfterMin ?? null, away = after !== null && after > 0, usable = can === true || Boolean(keys.data?.length)
  const option = (on: boolean, title: string, sub: string, pick: () => void, disabled = false) => <button type="button" role="radio" aria-checked={on} className="row tall" disabled={disabled || choose.isPending} onClick={pick}><span className="row-main"><span className="row-title">{title}</span><span className="row-sub wrap">{sub}</span></span>{on && <span className="accent"><Check size={20} /></span>}</button>
  return (
    <Screen title="Access" back="Settings">
      <Loaded query={s}>{() => (
        <Group title="Opening WRKOUT" footer={can === false && !keys.data?.length ? `${face === 'your device' ? 'This device has no' : face + ' needs the'} ${face === 'your device' ? 'Face ID or Touch ID' : 'https address of WRKOUT, so it is not available on this one'}.` : 'Your widgets keep working either way. The server gives out nothing while WRKOUT is locked.'}>
          <div role="radiogroup" aria-label="Opening WRKOUT" className="list">
            {option(after === null, 'Open immediately', 'This device stays signed in', () => choose.mutate(null))}
            {option(after === 0, `Ask for ${face} every time`, 'Also when you switch back to it', () => choose.mutate(0), !usable)}
            {option(away, `Ask for ${face} after a while`, away ? `After ${AWAY.find(([m]) => m === after)?.[1] ?? `${after} minutes`} away` : 'Only when you have been away', () => choose.mutate(away ? after : 15), !usable)}
          </div>
          {away && <div className="row"><span className="row-main">Time away</span><Menu className="pill" label="Time away" items={AWAY.map(([m, label]) => ({ label, checked: m === after, onClick: () => choose.mutate(m) }))}>{AWAY.find(([m]) => m === after)?.[1] ?? `${after} minutes`}</Menu></div>}
        </Group>
      )}</Loaded>
      <Group title={face === 'your device' ? 'Sign in without password' : face} footer="Also signs you in on a device you have not used before. Only a public key is stored on the server, never your face.">
        {keys.data?.map((k) => <Row tall key={k.id} title={k.name} sub={k.lastUsedAt ? `Last used ${ago(k.lastUsedAt)}` : 'Not used yet'} chevron onClick={() => setRemoving(k)} label={`${k.name}. Remove`} />)}
        <Row accent chevron={false} disabled={!can || add.isPending} onClick={() => add.mutate()} title={`Set up ${face === 'your device' ? 'this device' : face}`} />
      </Group>
      <Loaded query={q}>{(rows) => <Group title="Signed in" footer="A device you use at least once a year stays signed in. Tap another device to sign it out.">{rows.map((r) => <Row tall key={r.id} title={r.name} sub={r.current ? 'This device' : `Last used ${ago(r.lastUsedAt)}`} chevron={!r.current} onClick={r.current ? undefined : () => setRevoking(r)} />)}</Group>}</Loaded>
      <Group label="Password"><Row accent chevron={false} onClick={() => setChanging(true)} title="Change password" /></Group>
      <Group label="Sign out"><Row danger chevron={false} onClick={() => setLeaving(true)} title="Sign out" /></Group>
      {removing && <Confirm title={`Remove ${removing.name}?`} text={keys.data?.length === 1 ? 'WRKOUT will open immediately again, and a new device needs the password.' : 'That device needs the password to sign in again.'} action="Remove" onConfirm={() => remove.mutate(removing.id)} onCancel={() => setRemoving(null)} />}
      {revoking && <Confirm title={`Sign out ${revoking.name}?`} text="It has to sign in again to get back in." action="Sign out device" onConfirm={() => revoke.mutate(revoking.id)} onCancel={() => setRevoking(null)} />}
      {leaving && <Confirm title="Sign out of WRKOUT?" text="Your data stays safe on the server." action="Sign out now" onConfirm={() => out.mutate()} onCancel={() => setLeaving(false)} />}
      {changing && <Sheet title="Change password" onClose={() => setChanging(false)}><PasswordForm /></Sheet>}
    </Screen>
  )
}
function PasswordForm() {
  const toast = useToast(), close = useCloseSheet()
  const [error, setError] = useState('')
  const change = useMutation({ mutationFn: (b: { current: string; next: string }) => api('/auth/password', { method: 'PUT', body: b }), onSuccess: () => { toast('Password changed'); close() }, onError: (e) => setError(e.message) })
  return (
    <form style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); setError(''); const f = new FormData(e.currentTarget); change.mutate({ current: String(f.get('current')), next: String(f.get('next')) }) }}>
      <input type="text" name="username" autoComplete="username" defaultValue="owner" hidden readOnly />
      <div className="card list">
        <Field label="Current password" stacked><input className="input" type="password" name="current" required autoComplete="current-password" enterKeyHint="next" /></Field>
        <Field label="New password, at least 10 characters" stacked><input className="input" type="password" name="next" required minLength={10} autoComplete="new-password" enterKeyHint="done" /></Field>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="foot">This signs out every other browser and device.</p>
      <button className="btn primary" disabled={change.isPending}>Change password</button>
    </form>
  )
}
