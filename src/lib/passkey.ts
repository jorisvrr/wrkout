import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser'
import { api, ApiError } from './api'

/** What the owner calls it on this device. */
export function faceName() {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  return /iPhone/.test(ua) ? 'Face ID' : /Macintosh/.test(ua) ? 'Touch ID' : 'your device'
}
/** Browsers only offer it on https and on this computer itself, not on a http address in the home network. */
export async function canUseFaceId() {
  return typeof window !== 'undefined' && window.isSecureContext && typeof PublicKeyCredential !== 'undefined' && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false))
}
/** Turns a dismissed prompt into null; everything else is a real error. */
async function ask<T>(prompt: () => Promise<T>): Promise<T | null> {
  try { return await prompt() } catch (e) {
    const name = (e as Error & { cause?: Error }).name, cause = (e as Error & { cause?: Error }).cause?.name
    if ([name, cause].some((n) => n === 'NotAllowedError' || n === 'AbortError')) return null
    if ([name, cause].includes('InvalidStateError')) throw new ApiError(409, 'passkey_exists', 'This device is already set up')
    throw new ApiError(0, 'passkey', `${faceName() === 'your device' ? 'This' : faceName()} did not work here. Use your password.`)
  }
}
export async function addPasskey(): Promise<boolean> {
  const optionsJSON = await api<PublicKeyCredentialCreationOptionsJSON>('/auth/passkeys/options', { method: 'POST' })
  const { startRegistration } = await import('@simplewebauthn/browser')
  const response = await ask(() => startRegistration({ optionsJSON }))
  if (!response) return false
  await api('/auth/passkeys', { method: 'POST', body: response })
  return true
}
/** Signs in, or opens a locked app again. False when the owner dismissed Face ID. */
export async function passkeySignIn(): Promise<boolean> {
  const optionsJSON = await api<PublicKeyCredentialRequestOptionsJSON>('/auth/passkey/options', { method: 'POST' })
  const { startAuthentication } = await import('@simplewebauthn/browser')
  const response = await ask(() => startAuthentication({ optionsJSON }))
  if (!response) return false
  await api('/auth/passkey', { method: 'POST', body: response })
  return true
}
