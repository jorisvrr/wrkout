'use client'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { api, newId } from '@/lib/api'
import type { Template } from '@/server/training'
import { inkOn } from './calendar'
import { ExercisePicker } from './exercise-picker'
import { Down, More, Plus, Trash, Up, Warning } from './icons'
import { nav } from './nav'
import { usePrefill, type Prefill } from './train'
import { Confirm, Field, GlassButton, Group, Loaded, Menu, Screen, Stepper, useToast } from './ui'

const Cancel = () => <GlassButton className="text" onClick={() => nav.back()}>Cancel</GlassButton>
export function TemplateScreen({ id }: { id: string }) {
  const q = usePrefill()
  const t = q.data?.templates.find((x) => x.id === id)
  if (!q.data) return <Screen title="Template" tabbed={false} leading={<Cancel />}><Loaded query={q}>{() => null}</Loaded></Screen>
  return id !== 'new' && !t ? <Screen title="Template" tabbed={false} leading={<Cancel />}><p className="muted">This template no longer exists.</p></Screen> : <Form d={q.data} t={t} />
}

function Form({ d, t }: { d: Prefill; t?: Template }) {
  const toast = useToast()
  const live = d.categories.filter((c) => !c.deleted && c.mode === 'sets')
  const [name, setName] = useState(t?.name ?? ''), [categoryId, setCategory] = useState(t?.categoryId ?? live[0]?.id ?? '')
  const [initial] = useState(() => t?.exercises.map((e) => ({ key: newId(), name: e.name, sets: e.sets })) ?? [])
  const [list, setList] = useState(initial)
  const [picking, setPicking] = useState(false), [asking, setAsking] = useState<'delete' | 'leave' | null>(null), [error, setError] = useState('')
  const dirty = list !== initial || name !== (t?.name ?? '') || categoryId !== (t?.categoryId ?? live[0]?.id ?? '')
  const save = useMutation({
    mutationFn: () => api(t ? `/templates/${t.id}` : '/templates', { method: t ? 'PUT' : 'POST', body: { name, categoryId, exercises: list.map(({ name, sets }) => ({ name, sets })) } }),
    onSuccess: () => { nav.back(); toast('Template saved') }, onError: (e) => setError(e.message),
  })
  const remove = useMutation({ mutationFn: () => api(`/templates/${t!.id}`, { method: 'DELETE' }), onSuccess: () => { nav.back(); toast('Template deleted') }, onError: (e) => setError(e.message) })
  const move = (i: number, by: number) => setList((l) => { const c = [...l], [e] = c.splice(i, 1); c.splice(i + by, 0, e!); return c })
  const submit = () => { if (!name.trim()) setError('Enter a name'); else if (!categoryId) setError('First create a category that logs sets and weights'); else save.mutate() }
  return (
    <Screen title={t ? 'Edit template' : 'New template'} tabbed={false} leading={<GlassButton className="text" onClick={() => (dirty ? setAsking('leave') : nav.back())}>Cancel</GlassButton>} trailing={<GlassButton prominent busy={save.isPending} onClick={submit}>Save</GlassButton>}>
      {error && <p className="notice enter" role="alert"><Warning size={20} />{error}</p>}
      <Group label="Template"><Field label="Name"><input className="input" value={name} maxLength={40} placeholder="Push, Upper body" enterKeyHint="done" autoCapitalize="words" onChange={(e) => { setError(''); setName(e.target.value) }} /></Field></Group>
      {live.length > 1 && <div className="chips" role="group" aria-label="Category" style={{ marginTop: 14 }}>{live.map((c) => { const on = c.id === categoryId; return <button type="button" className="chip" key={c.id} aria-pressed={on} style={on ? { background: c.color, color: inkOn(c.color) } : undefined} onClick={() => setCategory(c.id)}>{!on && <i className="dot" style={{ background: c.color }} />}{c.name}</button> })}</div>}
      <section className="group" aria-label="Exercises">
        <div className="group-head"><h2>Exercises</h2></div>
        {list.length > 0 && <div className="card list">{list.map((e, i) => (
          <div key={e.key} className={`row${initial.includes(e) ? '' : ' enter'}`} style={{ paddingRight: 4, gap: 4 }}>
            <span className="row-main"><span className="row-title">{e.name}</span><span className="row-sub num">{e.sets} {e.sets === 1 ? 'set' : 'sets'}</span></span>
            <Stepper less={`Fewer sets of ${e.name}`} more={`More sets of ${e.name}`} canLess={e.sets > 1} canMore={e.sets < 20} onStep={(by) => setList((l) => l.map((x) => (x.key === e.key ? { ...x, sets: x.sets + by } : x)))} />
            <Menu label={`${e.name} options`} items={[{ label: 'Move up', icon: <Up size={19} />, disabled: i === 0, onClick: () => move(i, -1) }, { label: 'Move down', icon: <Down size={19} />, disabled: i === list.length - 1, onClick: () => move(i, 1) }, 'divider', { label: 'Remove exercise', icon: <Trash size={19} />, danger: true, onClick: () => setList((l) => l.filter((x) => x.key !== e.key)) }]}><More size={20} /></Menu>
          </div>
        ))}</div>}
        <button type="button" className="btn" style={{ marginTop: list.length ? 12 : 0 }} onClick={() => setPicking(true)}><Plus size={20} />Add exercise</button>
      </section>
      {t && <button type="button" className="btn danger" style={{ marginTop: 32 }} onClick={() => setAsking('delete')}>Delete template</button>}
      {asking === 'delete' && <Confirm title={`Delete ${t!.name}?`} text="Workouts you logged with it stay in your history." action="Delete template" onConfirm={() => remove.mutate()} onCancel={() => setAsking(null)} />}
      {asking === 'leave' && <Confirm title="Discard your changes?" action="Discard changes" cancel="Keep editing" onConfirm={() => nav.back()} onCancel={() => setAsking(null)} />}
      {picking && <ExercisePicker exercises={d.exercises.map((e) => e.name)} taken={list.map((e) => e.name)} last={d.last} today={d.today} onClose={() => setPicking(false)} onPick={(n) => setList((l) => [...l, { key: newId(), name: n, sets: 3 }])} />}
    </Screen>
  )
}
