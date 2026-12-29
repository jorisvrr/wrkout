'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { api, newId } from '@/lib/api'
import { formatDay, formatShort, type Day } from '@/lib/dates'
import { PART_LABEL, PARTS, WEEKDAYS, type Part } from '@/lib/schedule'
import type { Activity, Schedule } from '@/server/schedule'
import { CategoryTile, useColors } from './calendar'
import { Down, More, Note, Pause, Play, Plus, Repeat, Trash, Up } from './icons'
import { useNav } from './nav'
import { AmountFields, DateRow, details, kmText, PickRow, readKm, readMinutes } from './plans'
import { usePrefill, type Prefill } from './train'
import { Confirm, Empty, Field, GlassButton, Group, Loaded, Menu, Row, Screen, Segmented, Sheet, Switch, Tile, useCloseSheet, useToast } from './ui'

const NOTES = ['Work', 'School']
const useSchedule = () => useQuery({ queryKey: ['schedule'], queryFn: () => api<Schedule>('/schedule') })

export function ScheduleScreen() {
  const q = useSchedule(), pre = usePrefill(), qc = useQueryClient(), toast = useToast()
  const [edit, setEdit] = useState<{ item?: Activity; weekday: number } | null>(null), [remove, setRemove] = useState<Activity | null>(null)
  const file = useRef<HTMLInputElement>(null), [found, setFound] = useState<ScheduleFile | null>(null)
  const fail = (e: Error) => toast(e.message, undefined, 'error'), put = (s: Schedule) => qc.setQueryData(['schedule'], s)
  const whole = useMutation({ mutationFn: (body: { paused: boolean; resumeOn: Day | null }) => api<Schedule>('/schedule', { method: 'PATCH', body }), onMutate: (b) => qc.setQueryData<Schedule>(['schedule'], (s) => s && { ...s, ...b }), onSuccess: put, onError: (e) => { void qc.invalidateQueries({ queryKey: ['schedule'] }); fail(e) } })
  const pause = useMutation({ mutationFn: ({ i, paused }: { i: Activity; paused: boolean }) => api<Schedule>(`/schedule/${i.id}`, { method: 'PATCH', body: { paused, resumeOn: null } }), onSuccess: (s, { i, paused }) => { put(s); toast(`${i.title} ${paused ? 'paused' : 'resumed'}`, () => pause.mutate({ i, paused: !paused })) }, onError: fail })
  const order = useMutation({
    mutationFn: (ids: string[]) => api<Schedule>('/schedule/order', { method: 'PUT', body: { ids } }),
    onMutate: (ids) => qc.setQueryData<Schedule>(['schedule'], (s) => { if (!s) return s; const moved = ids.map((id) => s.items.find((i) => i.id === id)!); let n = 0; return { ...s, items: s.items.map((i) => (ids.includes(i.id) ? moved[n++]! : i)) } }),
    onSuccess: put, onError: (e) => { void qc.invalidateQueries({ queryKey: ['schedule'] }); fail(e) },
  })
  const cats = useColors(pre.data?.categories ?? [])
  const read = async (f: File | undefined) => { if (!f) return; try { setFound(parseFile(await f.text())) } catch { toast('This is not a WRKOUT schedule', undefined, 'error') } if (file.current) file.current.value = '' }
  const items = q.data?.items ?? [], first = items[0]?.from
  // Set up ahead of time, everything has the same first day. Then it is said once instead of on every row.
  const start = first && items.every((i) => i.from === first) ? first : null
  return (
    <Screen title="Training schedule" back={useNav().tab === 'settings' ? 'Settings' : 'Back'} trailing={items.length > 0 && <GlassButton label="Add an activity" onClick={() => setEdit({ weekday: 0 })}><Plus size={22} /></GlassButton>}>
      <input ref={file} type="file" accept="application/json,.json" hidden data-schedule-file onChange={(e) => void read(e.target.files?.[0])} />
      <Loaded query={q}>{(s) => items.length === 0 ? (
        <Empty icon={<Repeat size={32} />} title="Plan your week once" text="What you add here comes back every week, in your calendar and in the widgets."><button type="button" className="btn primary fit" onClick={() => setEdit({ weekday: 0 })}>Add an activity</button><button type="button" className="text-btn" onClick={() => file.current?.click()}>Add from a file</button></Empty>
      ) : (
        <>
          <Group label="Whole schedule" footer={start ? `Starts on ${formatDay(start)}. Nothing is planned before that day.` : s.paused ? 'Your planned sessions come back when you resume.' : undefined}>
            <div className="row"><span className="row-main">Pause the schedule</span><Switch label="Pause the schedule" checked={s.paused} onChange={(paused) => whole.mutate({ paused, resumeOn: null })} /></div>
            {s.paused && <DateRow label="Resume on" value={s.resumeOn} none="When I turn it back on" today={s.today} onChange={(resumeOn) => whole.mutate({ paused: true, resumeOn })} />}
          </Group>
          <div className={`week-plan${s.paused ? ' resting' : ''}`}>
            {WEEKDAYS.map((name, weekday) => {
              const day = items.filter((i) => i.weekday === weekday)
              return (
                <Group key={name} title={name} action={<button type="button" aria-label={`Add to ${name}`} onClick={() => setEdit({ weekday })}><Plus size={19} /></button>}>
                  {day.length === 0 && <p className="muted" style={{ padding: 'var(--pad)' }}>Nothing planned</p>}
                  {day.map((i) => {
                    // Morning comes before evening, so the order is only free within a part of the day.
                    const part = day.filter((x) => x.part === i.part), at = part.indexOf(i), ids = part.map((x) => x.id)
                    const move = (by: number) => { const l = [...ids]; l.splice(at, 1); l.splice(at + by, 0, i.id); order.mutate(day.flatMap((x) => (x.part === i.part ? [l.shift()!] : [x.id]))) }
                    const when = [i.paused && (i.resumeOn ? `Paused until ${formatShort(i.resumeOn)}` : 'Paused'), i.from && !start && `From ${formatShort(i.from)}`, i.until && `Until ${formatShort(i.until)}`].filter(Boolean).join(', ')
                    return (
                      <div className={`row tall sched${i.paused ? ' resting' : ''}`} key={i.id}>
                        <button type="button" className="plan-open" aria-label={`${i.title}, ${name.toLowerCase()} ${i.part}. Edit`} onClick={() => setEdit({ item: i, weekday })}>
                          {i.kind === 'note' ? <Tile><Note size={19} /></Tile> : <CategoryTile cat={cats.get(i.categoryId!)} />}
                          <span className="row-main"><span className="row-title">{i.title}</span><span className="row-sub num">{details(i)}</span>{when && <span className="row-sub num">{when}</span>}</span>
                        </button>
                        <Menu label={`${i.title} on ${name}, options`} items={[
                          { label: 'Move up', icon: <Up size={19} />, disabled: at === 0, onClick: () => move(-1) }, { label: 'Move down', icon: <Down size={19} />, disabled: at === part.length - 1, onClick: () => move(1) }, 'divider',
                          { label: i.paused ? 'Resume' : 'Pause', icon: i.paused ? <Play size={17} /> : <Pause size={19} />, onClick: () => pause.mutate({ i, paused: !i.paused }) }, { label: 'Remove', icon: <Trash size={19} />, danger: true, onClick: () => setRemove(i) },
                        ]}><More size={20} /></Menu>
                      </div>
                    )
                  })}
                </Group>
              )
            })}
          </div>
          <Group label="File" footer="Work and other notes are only shown on their day. They never count as training."><Row icon={<Tile><Plus size={19} /></Tile>} title="Add from a file" accent onClick={() => file.current?.click()} /></Group>
        </>
      )}</Loaded>
      {edit && pre.data && q.data && <ActivitySheet key={edit.item?.id ?? 'new'} item={edit.item} weekday={edit.weekday} d={pre.data} today={q.data.today} start={start} onClose={() => setEdit(null)} onRemove={setRemove} />}
      {remove && q.data && <RemoveSheet i={remove} others={items.filter((x) => x.seriesId === remove.seriesId && x.id !== remove.id)} today={q.data.today} onClose={() => setRemove(null)} />}
      {found && <FileSheet f={found} onClose={() => setFound(null)} />}
    </Screen>
  )
}

