'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ago, api, int, litres, newId } from '@/lib/api'
import { formatDay, formatDayMonth, formatMonthName, formatShort, type Day } from '@/lib/dates'
import { formatMinutes, type Estimate } from '@/lib/scores'
import type { MetricHistory, TodayView } from '@/server/today'
import { MonthGrid, useByDay, useColors } from './calendar'
import { BarChart } from './chart'
import { Bolt, Drop, Flame, Heart, Moon, Next, Pulse, Steps, Sync, Trash, Unlinked, Warning } from './icons'
import { A } from './nav'
import { PlanRow } from './plans'
import { Empty, Group, Loaded, Num, Row, Screen, Segmented, Sheet, SheetLink, useToast } from './ui'
import { DaySheet, WorkoutRow } from './workout'

type MetricKey = 'steps' | 'energy' | 'sleep' | 'water'
type ScoreKey = 'strain' | 'recovery' | 'sleep'
type Open = { kind: 'metric'; key: MetricKey } | { kind: 'score'; key: ScoreKey } | { kind: 'day'; day: Day } | null

export function Today() {
  const query = useQuery({ queryKey: ['today'], queryFn: () => api<TodayView>('/today'), refetchInterval: 5 * 60_000 })
  const d = query.data
  return (
    <Screen title="Today" large sub={d ? formatDay(d.date) : ' '} trailing={d && <SyncState d={d} />}>
      <Loaded query={query}>{(d) => <Dashboard d={d} />}</Loaded>
    </Screen>
  )
}

function Dashboard({ d }: { d: TodayView }) {
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)
  const byDay = useByDay(d.month.entries, d.month.plans), cats = useColors(d.categories)
  const connected = d.health.status === 'connected' || d.mode === 'fixtures'
  const count = d.month.entries.length, planned = d.month.plans.filter((p) => p.localDate === d.date)
  return (
    <>
      <div className="cards">
        <StepsCard d={d} connected={connected} onOpen={() => setOpen({ kind: 'metric', key: 'steps' })} />
        <div className="pair">
          <Module icon={<Bolt size={18} />} name="Energy" value={d.calories === null ? null : int(d.calories)} unit="kcal" note={connected ? 'No data yet today' : 'Not connected'} onClick={() => setOpen({ kind: 'metric', key: 'energy' })} />
          <Module icon={<Moon size={18} />} name="Sleep" value={d.sleep ? formatMinutes(d.sleep.asleep) : null} note={connected ? 'No sleep recorded' : 'Not connected'} onClick={() => setOpen({ kind: 'metric', key: 'sleep' })} />
        </div>
        <WaterCard d={d} onOpen={() => setOpen({ kind: 'metric', key: 'water' })} />
      </div>

      {planned.length > 0 && <Group title="Planned today">{planned.map((p) => <PlanRow key={p.id} p={p} cat={cats.get(p.categoryId)} today={d.date} dated={false} />)}</Group>}

      <Group title="Condition" footer="Estimates by WRKOUT, not Fitbit scores.">
        {(['recovery', 'sleep', 'strain'] as const).map((k) => <ScoreRow key={k} name={k} e={d.scores[k]} onClick={() => setOpen({ kind: 'score', key: k })} />)}
      </Group>

      {d.unusual.length > 0 && <Group title="Outside your usual range">{d.unusual.map((u) => <Unusual key={u.metric} u={u} today={d.date} />)}</Group>}

      <section className="group" aria-label="Training consistency">
        <div className="group-head"><h2>{formatMonthName(d.date)}</h2><A href="/calendar">Calendar</A></div>
        <div className="card pad">
          <p className="between" style={{ marginBottom: 14 }}><span><b className="stat"><Num>{`${count}`}</Num></b> <span className="muted">{count === 1 ? 'workout' : 'workouts'}</span></span>{d.streak.current > 0 && <span className="between" style={{ gap: 6 }}><span className="accent"><Flame size={18} /></span><span>{d.streak.current} {d.streak.current === 1 ? 'week' : 'weeks'} in a row</span></span>}</p>
          <MonthGrid from={d.month.from} to={d.month.to} byDay={byDay} today={d.date} cats={cats} onSelect={(day) => setOpen({ kind: 'day', day })} />
        </div>
      </section>

      {d.recent.length > 0 && <Group title="Recent workouts">{d.recent.map((w) => <WorkoutRow key={w.id} w={w} cat={cats.get(w.categoryId)} today={d.date} />)}</Group>}

      {open?.kind === 'metric' && (open.key === 'water' ? <WaterSheet d={d} onClose={close} /> : <MetricSheet metric={open.key} d={d} connected={connected} onClose={close} />)}
      {open?.kind === 'score' && <ScoreSheet name={open.key} d={d} onClose={close} />}
      {open?.kind === 'day' && <DaySheet day={open.day} today={d.date} cats={cats} onClose={close} />}
    </>
  )
}

