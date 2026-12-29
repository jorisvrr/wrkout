import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import '@/styles/tokens.css'
import '@/styles/app.css'

export const metadata: Metadata = {
  title: 'WRKOUT', description: 'Personal performance.', applicationName: 'WRKOUT',
  appleWebApp: { capable: true, title: 'WRKOUT', statusBarStyle: 'black-translucent' },
  icons: { icon: '/icons/icon.svg', apple: '/icons/apple-touch-icon.png' },
  // Only needed when Google asks to prove that this address is yours (Search Console, method "HTML tag").
  ...(process.env.GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION } } : {}),
  formatDetection: { telephone: false }, robots: { index: false, follow: false },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#111211', colorScheme: 'dark', interactiveWidget: 'resizes-content' }

// WRKOUT has one layout, the phone. Only the two public text pages open anywhere as they are. A desktop browser is sent to a frame with a real phone viewport before anything paints.
const frame = `if(top===self&&!/^\\/(preview|about|privacy)$/.test(location.pathname)&&matchMedia('(min-width:600px) and (hover:hover) and (pointer:fine)').matches)location.replace('/preview#'+location.pathname+location.search)`

// Follows the text size chosen in iOS Settings. -apple-system-body is 17 px at the default size; desktop systems answer 13 and are left alone.
const type = `(function(){var e=document.documentElement,s=e.style;function f(){s.font='-apple-system-body';var p=parseFloat(getComputedStyle(e).fontSize);s.font='';s.fontSize=p>=14&&p!==16?16*Math.min(1.35,Math.max(.85,p/17))+'px':''}f();document.addEventListener('visibilitychange',f)})()`

// Marks the installed app, which needs a correction to its height (see --short in tokens.css).
const installed = `if(navigator.standalone===true||matchMedia('(display-mode: standalone)').matches)document.documentElement.dataset.installed=''`

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: `${frame};${installed};${type}` }} /></head>
      <body>{children}</body>
    </html>
  )
}