/* ── One activity ── */
type Form = { what: string; title: string; weekday: number; part: Part; duration: string; distance: string; startsOn: Day; from: Day; paused: boolean; resumeOn: Day | null }
const NOTE = 'note:'
function ActivitySheet({ item, weekday, d, today, start, onClose, onRemove }: { item?: Activity; weekday: number; d: Prefill; today: Day; start: Day | null; onClose: () => void; onRemove: (i: Activity) => void }) {
  const [initial] = useState<Form>(() => {
    const t = item ? undefined : d.templates[0], c = d.categories.find((x) => !x.deleted)!
    const begins = item?.from ?? start ?? today
    return {
      what: !item ? (t?.id ?? c.id) : item.kind === 'note' ? NOTE + (NOTES.includes(item.title) ? item.title : '') : d.templates.some((x) => x.id === item.templateId) ? item.templateId! : item.categoryId!,
      title: item?.title ?? t?.name ?? c.name, weekday, part: item?.part ?? 'morning', duration: item?.durationMin ? String(item.durationMin) : '', distance: kmText(item?.distanceM ?? null),
      startsOn: begins, from: begins, paused: item?.paused ?? false, resumeOn: item?.resumeOn ?? null,
    }
  })
  const [v, setV] = useState(initial), [busy, setBusy] = useState(false)
  const changed = (Object.keys(v) as (keyof Form)[]).filter((k) => k !== 'from' && v[k] !== initial[k])
  const bad = !v.title.trim() || readMinutes(v.duration) === undefined || readKm(v.distance) === undefined
  return (
    <Sheet title={item ? 'Edit activity' : 'New activity'} onClose={onClose} detents={['large']} dirty={changed.length > 0} trailing={<GlassButton type="submit" form="activity" prominent busy={busy} disabled={bad || (Boolean(item) && changed.length === 0)}>{item ? 'Save' : 'Add'}</GlassButton>}>
      <ActivityForm {...{ item, d, v, changed, today, setBusy, onRemove }} set={(p) => setV((x) => ({ ...x, ...p }))} />
    </Sheet>
  )
}
function ActivityForm({ item, d, v, set, changed, today, setBusy, onRemove }: { item?: Activity; d: Prefill; v: Form; set: (p: Partial<Form>) => void; changed: (keyof Form)[]; today: Day; setBusy: (b: boolean) => void; onRemove: (i: Activity) => void }) {
  const toast = useToast(), close = useCloseSheet(), qc = useQueryClient()
  const live = d.categories.filter((c) => !c.deleted), note = v.what.startsWith(NOTE), template = d.templates.find((t) => t.id === v.what)
  const category = note ? undefined : d.categories.find((c) => c.id === (template?.categoryId ?? v.what))
  const names = [...d.templates.map((t) => t.name), ...d.categories.map((c) => c.name), ...NOTES, '']
  const choose = (what: string) => {
    const title = what.startsWith(NOTE) ? what.slice(NOTE.length) : (d.templates.find((t) => t.id === what)?.name ?? live.find((c) => c.id === what)?.name ?? '')
    set({ what, ...(names.includes(v.title) ? { title } : {}) })
  }
  const content = () => ({ weekday: v.weekday, part: v.part, title: v.title.trim(), categoryId: category?.id ?? null, templateId: template?.id ?? null, durationMin: note ? null : readMinutes(v.duration)!, distanceM: category?.mode === 'session' ? readKm(v.distance)! : null })
  const touched = changed.some((k) => !['startsOn', 'paused', 'resumeOn'].includes(k)), begun = !item?.from
  const save = useMutation({
    mutationFn: () => item
      ? api<Schedule>(`/schedule/${item.id}`, { method: 'PATCH', body: { ...(touched ? { ...content(), from: v.from < v.startsOn ? v.startsOn : v.from } : {}), ...(changed.includes('startsOn') ? { startsOn: v.startsOn } : {}), ...(changed.some((k) => k === 'paused' || k === 'resumeOn') ? { paused: v.paused, resumeOn: v.resumeOn } : {}) } })
      : api<Schedule>('/schedule', { method: 'POST', body: { id: newId(), kind: note ? 'note' : 'training', ...content(), startsOn: v.startsOn } }),
    onMutate: () => setBusy(true), onSettled: () => setBusy(false), onError: (e) => toast(e.message, undefined, 'error'),
    onSuccess: (s) => { qc.setQueryData(['schedule'], s); close(); toast(item ? 'Schedule changed' : `Every ${WEEKDAYS[v.weekday]}: ${v.title.trim()}`) },
  })
  return (
    <form id="activity" style={{ display: 'grid', gap: 22 }} onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <Group label="Activity">
        <PickRow label="Activity" value={v.what} onChange={choose} options={item?.kind === 'note' ? [...NOTES.map((n) => ({ value: NOTE + n, label: n })), { value: NOTE, label: 'Something else' }]
          : [...d.templates.map((t) => ({ value: t.id, label: t.name })), 'divider', ...live.map((c) => ({ value: c.id, label: c.name })), ...(item ? [] : ['divider' as const, ...NOTES.map((n) => ({ value: NOTE + n, label: n })), { value: NOTE, label: 'Something else' }])]} />
        <Field label="Name"><input className="input" value={v.title} maxLength={60} placeholder={note ? 'Appointment' : 'Easy run'} enterKeyHint="done" autoCapitalize="sentences" onChange={(e) => set({ title: e.target.value })} /></Field>
        {!note && <AmountFields duration={v.duration} distance={category?.mode === 'session' ? v.distance : null} onDuration={(duration) => set({ duration })} onDistance={(distance) => set({ distance })} />}
      </Group>
      <Group label="When">
        <PickRow label="Every" value={v.weekday} options={WEEKDAYS.map((label, value) => ({ value, label }))} onChange={(weekday) => set({ weekday })} />
        <div className="row" style={{ paddingBlock: 10 }}><div style={{ flex: 1, marginBottom: -18 }}><Segmented label="Time of day" value={v.part} onChange={(part) => set({ part })} options={PARTS.map((value) => ({ value, label: PART_LABEL[value] }))} /></div></div>
        {(!item || !begun) && <DateRow label="First day" value={v.startsOn} today={today} onChange={(startsOn) => set({ startsOn, ...(v.from < startsOn ? { from: startsOn } : {}) })} />}
      </Group>
      {item && touched && <div className="enter"><Group label="Changes" footer={note ? undefined : 'Sessions before that day keep the old plan. Completed workouts and sessions you changed one by one stay as they are.'}><DateRow label="Changes count from" value={v.from} today={today} min={begun ? today : v.startsOn} onChange={(from) => set({ from })} /></Group></div>}
      {item && (
        <Group label="Pause">
          <div className="row"><span className="row-main">Pause this activity</span><Switch label="Pause this activity" checked={v.paused} onChange={(paused) => set({ paused, resumeOn: null })} /></div>
          {v.paused && <DateRow label="Resume on" value={v.resumeOn} none="When I turn it back on" today={today} onChange={(resumeOn) => set({ resumeOn })} />}
        </Group>
      )}
      {item && <button type="button" className="btn danger" onClick={() => close(() => onRemove(item))}>Remove from the schedule</button>}
    </form>
  )
}

