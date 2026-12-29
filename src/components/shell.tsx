'use client'
import { useEffect, useState } from 'react'
import { CalendarScreen } from './calendar-screen'
import { EditScreen, LogChooser, LogScreen, SavedSheet } from './editor'
import { Bars, CalendarFill, Dumbbell, Gear, Plus } from './icons'
import { A, nav, NavProvider, TabStack, TAB_PATH, useNav, type Route, type TabId } from './nav'
import { ScheduleScreen } from './schedule'
import { Access, Categories, Health, HealthSetup, Scores, SettingsHome, WaterSettings } from './settings'
import { TemplateScreen } from './template-editor'
import { PlanSheet } from './plans'
import { Today } from './today'
import { Train } from './train'
import { Cover, Overlay, useLens } from './ui'
import { WorkoutDetail } from './workout-detail'

const TABS: { id: TabId; label: string; Icon: typeof Bars; Root: () => React.ReactNode }[] = [
  { id: 'today', label: 'Today', Icon: Bars, Root: Today },
  { id: 'calendar', label: 'Calendar', Icon: CalendarFill, Root: CalendarScreen },
  { id: 'training', label: 'Training', Icon: Dumbbell, Root: Train },
  { id: 'settings', label: 'Settings', Icon: Gear, Root: SettingsHome },
]
const PUSHED: Record<string, () => React.ReactNode> = {
  '/settings/categories': Categories, '/settings/health': Health, '/settings/schedule': ScheduleScreen, '/settings/health/setup': HealthSetup, '/settings/scores': Scores, '/settings/water': WaterSettings, '/settings/access': Access,
}
function renderPushed(path: string) {
  const Page = PUSHED[path.split('?')[0]!]
  return Page ? <Page /> : <WorkoutDetail id={path.split('/')[2]!} />
}
function renderCover(path: string) {
  const [name = '', query] = path.split('?'), part = name.split('/'), q = new URLSearchParams(query)
  if (part[1] === 'templates') return <TemplateScreen id={part[2]!} />
  if (part[1] === 'workouts') return <EditScreen id={part[2]!} addSets={q.has('sets')} />
  return <LogScreen template={q.get('template')} category={q.get('category')} date={q.get('date')} plan={q.get('plan')} resume={q.has('resume')} />
}

export function Shell({ path }: { path: string }) {
  return <NavProvider path={path}><Tabs /><Covers /><Chooser /></NavProvider>
}
function Tabs() {
  const { tab } = useNav()
  // The open tab first; the others follow when the phone is idle, so switching never has to wait.
  const [all, setAll] = useState(false), [seen, setSeen] = useState<TabId[]>([tab])
  if (!seen.includes(tab)) setSeen([...seen, tab])
  useEffect(() => { const t = setTimeout(() => setAll(true), 1500); return () => clearTimeout(t) }, [])
  return (
    <div id="shell">
      {TABS.map(({ id, Root }) => (all || seen.includes(id)) && <TabStack key={id} tab={id} active={id === tab} root={<Root />} render={renderPushed} />)}
      <Dock />
    </div>
  )
}
/** Four destinations in one glass capsule. Adding a workout is an action, not a place, so it stands apart. */
function Dock() {
  const { tab } = useNav()
  const [box, lens] = useLens(TABS.length, TABS.findIndex((t) => t.id === tab), (i) => nav.tab(TABS[i]!.id))
  return (
    <div className="dock">
      <nav className="tabs glass" aria-label="Main"><div className="segments" ref={box}>
        <span className="lens" ref={lens} style={{ width: '25%' }} aria-hidden><i /></span>
        {TABS.map(({ id, label, Icon }) => <A key={id} data-seg className="tab" href={TAB_PATH[id]} aria-current={id === tab ? 'page' : undefined}><Icon size={25} />{label}</A>)}
      </div></nav>
      <button type="button" className="add glass-btn prominent" aria-label="Log a workout" onClick={() => nav.choose()}><Plus size={27} /></button>
    </div>
  )
}
function Covers() {
  const { cover } = useNav()
  const [shown, setShown] = useState<Route | null>(null)
  if (cover && shown?.key !== cover.key) setShown(cover)
  return shown && <Overlay><Cover open={cover !== null} onGone={() => setShown(null)} label={shown.path.startsWith('/templates') ? 'Template' : 'Workout'}><div key={shown.key} style={{ display: 'contents' }}>{renderCover(shown.path)}</div></Cover></Overlay>
}
function Chooser() {
  const { choose, saved, plan, cover } = useNav()
  // Once the editor has slid over the chooser, the chooser is no longer needed.
  useEffect(() => { if (!cover || !choose) return; const t = setTimeout(nav.closeChooser, 600); return () => clearTimeout(t) }, [cover, choose])
  return <>{choose && <LogChooser date={choose.date} />}{saved && <SavedSheet id={saved} />}{plan && <PlanSheet key={plan} id={plan} />}</>
}
