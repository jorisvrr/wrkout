/** The lock lives outside React, because the API client has to be able to close it. The server decides; this only follows. */
type State = { locked: boolean; /** null never, 0 every time, otherwise minutes away. */ after: number | null }
let state: State = { locked: false, after: null }
const listeners = new Set<() => void>()
const set = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((f) => f()) }

/** Kept for as long as the app is open and gone when it is closed, which is exactly what "every time it opens" needs. */
const OPEN = 'wrkout-open'
const mark = (open: boolean) => { try { if (open) sessionStorage.setItem(OPEN, '1'); else sessionStorage.removeItem(OPEN) } catch { /* storage switched off: ask again */ } }
export const markOpen = () => mark(true)
export const wasOpen = () => { try { return sessionStorage.getItem(OPEN) === '1' } catch { return false } }

export const lockStore = {
  get: () => state,
  subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } },
  start: (s: State) => { state = s },
  setAfter: (after: number | null) => { markOpen(); set({ after }) },
  lock: () => { mark(false); if (!state.locked) set({ locked: true }) },
  open: () => { markOpen(); set({ locked: false }) },
}