/** An activity with a change set for later has a row for each, but it is one activity: removing it takes all of them, and says so. */
function RemoveSheet({ i, others, today, onClose }: { i: Activity; others: Activity[]; today: Day; onClose: () => void }) {
  const qc = useQueryClient(), toast = useToast()
  const remove = useMutation({ mutationFn: () => api<Schedule>(`/schedule/${i.id}?from=${today}`, { method: 'DELETE' }), onSuccess: (s) => { qc.setQueryData(['schedule'], s); toast(`${i.title} removed`) }, onError: (e) => toast(e.message, undefined, 'error') })
  const days = [...new Set([i, ...others].map((x) => x.weekday))].sort().map((d) => WEEKDAYS[d]).join(' and ')
  const all = others.length ? 'This removes it completely, including the change you set for later.' : '', rest = i.kind === 'note' ? '' : 'Its planned sessions leave your calendar. Completed workouts stay in your history.'
  return <Confirm title={`Remove ${i.title} on ${days}?`} text={[all, rest].filter(Boolean).join(' ') || undefined} action="Remove" onConfirm={() => remove.mutate()} onCancel={onClose} />
}

/* ── A schedule from a file ── */
type ScheduleFile = { startsOn: Day; templates: { name: string }[]; activities: { weekday: string; part: Part; title: string; category?: string; durationMin?: number | null; distanceM?: number | null }[] }
/** Only enough to show it. The server checks the rest before anything is added. */
function parseFile(text: string): ScheduleFile {
  const f = JSON.parse(text)
  if (f?.app !== 'wrkout' || f.kind !== 'schedule' || !Array.isArray(f.activities) || !Array.isArray(f.templates)) throw new Error()
  return f
}
function FileSheet({ f, onClose }: { f: ScheduleFile; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return <Sheet title="Add this schedule?" onClose={onClose} detents={['large']} trailing={<GlassButton type="submit" form="schedule-file" prominent busy={busy}>Add</GlassButton>}><FileBody f={f} setBusy={setBusy} /></Sheet>
}
function FileBody({ f, setBusy }: { f: ScheduleFile; setBusy: (b: boolean) => void }) {
  const toast = useToast(), close = useCloseSheet()
  const add = useMutation({
    mutationFn: () => api<{ templates: number; activities: number }>('/schedule/import', { method: 'POST', body: f }), onMutate: () => setBusy(true), onSettled: () => setBusy(false), onError: (e) => toast(e.message, undefined, 'error'),
    onSuccess: (n) => { close(); toast(n.templates + n.activities === 0 ? 'All of this was already there' : 'Schedule added') },
  })
  return (
    <form id="schedule-file" style={{ display: 'grid', gap: 22 }} onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
      <p className="muted">Starts on {formatDay(f.startsOn)}{f.templates.length ? `, with ${f.templates.length} workout templates` : ''}. What you already have stays as it is.</p>
      <Group label="Week">{WEEKDAYS.map((day) => {
        const list = f.activities.filter((a) => a.weekday === day)
        return list.length > 0 && <div className="row tall" key={day}><span className="row-main"><span className="row-title">{day}</span>{list.map((a, i) => <span className="row-sub num" key={i}>{`${a.title}, ${details({ part: a.part, durationMin: a.durationMin ?? null, distanceM: a.distanceM ?? null }).toLowerCase()}`}</span>)}</span></div>
      })}</Group>
    </form>
  )
}
