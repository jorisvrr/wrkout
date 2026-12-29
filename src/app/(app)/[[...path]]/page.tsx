import { Shell } from '@/components/shell'

/** One page for the whole app. The shell decides which screen an address means, so moving between screens never reloads anything. */
export default async function Page({ params, searchParams }: { params: Promise<{ path?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : []))).toString()
  return <Shell path={`/${((await params).path ?? []).join('/')}${query ? `?${query}` : ''}`} />
}
