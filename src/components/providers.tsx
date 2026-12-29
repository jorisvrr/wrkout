'use client'
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { LockGate } from './lock'
import { FixtureMode, KeyboardInset, ToastProvider } from './ui'

export function Providers({ fixtures, locked, lockAfter, children }: { fixtures: boolean; locked: boolean; lockAfter: number | null; children: ReactNode }) {
  const [client] = useState(() => {
    const c: QueryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: 'always' /* a widget may have logged water meanwhile */ } },
      // Dashboard, calendar, records and streaks all derive from the same rows, so any write refreshes them together.
      mutationCache: new MutationCache({ onSuccess: () => { void c.invalidateQueries() } }),
    })
    return c
  })
  return <QueryClientProvider client={client}><FixtureMode value={fixtures}><ToastProvider><KeyboardInset /><LockGate locked={locked} after={lockAfter}>{children}</LockGate></ToastProvider></FixtureMode></QueryClientProvider>
}
