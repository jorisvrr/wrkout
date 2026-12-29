import 'server-only'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

function key() {
  const k = Buffer.from(process.env.HEALTH_TOKEN_KEY ?? '', 'base64')
  if (k.length !== 32) throw new Error('HEALTH_TOKEN_KEY must be 32 bytes, base64 encoded')
  return k
}
/** AES-256-GCM. The label is authenticated, so a refresh token cannot be swapped into another column unnoticed. */
export function seal(plain: string, label: string) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv).setAAD(Buffer.from(label))
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return `v1.${Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url')}`
}
export function open(sealed: string, label: string) {
  const b = Buffer.from(sealed.replace(/^v1\./, ''), 'base64url')
  const d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)).setAAD(Buffer.from(label)).setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}
