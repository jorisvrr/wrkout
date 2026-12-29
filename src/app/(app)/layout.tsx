import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { Providers } from '@/components/providers'
import { dataMode, getDb } from '@/db/client'
import { COOKIE, sessionFromToken } from '@/server/auth'

export default async function AppLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get(COOKIE)?.value
  const session = token ? await sessionFromToken(await getDb(), token, 'cookie') : null
  if (!session) redirect('/login')
  return <Providers fixtures={dataMode() === 'fixtures'} locked={session.locked} lockAfter={session.lockAfterMin}>{children}</Providers>
}
