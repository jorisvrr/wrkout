import Link from 'next/link'
import type { ReactNode } from 'react'
import { Bars } from '@/components/icons'

/** The only pages without a sign-in. They are plain text: no database, no personal data, nothing about the owner. */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="public"><div>
      <header><Link href="/about" className="brand"><Bars size={26} />WRKOUT</Link><nav><Link href="/about">About</Link><Link href="/privacy">Privacy</Link></nav></header>
      <main>{children}</main>
      <footer>WRKOUT is an independent personal project. It is not made or endorsed by Google or Fitbit.</footer>
    </div></div>
  )
}