function SyncState({ d }: { d: TodayView }) {
  const sync = useMutation({ mutationFn: () => api<{ status: string }>('/health/sync?auto=1', { method: 'POST' }) })
  const started = useRef(false), { status, lastSyncAt } = d.health
  useEffect(() => {
    if (status !== 'connected') return
    if (!started.current) { started.current = true; sync.mutate() }
    const again = () => { if (document.visibilityState === 'visible') sync.mutate() }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [status]) // eslint-disable-line
  const busy = sync.isPending && status === 'connected'
  const [kind, text, label] = busy ? ['busy', 'Syncing', 'syncing'] : status === 'needs_reconnect' ? ['bad', 'Reconnect', 'needs reconnecting'] : status !== 'connected' ? ['off', 'Connect', 'not connected'] : lastSyncAt ? ['', ago(lastSyncAt), `synced ${ago(lastSyncAt)}`] : ['', 'Not synced', 'connected, not synced yet']
  return <A href="/settings/health" className={`glass-btn glass status ${kind}`} aria-label={`Google Health, ${label}`}>{kind === 'off' ? <Unlinked size={16} /> : kind === 'bad' ? <Warning size={16} /> : <Sync size={16} />}{text}</A>
}

const hour = (i: number) => `${String(i).padStart(2, '0')}:00`
function StepsCard({ d, connected, onOpen }: { d: TodayView; connected: boolean; onOpen: () => void }) {
  const [pick, setPick] = useState<number | null>(null)
  const { value, hourly: h } = d.steps
  if (value === null) return (
    <section className="card pad" aria-label="Steps">
      <div className="between" style={{ justifyContent: 'flex-start', gap: 8 }}><span className="accent"><Steps size={20} /></span><h2 className="card-title">Steps</h2></div>
      <p className="muted" style={{ margin: '8px 0 2px' }}>{connected ? 'No steps recorded yet today.' : 'Connect Google Health to see your steps, sleep and recovery here.'}</p>
      {!connected && <A className="btn primary" style={{ marginTop: 14 }} href="/settings/health">Connect Google Health</A>}
    </section>
  )
  const last = h ? h.findLastIndex((v) => v > 0) : -1, peak = h ? h.indexOf(Math.max(...h)) : -1
  const active = h?.filter((v) => v > 0) ?? [], average = active.reduce((a, b) => a + b, 0) / Math.max(1, active.length)
  const text = (i: number) => `${hour(i)} to ${hour(i + 1)}: ${int(h![i]!)} steps`
  return (
    <section className="card pad" aria-label="Steps">
      <button type="button" className="between" style={{ width: '100%', minHeight: 44, margin: '-10px 0 0' }} aria-label={`Steps, ${int(value)}. Show history`} onClick={onOpen}>
        <span className="between" style={{ gap: 8 }}><span className="accent"><Steps size={20} /></span><span className="card-title">Steps</span></span><span className="muted"><Next size={15} strokeWidth={2.8} /></span>
      </button>
      <p className="metric-value"><Num>{int(value)}</Num></p>
      {h && (
        <>
          <p className="foot num" style={{ marginTop: 5 }}>{pick === null ? `Busiest hour ${hour(peak)}, ${int(h[peak]!)} steps` : text(pick)}</p>
          <BarChart values={h.map((v, i) => (i > last ? null : v))} x={(i) => (i % 6 === 0 ? String(i).padStart(2, '0') : null)} high={(v) => v > average} picked={pick} onPick={setPick} describe={text} label={`Steps per hour. Busiest hour ${hour(peak)} with ${int(h[peak]!)} steps.`} />
        </>
      )}
    </section>
  )
}

function Module({ icon, name, value, unit, note, onClick }: { icon: React.ReactNode; name: string; value: string | null; unit?: string; note: string; onClick: () => void }) {
  return (
    <button type="button" className="card pad press" onClick={onClick}>
      <span className="between" style={{ justifyContent: 'flex-start', gap: 7, marginBottom: 10 }}><span className="accent">{icon}</span><span>{name}</span></span>
      {value === null ? <span className="foot" style={{ display: 'block', minHeight: '2.35rem' }}>{note}</span> : <span className="stat" style={{ display: 'block', minHeight: '2.35rem' }}><Num>{value}</Num>{unit && <span className="unit"> {unit}</span>}</span>}
    </button>
  )
}

const TITLES = { strain: 'Strain', recovery: 'Recovery', sleep: 'Sleep score' }
const ICONS = { strain: Pulse, recovery: Heart, sleep: Moon }
function ScoreRow({ name, e, onClick }: { name: ScoreKey; e: Estimate; onClick: () => void }) {
  const Icon = ICONS[name], v = e.status === 'ok' ? e.score.value : null
  return (
    <button type="button" className="row score" style={{ '--metric': `var(--${name})` } as React.CSSProperties} onClick={onClick}>
      <Icon size={22} /><span>{TITLES[name]}</span><span className="score-value">{v === null ? <span className="muted">–</span> : <Num>{`${v}%`}</Num>}</span>
      {e.status === 'ok' ? <span className="gauge" aria-hidden><i style={{ translate: `${Math.min(100, v!) - 100}% 0` }} /></span> : <span className="row-sub">{e.reason}</span>}
      <Next size={15} strokeWidth={2.8} />
    </button>
  )
}

/** Shows where today falls against the range that is normal for you, instead of only a number and an arrow. */
function Unusual({ u, today }: { u: TodayView['unusual'][number]; today: Day }) {
  const f = (v: number) => (u.unit === 'duration' ? formatMinutes(v) : `${v.toLocaleString('en-GB', { maximumFractionDigits: u.digits })}${u.unit && u.unit !== '%' ? ' ' : ''}${u.unit}`)
  const r = (v: number) => (u.unit === 'duration' ? Math.round(v) : Number(v.toFixed(u.digits)))
  const at = Math.min(97, Math.max(3, 30 + ((u.value - u.low) / Math.max(1e-6, u.high - u.low)) * 40))
  return (
    <div className="row tall">
      <span className="row-main">
        <span className="between"><span>{u.label}</span><b className="num" style={{ fontWeight: 600 }}>{f(u.value)}</b></span>
        <span className="row-sub num">{u.day === today ? '' : 'Yesterday, '}{f(Math.abs(r(u.value) - r(u.usual)))} {u.direction === 'high' ? 'above' : 'below'} your usual {f(u.usual)}</span>
        <span className="band" aria-hidden><i className="usual" /><i className="now" style={{ left: `${at}%` }} /></span>
      </span>
    </div>
  )
}

/* ── Sheets ── */
const ABOUT = {
  strain: 'Time in your heart rate zones, logged strength sets and everyday movement. Each point is harder to earn than the last, and a very hard day can pass 100%.',
  recovery: 'Last night compared with your own previous six weeks. An ordinary night for you scores around 65% on HRV and resting heart rate.',
  sleep: 'Last night compared with the sleep you needed, based on your goal, yesterday’s strain and recent sleep debt.',
}
function ScoreSheet({ name, d, onClose }: { name: ScoreKey; d: TodayView; onClose: () => void }) {
  const e = d.scores[name]
  return (
    <Sheet title={TITLES[name]} onClose={onClose} detents={['medium', 'large']}>
      {e.status === 'ok' ? (
        <>
          <div><p className="metric-value"><Num>{`${e.score.value}%`}</Num></p>{e.score.partial && <p className="foot" style={{ marginTop: 6 }}>Some measurements are missing, so this uses the others.</p>}</div>
          <div className="card list" style={{ '--metric': `var(--${name})` } as React.CSSProperties}>
            {e.score.contributors.map((c) => (
              <div className="row tall" key={c.key}><span className="row-main">
                <span className="between"><span>{c.label}</span><span className="num" style={{ fontWeight: 600 }}>{c.score === null ? <span className="muted">Left out</span> : name === 'strain' ? `${Math.round(c.score)}% of load` : Math.round(c.score)}</span></span>
                <span className="row-sub num">{c.detail}</span>
                {c.score !== null && <span className="gauge" style={{ marginTop: 6 }} aria-hidden><i style={{ translate: `${Math.min(100, c.score) - 100}% 0` }} /></span>}
              </span></div>
            ))}
          </div>
        </>
      ) : <Empty icon={(() => { const Icon = ICONS[name]; return <Icon size={28} /> })()} title="Not enough data yet" text={`${e.reason}.`} />}
      <p className="foot">{ABOUT[name]} This is a WRKOUT estimate, not a Fitbit score or medical advice.</p>
      <SheetLink href="/settings/scores" className="btn">Score settings</SheetLink>
    </Sheet>
  )
}

const METRIC = {
  steps: { title: 'Steps', show: int, unit: 'steps', axis: undefined, max: undefined },
  energy: { title: 'Energy burned', show: int, unit: 'kcal', axis: undefined, max: undefined },
  sleep: { title: 'Sleep', show: formatMinutes, unit: '', axis: (v: number) => `${+(v / 60).toFixed(1)} h`, max: 600 },
  water: { title: 'Water', show: litres, unit: 'L', axis: (v: number) => `${+(v / 1000).toFixed(1)} L`, max: undefined },
}
function History({ metric }: { metric: MetricKey }) {
  const [period, setPeriod] = useState<'7' | '30'>('7'), [pick, setPick] = useState<number | null>(null)
  const q = useQuery({ queryKey: ['history', metric, period], queryFn: () => api<MetricHistory>(`/history?metric=${metric}&days=${period}`), placeholderData: (p) => p })
  const m = METRIC[metric], days = q.data?.days ?? [], week = days.length <= 7
  const top = metric === 'sleep' && days.some((x) => (x.value ?? 0) > 600) ? 720 : m.max
  const show = (v: number | null) => (v === null ? 'No data' : `${m.show(v)}${m.unit ? ` ${m.unit}` : ''}`)
  const chosen = pick === null ? undefined : days[pick]
  return (
    <div>
      <Segmented label="Period" value={period} onChange={(p) => { setPick(null); setPeriod(p) }} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} />
      <p className="foot">{chosen ? formatDay(chosen.day) : 'Daily average'}</p>
      <p className="stat num" style={{ minHeight: '2rem' }}>{q.isError ? <span className="error">{q.error.message}</span> : q.data && show(chosen ? chosen.value : q.data.average)}</p>
      {q.data && days.every((x) => !x.value) ? <p className="muted" style={{ font: 'var(--t-sub)', padding: '6px 0 14px' }}>{metric === 'water' ? 'What you drink each day appears here.' : 'Each day appears here once Google Health has it.'}</p> : <BarChart key={days.length} height={150} values={days.map((x) => x.value)} usual={q.data?.average} max={top} axis={m.axis} picked={pick} onPick={setPick} high={(_, i) => days[i]!.day === q.data!.today}
        x={(i) => (week ? formatShort(days[i]!.day).slice(0, 3) : (days.length - 1 - i) % 7 === 0 ? formatDayMonth(days[i]!.day) : null)} describe={(i) => `${formatDay(days[i]!.day)}: ${show(days[i]!.value)}`} label={`${m.title}, last ${period} days`} />}
    </div>
  )
}
const STAGES = [['Deep', 'deep', '#8a6ff0'], ['REM', 'rem', '#4c8dff'], ['Light', 'light', '#7fa7b8'], ['Awake', 'awake', '#eb7a35']] as const
function MetricSheet({ metric, d, connected, onClose }: { metric: 'steps' | 'energy' | 'sleep'; d: TodayView; connected: boolean; onClose: () => void }) {
  const night = metric === 'sleep' ? d.sleep : null
  const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: d.timezone })
  return (
    <Sheet title={METRIC[metric].title} onClose={onClose} detents={['medium', 'large']}>
      <History metric={metric} />
      {night && (
        <div className="card pad" style={{ display: 'grid', gap: 12 }}>
          <div><p className="between"><b className="card-title">Last night</b><span className="num">{formatMinutes(night.asleep)}</span></p><p className="foot num">{time(night.startAt)} to {time(night.endAt)}. You needed about {formatMinutes(night.needMinutes)}, a WRKOUT estimate.</p></div>
          {night.deep !== null && <><div className="stages" aria-hidden>{STAGES.map(([, k, c]) => <i key={k} style={{ flexGrow: night[k] ?? 0, background: c }} />)}</div>
          <div className="legend">{STAGES.map(([n, k, c]) => night[k] !== null && <span key={k}><i className="dot" style={{ background: c }} />{n} <b className="num">{formatMinutes(night[k]!)}</b></span>)}</div></>}
        </div>
      )}
      {!connected && <><p className="foot">These measurements come from Google Health, which is not connected.</p><SheetLink href="/settings/health" className="btn">Connect Google Health</SheetLink></>}
    </Sheet>
  )
}

