'use client'
import { useEffect, useRef, useState } from 'react'

const DEVICES = [
  { name: 'iPhone 18 Pro / 17 / 16 Pro', w: 402, h: 874, top: 62, bottom: 34 },
  { name: 'iPhone 16 / 15', w: 393, h: 852, top: 59, bottom: 34 },
  { name: 'iPhone 18 Pro Max / 16 Pro Max', w: 440, h: 956, top: 62, bottom: 34 },
  { name: 'iPhone 17e / 14', w: 390, h: 844, top: 47, bottom: 34 },
  { name: 'iPhone SE', w: 375, h: 667, top: 20, bottom: 0 },
]

/** The app runs in an iframe with the phone's exact size, so viewport units, fixed bars and sheets behave as they do on the device. */
export function Preview() {
  const [size, setSize] = useState(DEVICES[0]!)
  const [src, setSrc] = useState<string | null>(null)
  const [room, setRoom] = useState(Infinity)
  const ref = useRef<HTMLIFrameElement>(null)
  // The phone shrinks to fit a short window. Inside, the app still sees the full iPhone size.
  const scale = Math.min(1, Math.max(0.4, room / (size.h + 20)))

  useEffect(() => {
    const measure = () => setRoom(innerHeight - 82)
    measure(); addEventListener('resize', measure)
    return () => removeEventListener('resize', measure)
  }, [])

  useEffect(() => {
    const path = location.hash.slice(1)
    setSrc(path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/preview') ? path : '/')
    const saved = localStorage.getItem('wrkout.preview')
    if (saved) try { setSize(JSON.parse(saved)) } catch { /* keep the default */ }
    const t = setInterval(() => {
      const l = ref.current?.contentWindow?.location
      if (!l || l.href === 'about:blank') return
      const hash = `#${l.pathname}${l.search}`
      if (hash !== location.hash) history.replaceState(null, '', hash)
    }, 700)
    return () => clearInterval(t)
  }, [])

  const insets = () => {
    const root = ref.current?.contentDocument?.documentElement
    root?.style.setProperty('--safe-top', `${size.top}px`)
    root?.style.setProperty('--safe-bottom', `${size.bottom}px`)
  }
  useEffect(() => { insets(); if (src) localStorage.setItem('wrkout.preview', JSON.stringify(size)) })

  const custom = (patch: Partial<typeof size>) => setSize((s) => ({ ...s, ...patch, name: 'Custom' }))
  return (
    <main className="preview">
      <form onSubmit={(e) => e.preventDefault()}>
        <label>Preview <select value={size.name} onChange={(e) => { const d = DEVICES.find((x) => x.name === e.target.value); if (d) setSize(d) }}>
          {DEVICES.map((d) => <option key={d.name}>{d.name}</option>)}
          {size.name === 'Custom' && <option>Custom</option>}
        </select></label>
        <input aria-label="Width" type="number" min={320} max={600} value={size.w} onChange={(e) => custom({ w: Number(e.target.value) })} />×
        <input aria-label="Height" type="number" min={480} max={1100} value={size.h} onChange={(e) => custom({ h: Number(e.target.value) })} />
      </form>
      <div className="phone-fit" style={{ width: (size.w + 20) * scale, height: (size.h + 20) * scale }}>
      <div className="phone" style={{ width: size.w + 20, transform: scale < 1 ? `scale(${scale})` : undefined }}>
        {src && <iframe ref={ref} title="WRKOUT on iPhone" src={src} width={size.w} height={size.h} onLoad={insets} />}
        {size.top > 40 && <div className="island" />}
        {size.bottom > 0 && <div className="home" />}
      </div>
      </div>
    </main>
  )
}
