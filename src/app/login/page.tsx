import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getDb } from '@/db/client'
import { COOKIE, hasOwner, sessionFromToken } from '@/server/auth'
import { hasPasskey } from '@/server/passkeys'
import { AuthForm } from './form'

export const dynamic = 'force-dynamic'
export default async function LoginPage() {
  const db = await getDb()
  const token = (await cookies()).get(COOKIE)?.value
  if (token && (await sessionFromToken(db, token, 'cookie'))) redirect('/')
  return <AuthForm setup={!(await hasOwner(db))} face={await hasPasskey(db)} needsCode={Boolean(process.env.SETUP_TOKEN || process.env.VERCEL)} />
}