/* ── Water ── */
type Water = Pick<TodayView['water'], 'totalMl' | 'entries'>
function useWater() {
  const qc = useQueryClient(), toast = useToast()
  const apply = (w: Water) => qc.setQueryData<TodayView>(['today'], (v) => v && { ...v, water: { ...v.water, ...w } })
  const remove = useMutation({ mutationFn: (id: string) => api<Water>(`/water/${id}`, { method: 'DELETE' }), onSuccess: apply, onError: (e) => toast(e.message, undefined, 'error') })
  const add = useMutation({
    mutationFn: (x: { id: string; amountMl: number }) => api<Water>('/water', { method: 'POST', body: x }),
    onMutate: (x) => { const v = qc.getQueryData<TodayView>(['today']); if (v) apply({ totalMl: v.water.totalMl + x.amountMl, entries: [{ ...x, loggedAt: new Date().toISOString() }, ...v.water.entries] }) },
    onSuccess: (w, x) => { apply(w); toast(`${x.amountMl} ml added`, () => remove.mutate(x.id)) },
    onError: (e) => { void qc.invalidateQueries({ queryKey: ['today'] }); toast(e.message, undefined, 'error') },
  })
  return { add: (amountMl: number) => add.mutate({ id: newId(), amountMl }), remove }
}
function QuickAdd({ amounts, add }: { amounts: number[]; add: (ml: number) => void }) {
  return <div className="chips" style={{ flexWrap: 'nowrap', gap: 7 }}>{amounts.map((ml) => <button type="button" key={ml} className="chip num" style={{ flex: '1 1 auto', justifyContent: 'center', padding: '0 12px', whiteSpace: 'nowrap' }} aria-label={`Add ${ml} millilitres of water`} onClick={() => add(ml)}>+{ml} ml</button>)}</div>
}
function WaterCard({ d, onOpen }: { d: TodayView; onOpen: () => void }) {
  const { add } = useWater(), many = d.water.quickAdd.length > 2
  return (
    <section className="card pad" aria-label="Water today" style={{ display: many ? 'grid' : 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
      <button type="button" aria-label={`Water, ${litres(d.water.totalMl)} litres`} onClick={onOpen} style={{ minHeight: 44 }}>
        <span className="between" style={{ justifyContent: 'flex-start', gap: 7, marginBottom: 6 }}><span className="accent"><Drop size={18} /></span>Water</span>
        <span className="stat" style={{ whiteSpace: 'nowrap' }}><Num>{litres(d.water.totalMl)}</Num><span className="unit"> L</span></span>
      </button>
      <QuickAdd amounts={d.water.quickAdd} add={add} />
    </section>
  )
}
function WaterSheet({ d, onClose }: { d: TodayView; onClose: () => void }) {
  const { add, remove } = useWater()
  const [custom, setCustom] = useState('')
  const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: d.timezone })
  return (
    <Sheet title="Water" onClose={onClose} detents={['medium', 'large']}>
      <p className="metric-value"><Num>{litres(d.water.totalMl)}</Num><small> L today</small></p>
      <QuickAdd amounts={d.water.quickAdd} add={add} />
      <form className="search" onSubmit={(e) => { e.preventDefault(); const n = Number(custom); if (Number.isInteger(n) && n > 0 && n <= 5000) { add(n); setCustom('') } }}>
        <input className="input num" inputMode="numeric" enterKeyHint="done" placeholder="Other amount in ml" aria-label="Amount in millilitres" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <button className="text-btn" disabled={!custom} style={{ opacity: custom ? 1 : 0.4 }}>Add</button>
      </form>
      {d.water.entries.length > 0 && <Group title="Today">{d.water.entries.map((w) => (
        <div className="row enter" key={w.id}><span className="row-main num">{w.amountMl} ml</span><span className="muted num">{time(w.loggedAt)}</span><button type="button" className="icon-btn" style={{ margin: '-6px -12px -6px -4px' }} aria-label={`Remove ${w.amountMl} millilitres`} onClick={() => remove.mutate(w.id)}><Trash size={19} /></button></div>
      ))}</Group>}
      <History metric="water" />
      <SheetLink href="/settings/water" className="btn">Change quick amounts</SheetLink>
    </Sheet>
  )
}
