'use client'
import { motionValue } from 'motion/react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, kg, newId } from '@/lib/api'
import { addDays, formatDayMonth, relativeDay } from '@/lib/dates'
import { attachDrag, project, spring } from '@/lib/motion'
import { repsText, targetText, type Target } from '@/lib/schedule'
import type { PersonalRecord } from '@/lib/training'
import type { PlanDetail } from '@/server/plans'
import type { Category, Template, Workout, WorkoutInput } from '@/server/training'
import { CategoryTile, inkOn, useColors } from './calendar'
import { ExercisePicker } from './exercise-picker'
import { Check, Clock, Down, More, Next, Plus, Trash, Up, Warning } from './icons'
import { nav } from './nav'
import { details, PlanChoices } from './plans'
import { usePrefill, type Prefill } from './train'
import { Confirm, Field, GlassButton, Group, Loaded, Menu, Screen, Segmented, Sheet, SheetLink, useToast, type MenuItem } from './ui'
import { setText } from './workout'

type SetDraft = { key: string; weight: string; reps: string; warmup: boolean }
type Draft = { id: string; version: number | null; categoryId: string; templateId: string | null; planId?: string | null; title: string; date: string; duration: string; distance: string; notes: string; exercises: { key: string; name: string; sets: SetDraft[]; aim?: Target }[] }

const DRAFT_KEY = 'wrkout.draft'
const decimal = (s: string) => { const n = Number(s.trim().replace(',', '.')); return s.trim() === '' || !Number.isFinite(n) ? null : n }
/** 0 kg stands in until the real weight is known. Empty means bodyweight. */
const blank = (): SetDraft => ({ key: newId(), weight: '0', reps: '', warmup: false })
const toDraft = (s: { reps: number; weightKg: number | null; warmup: boolean }): SetDraft => ({ key: newId(), weight: s.weightKg === null ? '' : kg(s.weightKg), reps: String(s.reps), warmup: s.warmup })

const startingSets = (t: Template, last: Prefill['last']) => t.exercises.map((e) => ({ key: newId(), name: e.name, aim: { sets: e.sets, repsMin: e.repsMin, repsMax: e.repsMax, perSide: e.perSide }, sets: last[e.name.toLowerCase()]?.sets.map(toDraft) ?? Array.from({ length: e.sets }, blank) }))
function newDraft(d: Prefill, opts: { template?: string; category?: string; date?: string; plan?: string }): Draft | null {
  const chosen = opts.plan ? d.plans.find((p) => p.id === opts.plan) : undefined
  if (opts.plan && !chosen) return null
  const template = d.templates.find((t) => t.id === (chosen?.templateId ?? opts.template))
  const cat = d.categories.find((c) => c.id === (chosen?.categoryId ?? template?.categoryId ?? opts.category) && !c.deleted)
  if (!cat) return null
  const wanted = chosen?.localDate ?? opts.date, date = wanted && wanted <= d.today ? wanted : d.today
  // Logging exactly what was planned for that day completes the plan, also when it was started from the add button.
  const plan = chosen ?? d.plans.find((p) => p.localDate === date && p.categoryId === cat.id && p.templateId === (template?.id ?? null))
  return {
    id: newId(), version: null, categoryId: cat.id, templateId: template?.id ?? null, planId: plan?.id ?? null, title: plan?.title ?? template?.name ?? cat.name,
    date, duration: plan?.durationMin ? String(plan.durationMin) : '', distance: plan?.distanceM ? kg(plan.distanceM / 1000) : '', notes: '',
    exercises: template ? startingSets(template, d.last) : [],
  }
}

