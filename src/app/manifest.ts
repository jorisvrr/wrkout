import type { MetadataRoute } from 'next'
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/', name: 'WRKOUT', short_name: 'WRKOUT', description: 'Personal performance.', start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait',
    background_color: '#111211', theme_color: '#111211',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
