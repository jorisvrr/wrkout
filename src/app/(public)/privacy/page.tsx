import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'WRKOUT: privacy policy', description: 'What WRKOUT reads from Google Health, where it is stored and how it is deleted.' }

export default function Privacy() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="lead">WRKOUT is a private, non-commercial app with one user: its owner, who developed it for their own personal use. There is no public registration, and other people cannot get an account.</p>
      <p className="foot">Last changed on 29 December 2026</p>

      <h2>What WRKOUT reads from Google Health</h2>
      <p>Only after the owner connects their own Google account and approves the permissions. The integration is read-only: WRKOUT cannot add, change or delete anything in Google Health.</p>
      <ul>
        <li><b>Activity and fitness:</b> steps, calories and active zone minutes, for the daily totals and charts.</li>
        <li><b>Health metrics:</b> heart rate, resting heart rate, heart rate variability, breathing rate, blood oxygen and skin temperature, for the strain and recovery estimates.</li>
        <li><b>Sleep:</b> sleep times and stages, for the sleep overview and sleep score.</li>
        <li><b>Settings:</b> the tracker’s name, battery level and last sync time, to show whether data is up to date.</li>
      </ul>
      <p>WRKOUT does not read the owner’s name, email address, contacts or location from Google.</p>

      <h2>What else it stores</h2>
      <ul>
        <li>What the owner enters: workouts, plans, templates, notes, water and settings, including birth year and sex if filled in.</li>
        <li>What is needed to sign in: a hashed password, public keys for Face ID, and the names of signed-in devices. Face ID itself stays on the device; WRKOUT never receives a face or fingerprint.</li>
      </ul>

      <h2>How it is used</h2>
      <p>Google Health data is used solely to show the owner their own fitness and performance statistics: in the dashboard, in the estimates WRKOUT calculates, and in the owner’s widgets.</p>
      <ul>
        <li>No advertising, no monetization and no sale of personal data.</li>
        <li>Health data is not shared with third parties for advertising or analytics. WRKOUT contains no analytics or tracking.</li>
        <li>The data is not used to train AI models.</li>
      </ul>
      <p>The use of information received from the Google Health API will adhere to the <a href="https://developers.google.com/health/policies/health-api-developer-user-data-policy">Google Health API Developer and User Data Policy</a>, including the Limited Use requirements.</p>

      <h2>Where it is stored and who can see it</h2>
      <ul>
        <li><b>Vercel</b> runs the app and <b>Neon</b> stores the database. They process the data only to provide that service. Vercel also keeps short technical logs of requests, such as time, address and IP address.</li>
        <li>The owner’s <b>iPhone</b> keeps a copy of the latest numbers for the widgets.</li>
        <li>Nobody else receives the data, unless the law requires it.</li>
      </ul>

      <h2>How it is protected</h2>
      <p>Connections to the hosted app are encrypted. The keys that give access to Google Health are encrypted separately in the database and are never sent to the browser or the iPhone. All personal functions and data need a sign-in; only this policy and the About page are public.</p>

      <h2>Cookies</h2>
      <p>One cookie keeps the owner signed in. An unfinished workout is saved in the browser until it is finished or discarded. There are no tracking cookies.</p>

      <h2>How long it is kept, and deleting it</h2>
      <ul>
        <li>Data stays until the owner deletes it.</li>
        <li><b>Disconnect</b>, under Settings, Google Health, stops the import, deletes the access keys and asks Google to withdraw the access. Measurements that were already imported stay.</li>
        <li><b>Delete Google Health data</b>, on the same screen, does this too and also deletes every imported measurement from the database.</li>
        <li>Access can also be ended at Google, under <a href="https://myaccount.google.com/connections">third-party connections</a>.</li>
        <li>When WRKOUT is no longer used, its database is deleted, with everything in it. The database provider’s backups expire after that.</li>
      </ul>

      <h2>Contact</h2>
      <p>For questions about this policy, use the developer’s contact address on Google’s permission screen for WRKOUT.</p>
    </>
  )
}
