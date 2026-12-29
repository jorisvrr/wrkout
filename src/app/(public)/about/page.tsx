import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'WRKOUT: a personal training dashboard', description: 'A private dashboard that shows one person’s training next to their own Google Health measurements.' }

export default function About() {
  return (
    <>
      <h1>A personal training dashboard</h1>
      <p className="lead">WRKOUT brings its owner’s workouts, water and Fitbit measurements together on one iPhone. It is a private, non-commercial app, made by one person for their own use.</p>
      <h2>What it does</h2>
      <ul>
        <li><b>Training.</b> Log and plan workouts, keep sets and weights, and see records, a calendar and a weekly streak.</li>
        <li><b>Activity and sleep.</b> Show steps, calories, active minutes, heart rate and sleep from the owner’s Google Health account.</li>
        <li><b>Condition.</b> Estimate strain, recovery and a sleep score from those measurements. These are WRKOUT’s own estimates, not Fitbit scores and not medical advice.</li>
        <li><b>Widgets.</b> Show the same numbers on the iPhone Home Screen and log water from there.</li>
      </ul>
      <h2>Why it asks for Google Health</h2>
      <p>Only to show the owner their own fitness and performance statistics. Without access, the activity, sleep and condition screens stay empty. The connection is read-only: WRKOUT cannot change or delete anything in Google Health, and the owner can end the access at any time.</p>
      <h2>Who can use it</h2>
      <p>One person: the owner, who also develops it. There is no public registration, and there are no other users. All personal functions need a sign-in; only this page and the privacy policy are public.</p>
      <p>WRKOUT makes no money. It has no advertising and no paid features, and personal data is never sold.</p>
      <p className="links"><Link href="/privacy" className="btn primary">Read the privacy policy</Link><Link href="/login" className="btn">Owner sign-in</Link></p>
    </>
  )
}