/** Reads an unfinished log. It survives closing the app halfway through a workout. */
function savedDraft(): Draft | null { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') } catch { return null } }

/* ── What to log: opens from the add button ── */
export function LogChooser({ date }: { date: string | null }) {
  const q = usePrefill()
  const other = date && q.data && date !== q.data.today, later = other && date > q.data!.today
  return <Sheet title={later ? 'Plan a workout' : other ? `Log for ${formatDayMonth(date)}` : 'Add a workout'} onClose={nav.closeChooser} detents={['medium', 'large']}><Loaded query={q}>{(d) => <LogOrPlan d={d} date={date} />}</Loaded></Sheet>
}
function LogOrPlan({ d, date }: { d: Prefill; date: string | null }) {
  const [what, setWhat] = useState<'log' | 'plan'>('log')
  if (date && date > d.today) return <PlanChoices d={d} date={date} />
  if (date && date < d.today) return <Choices d={d} date={date} />
  return (
    <>
      <div style={{ marginBottom: -18 }}><Segmented label="What to add" value={what} onChange={setWhat} options={[{ value: 'log', label: 'Log' }, { value: 'plan', label: 'Plan' }]} /></div>
      {what === 'log' ? <Choices d={d} date={date} /> : <PlanChoices d={d} date={addDays(d.today, 1)} />}
    </>
  )
}
function Choices({ d, date }: { d: Prefill; date: string | null }) {
  const cats = useColors(d.categories), extra = date ? `&date=${date}` : ''
  const [draft] = useState(savedDraft), day = date ?? d.today, planned = d.plans.filter((p) => p.localDate === day)
  // Opens above this sheet, which leaves by itself once it is covered.
  const item = (href: string, cat: Category | undefined, title: string, sub: string, icon?: ReactNode) => (
    <button type="button" key={href} className="row tall" onClick={() => nav.go(href)}>{icon ?? <CategoryTile cat={cat} />}<span className="row-main"><span className="row-title">{title}</span><span className="row-sub">{sub}</span></span><Next size={15} strokeWidth={2.8} /></button>
  )
  return (
    <>
      {draft && <div className="card list">{item('/log?resume=1', cats.get(draft.categoryId), `Continue ${draft.title}`, `Unfinished, from ${relativeDay(draft.date, d.today, true)}`)}</div>}
      {planned.length > 0 && <Group title={day === d.today ? 'Planned today' : 'Planned that day'}>{planned.map((p) => item(`/log?plan=${p.id}`, cats.get(p.categoryId), p.title, details(p) || (d.templates.find((t) => t.id === p.templateId) ? 'With your last weights filled in' : 'Duration and distance')))}</Group>}
      {d.templates.length > 0 && <Group title="Templates">{d.templates.map((t) => item(`/log?template=${t.id}${extra}`, cats.get(t.categoryId), t.name, t.lastUsed ? `Last done ${relativeDay(t.lastUsed, d.today, true)}` : `${t.exercises.length} exercises`))}</Group>}
      <Group title="Activities">{d.categories.filter((c) => !c.deleted).map((c) => item(`/log?category=${c.id}${extra}`, c, c.name, c.mode === 'sets' ? 'Without a template' : 'Duration and distance'))}</Group>
    </>
  )
}

/* ── Loading what the editor starts with ── */
type Options = { template: string | null; category: string | null; date: string | null; plan: string | null; resume: boolean }
const Waiting = ({ title }: { title: string }) => <Screen title={title} tabbed={false} leading={<GlassButton className="text" onClick={() => nav.back()}>Cancel</GlassButton>}>{null}</Screen>
export function LogScreen(opts: Options) {
  const query = usePrefill()
  // The coming weeks are at hand. A session further away is fetched by itself.
  const far = useQuery({ queryKey: ['plan', opts.plan], queryFn: () => api<PlanDetail>(`/plans/${opts.plan}`), enabled: Boolean(opts.plan && query.data && !query.data.plans.some((p) => p.id === opts.plan)) })
  if (query.isError) return <Screen title="Log workout" tabbed={false} leading={<GlassButton className="text" onClick={() => nav.back()}>Cancel</GlassButton>}><Loaded query={query}>{() => null}</Loaded></Screen>
  if (!query.data || far.isPending && far.fetchStatus !== 'idle') return <Waiting title="Log workout" />
  return <Log d={far.data?.state === 'open' ? { ...query.data, plans: [...query.data.plans, { ...far.data, at: '' }] } : query.data} opts={opts} />
}
function Log({ d, opts }: { d: Prefill; opts: Options }) {
  const [saved, setSaved] = useState(savedDraft), [resume, setResume] = useState(opts.resume)
  const [fresh] = useState(() => newDraft(d, { template: opts.template ?? undefined, category: opts.category ?? undefined, date: opts.date ?? undefined, plan: opts.plan ?? undefined }))
  if (resume && saved) return <Editor d={d} initial={saved} resumed />
  if (saved && fresh) return (
    <><Waiting title={fresh.title} />
      <Confirm title={`You have an unfinished ${saved.title} workout`} text={`Started ${relativeDay(saved.date, d.today, true)}. It is still on this phone.`} extra={{ label: 'Continue it', onClick: () => setResume(true) }} action={`Discard it and log ${fresh.title}`} onConfirm={() => { localStorage.removeItem(DRAFT_KEY); setSaved(null) }} onCancel={() => undefined} cancel="Not now" afterClosing onDismiss={() => nav.back()} /></>
  )
  return fresh ? <Editor d={d} initial={fresh} /> : <Screen title="Log workout" tabbed={false} leading={<GlassButton className="text" onClick={() => nav.back()}>Close</GlassButton>}><p className="muted">This template, activity or plan no longer exists.</p></Screen>
}

export function EditScreen({ id, addSets }: { id: string; /** Starts with the exercises of its template, for a workout that was completed without sets. */ addSets: boolean }) {
  const prefill = usePrefill()
  // Fetched fresh and kept fixed: a background refresh must not replace what is being typed.
  const workout = useQuery({ queryKey: ['workout-edit', id], queryFn: () => api<Workout>(`/workouts/${id}`), gcTime: 0, staleTime: Infinity })
  const w = workout.data
  if (workout.isError) return <Screen title="Edit workout" tabbed={false} leading={<GlassButton className="text" onClick={() => nav.back()}>Cancel</GlassButton>}><Loaded query={workout}>{() => null}</Loaded></Screen>
  if (!prefill.data || !w) return <Waiting title="Edit workout" />
  const template = addSets && w.exercises.length === 0 ? prefill.data.templates.find((t) => t.id === w.templateId) : undefined, last = prefill.data.last
  return <Editor d={prefill.data} initial={{
    id: w.id, version: w.version, categoryId: w.categoryId, templateId: w.templateId, title: w.title, date: w.localDate, duration: w.durationMin ? String(w.durationMin) : '', distance: w.distanceM ? kg(w.distanceM / 1000) : '', notes: w.notes ?? '',
    exercises: template ? startingSets(template, last) : w.exercises.map((e) => ({ key: e.id, name: e.name, sets: e.sets.map(toDraft) })),
  }} />
}

function parse(draft: Draft, withSets: boolean): { input: WorkoutInput } | { error: string } {
  const exercises: NonNullable<WorkoutInput['exercises']> = []
  for (const e of withSets ? draft.exercises : []) {
    const sets = []
    for (const [i, s] of e.sets.entries()) {
      if (!s.reps.trim()) { if (s.weight.trim() && s.weight !== '0') return { error: `${e.name}, set ${i + 1}: enter the reps or clear the weight` }; continue }
      const reps = Number(s.reps), weightKg = decimal(s.weight)
      if (!Number.isInteger(reps) || reps < 1 || reps > 1000) return { error: `${e.name}, set ${i + 1}: reps must be a whole number` }
      if (s.weight.trim() && (weightKg === null || weightKg < 0 || weightKg > 1000)) return { error: `${e.name}, set ${i + 1}: check the weight` }
      sets.push({ reps, weightKg, warmup: s.warmup })
    }
    if (sets.length) exercises.push({ name: e.name, sets })
  }
  // A workout that was only marked as completed may stay without sets when its name or notes change.
  if (withSets && exercises.length === 0 && !(draft.version !== null && draft.exercises.length === 0)) return { error: 'Fill in at least one set' }
  if (!draft.title.trim()) return { error: 'Give the session a name' }
  const duration = decimal(draft.duration), distance = decimal(draft.distance)
  if (draft.duration.trim() && (duration === null || !Number.isInteger(duration) || duration < 1 || duration > 1440)) return { error: 'Enter the duration in whole minutes' }
  if (!withSets && draft.distance.trim() && (distance === null || distance <= 0 || distance > 1000)) return { error: 'Check the distance' }
  return { input: { id: draft.id, categoryId: draft.categoryId, templateId: draft.templateId, planId: draft.planId ?? null, title: draft.title.trim(), localDate: draft.date, durationMin: duration, distanceM: !withSets && distance ? Math.round(distance * 1000) : null, notes: draft.notes, exercises } }
}

/** Slides open to a delete button, or deletes when it is flung. The same action is in the set's menu. */
function SwipeAway({ label, onDelete, children }: { label: string; onDelete: () => void; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), run = useRef(onDelete)
  const [x] = useState(() => motionValue(0))
  useEffect(() => { run.current = onDelete })
  useLayoutEffect(() => x.on('change', (v) => { row.current!.style.transform = v ? `translate3d(${v}px,0,0)` : ''; button.current!.style.visibility = v < 0 ? 'visible' : 'hidden' }), [x])
  useEffect(() => {
    const el = row.current!
    let from = 0
    const away = (v?: number) => void spring(x, -el.offsetWidth - 20, v).then(() => run.current())
    // On the whole slot, so a swipe can also go on from the Delete button.
    return attachDrag(el.parentElement!, {
      axis: 'x', claim: ({ dx }) => dx < 0 || x.get() < 0, onStart: () => { x.stop(); from = x.get() },
      onMove: ({ dx }) => x.set(Math.min(0, from + dx)),
      onEnd: ({ vx }) => { const end = x.get() + project(vx); if (end < -el.offsetWidth * 0.62) away(vx); else spring(x, end < -48 ? -108 : 0, vx) },
      onTap: () => { if (x.get() < 0) spring(x, 0) },
    })
  }, [x])
  return <div className="set-slide"><button type="button" ref={button} className="set-delete" tabIndex={-1} aria-hidden onClick={onDelete}>{label}</button><div className="set-row set-grid" ref={row}>{children}</div></div>
}

function Editor({ d, initial, resumed = false }: { d: Prefill; initial: Draft; /** It was already unfinished, so leaving asks what to do with it. */ resumed?: boolean }) {
  const toast = useToast()
  const [draft, setDraft] = useState(initial)
  const [picking, setPicking] = useState(false), [leaving, setLeaving] = useState(false), [error, setError] = useState('')
  const editing = draft.version !== null
  const cat = d.categories.find((c) => c.id === draft.categoryId)
  const withSets = cat?.mode === 'sets'
  const dirty = resumed || draft !== initial
  const done = useRef(false), form = useRef<HTMLDivElement>(null)

  useEffect(() => { if (!editing && dirty && !done.current) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)) }, [draft, dirty, editing])

  const patch = (p: Partial<Draft>) => { setError(''); setDraft((x) => ({ ...x, ...p })) }
  const patchExercise = (key: string, fn: (sets: SetDraft[]) => SetDraft[]) => { setError(''); setDraft((x) => ({ ...x, exercises: x.exercises.map((e) => (e.key === key ? { ...e, sets: fn(e.sets) } : e)) })) }
  const patchSet = (ek: string, sk: string, p: Partial<SetDraft>) => patchExercise(ek, (sets) => sets.map((s) => (s.key === sk ? { ...s, ...p } : s)))
  const move = (i: number, by: number) => setDraft((x) => { const list = [...x.exercises], [e] = list.splice(i, 1); list.splice(i + by, 0, e!); return { ...x, exercises: list } })
  const removeExercise = (i: number) => { const e = draft.exercises[i]!; patch({ exercises: draft.exercises.filter((x) => x.key !== e.key) }); toast(`${e.name} removed`, () => setDraft((x) => ({ ...x, exercises: x.exercises.toSpliced(i, 0, e) }))) }

  const save = useMutation({
    mutationFn: async (input: WorkoutInput) => {
      if (editing) await api<Workout>(`/workouts/${draft.id}`, { method: 'PUT', body: { version: draft.version, workout: input } })
      else await api<Workout>('/workouts', { method: 'POST', body: input })
      // The workout is safe at this point. Not knowing its records only costs the celebration.
      return editing ? [] : api<Workout & { records: PersonalRecord[] }>(`/workouts/${draft.id}`).then((w) => w.records, () => [])
    },
    onSuccess: (records) => {
      done.current = true
      if (!editing) localStorage.removeItem(DRAFT_KEY)
      if (records.length) return nav.celebrate(draft.id)
      nav.back()
      toast(editing ? 'Changes saved' : 'Workout saved', editing ? undefined : { label: 'View', run: () => nav.go(`/workouts/${draft.id}`) })
    },
    onError: (e) => fail(e instanceof ApiError && e.code === 'offline' ? 'No connection. Your workout is kept on this phone, so you can save it again in a moment.' : e.message),
  })
  const fail = (message: string) => { setError(message); form.current?.closest('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' }) }
  const submit = () => { const r = parse(draft, withSets); if ('error' in r) fail(r.error); else save.mutate(r.input) }
  const cancel = () => { if (dirty) setLeaving(true); else nav.back() }
  // The return key walks through the weights and reps in reading order.
  const next = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key !== 'Enter') return; e.preventDefault(); const all = [...form.current!.querySelectorAll<HTMLInputElement>('.cellfield input')], n = all[all.indexOf(e.currentTarget) + 1]; if (n) n.focus(); else e.currentTarget.blur() }

  const details = (
    <Group label="Details">
      <Field label="Name"><input className="input" value={draft.title} maxLength={60} enterKeyHint="done" autoCapitalize="words" onChange={(e) => patch({ title: e.target.value })} /></Field>
      <label className="row"><span className="row-main">Date</span><span className="pill">{relativeDay(draft.date, d.today)}<input type="date" aria-label="Date" value={draft.date} max={d.today} onChange={(e) => e.target.value && patch({ date: e.target.value })} /></span></label>
      <Field label="Duration (min)"><input className="input num" inputMode="numeric" enterKeyHint="done" placeholder="Optional" value={draft.duration} onChange={(e) => patch({ duration: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></Field>
      {!withSets && <Field label="Distance (km)"><input className="input num" inputMode="decimal" enterKeyHint="done" placeholder="Optional" value={draft.distance} onChange={(e) => patch({ distance: e.target.value.replace(/[^\d.,]/g, '') })} /></Field>}
    </Group>
  )
  return (
    <Screen title={editing ? 'Edit workout' : draft.title || 'Log workout'} tabbed={false} leading={<GlassButton className="text" onClick={cancel}>Cancel</GlassButton>} trailing={<GlassButton prominent busy={save.isPending} onClick={submit}>Save</GlassButton>}>
      <div ref={form}>
        {error && <p className="notice enter" role="alert"><Warning size={20} />{error}</p>}
        {(editing || !draft.templateId) && <div className="chips" role="group" aria-label="Category" style={{ marginBottom: 14 }}>{d.categories.filter((c) => !c.deleted || c.id === initial.categoryId).map((c) => { const on = c.id === draft.categoryId; return <button type="button" key={c.id} className="chip" aria-pressed={on} style={on ? { background: c.color, color: inkOn(c.color) } : undefined} onClick={() => patch({ categoryId: c.id, ...(draft.title === cat?.name ? { title: c.name } : {}) })}>{!on && <i className="dot" style={{ background: c.color }} />}{c.name}</button> })}</div>}
        {!editing && draft.planId && <p className="foot" style={{ padding: '0 4px 14px' }}>Completes your planned workout.</p>}
        {!withSets && details}
        {withSets && (
          <>
            {draft.exercises.map((e, i) => {
              const last = d.last[e.name.toLowerCase()]
              let n = 0
              const body = e.sets.every((s) => !s.weight.trim())
              const items: MenuItem[] = [{ label: 'Bodyweight', checked: body, onClick: () => patchExercise(e.key, (sets) => sets.map((s) => ({ ...s, weight: body ? '0' : '' }))) }, 'divider', { label: 'Move up', icon: <Up size={19} />, disabled: i === 0, onClick: () => move(i, -1) }, { label: 'Move down', icon: <Down size={19} />, disabled: i === draft.exercises.length - 1, onClick: () => move(i, 1) }, 'divider', { label: 'Remove exercise', icon: <Trash size={19} />, danger: true, onClick: () => removeExercise(i) }]
              return (
                <section className={`exercise${initial.exercises.includes(e) ? '' : ' enter'}`} style={i === 0 ? { marginTop: 0 } : undefined} key={e.key} aria-label={e.name}>
                  <div className="exercise-head"><h2>{e.name}</h2><Menu label={`${e.name} options`} items={items}><More size={20} /></Menu></div>
                  {e.aim && e.aim.repsMin !== null && <p className="exercise-last num">Aim for {targetText(e.aim)}</p>}
                  {last && !editing && <p className="exercise-last num">{relativeDay(last.localDate, d.today)}: {last.sets.filter((s) => !s.warmup).map(setText).join(', ')}</p>}
                  <div className="set-grid head" aria-hidden><span>Set</span><span>kg</span><span>Reps</span></div>
                  {e.sets.map((s) => {
                    const label = s.warmup ? 'W' : String(++n), remove = () => patchExercise(e.key, (sets) => sets.filter((x) => x.key !== s.key))
                    return (
                      <SwipeAway key={s.key} label="Delete" onDelete={remove}>
                        <Menu className={`set-no num${s.warmup ? ' warm' : ''}`} label={`${e.name}, ${s.warmup ? 'warm-up set' : `set ${label}`}, options`} items={[{ label: 'Warm-up set', checked: s.warmup, onClick: () => patchSet(e.key, s.key, { warmup: !s.warmup }) }, 'divider', { label: 'Remove set', icon: <Trash size={19} />, danger: true, onClick: remove }]}>{label}</Menu>
                        <span className={`cellfield${error.startsWith(e.name) && Number(s.weight.replace(',', '.')) > 0 && !s.reps ? ' bad' : ''}`}><input inputMode="decimal" enterKeyHint="next" autoComplete="off" placeholder="–" aria-label={`${e.name}, set ${label}, weight in kilograms`} value={s.weight} onFocus={(x) => x.target.select()} onKeyDown={next} onChange={(x) => patchSet(e.key, s.key, { weight: x.target.value.replace(/[^\d.,]/g, '').slice(0, 7) })} /></span>
                        <span className={`cellfield${error.startsWith(e.name) && Number(s.weight.replace(',', '.')) > 0 && !s.reps ? ' bad' : ''}`}><input inputMode="numeric" enterKeyHint="next" autoComplete="off" placeholder={(e.aim && repsText(e.aim)) || '–'} aria-label={`${e.name}, set ${label}, reps`} value={s.reps} onFocus={(x) => x.target.select()} onKeyDown={next} onChange={(x) => patchSet(e.key, s.key, { reps: x.target.value.replace(/\D/g, '').slice(0, 4) })} /></span>
                      </SwipeAway>
                    )
                  })}
                  <button type="button" className="text-btn" onClick={() => patchExercise(e.key, (sets) => { const p = sets.at(-1); return [...sets, p ? { ...p, key: newId(), warmup: false } : blank()] })}><Plus size={18} />Add set</button>
                </section>
              )
            })}
            <button type="button" className="btn" style={{ marginTop: draft.exercises.length ? 12 : 0 }} onClick={() => setPicking(true)}><Plus size={20} />Add exercise</button>
            {draft.exercises.length > 0 && <p className="group-foot" style={{ marginBottom: 24 }}>Tap a set number to mark a warm-up or remove the set. Sets without reps are not saved. 0 kg means the weight is not filled in yet, so it never counts as a record. Leave the weight empty for bodyweight.</p>}
            {details}
          </>
        )}
        <section className="group" aria-label="Notes"><div className="card list"><Field label="Notes" stacked><textarea className="input" maxLength={4000} placeholder="How did it go?" value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} /></Field></div></section>
      </div>
      {picking && <ExercisePicker exercises={d.exercises.map((e) => e.name)} taken={draft.exercises.map((e) => e.name)} last={d.last} today={d.today} onClose={() => setPicking(false)} onPick={(name) => patch({ exercises: [...draft.exercises, { key: newId(), name, sets: d.last[name.toLowerCase()]?.sets.map(toDraft) ?? [blank(), blank(), blank()] }] })} />}
      {leaving && <Confirm title={editing ? 'Discard your changes?' : 'Leave this workout?'} text={editing ? undefined : 'You can keep it on this phone and finish it later.'} extra={editing ? undefined : { label: 'Keep for later', onClick: () => nav.back() }} action={editing ? 'Discard changes' : 'Discard workout'} cancel="Keep editing" onCancel={() => setLeaving(false)} onConfirm={() => { done.current = true; if (!editing) localStorage.removeItem(DRAFT_KEY); nav.back() }} />}
    </Screen>
  )
}

/* ── After saving a workout that broke records ── */
const KIND = { weight: 'Heaviest set', e1rm: 'Best estimated 1RM', reps: 'Most reps' }
export const recordValue = (r: PersonalRecord) => (r.kind === 'reps' ? `${r.value} reps` : r.kind === 'e1rm' ? `${Math.round(r.value)} kg` : `${kg(r.value)} kg × ${r.reps}`)
export const recordKind = (r: PersonalRecord) => KIND[r.kind]
export function SavedSheet({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['workout', id], queryFn: () => api<Workout & { records: PersonalRecord[] }>(`/workouts/${id}`) })
  const n = q.data?.records.length ?? 0
  return (
    <Sheet title="Workout saved" onClose={nav.closeSaved} detents={['medium', 'large']}>
      {q.data && (
        <>
          <div style={{ textAlign: 'center' }}><span className="tick big"><Check size={38} strokeWidth={2.6} /></span><h3 style={{ font: 'var(--t-title2)', marginTop: 14 }}>{n} new personal {n === 1 ? 'record' : 'records'}</h3><p className="muted">{q.data.title}</p></div>
          <div className="card list">{q.data.records.map((r) => <div className="row tall" key={r.exerciseId + r.kind}><span className="row-main"><span className="row-title">{r.exercise}</span><span className="row-sub">{recordKind(r)}</span></span><b className="num accent" style={{ fontWeight: 600 }}>{recordValue(r)}</b></div>)}</div>
          <SheetLink href={`/workouts/${id}`} className="btn">View workout</SheetLink>
        </>
      )}
    </Sheet>
  )
}
