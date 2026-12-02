import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import type { Plugin } from "vite"
import { defineConfig } from "vite"
import { VitePWA } from 'vite-plugin-pwa'

function getSiteOrigin() {
  const configuredUrl = process.env.VITE_SITE_URL?.trim()
  const productionDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  const rawUrl = configuredUrl || (productionDomain ? `https://${productionDomain}` : undefined)
  if (!rawUrl) return undefined

  const url = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`)
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('VITE_SITE_URL must use HTTPS.')
  }
  return url.origin
}

function aplymacSeoPlugin(): Plugin {
  return {
    name: 'aplymac-seo',
    transformIndexHtml(html) {
      const origin = getSiteOrigin()
      if (!origin) return html

      const structuredData = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: 'Aplymac',
        description: 'Create consistent photo watermarks in your browser with text or your logo, then export locally.',
        applicationCategory: 'PhotographyApplication',
        operatingSystem: 'Web browser',
        url: origin,
      })
      const seoTags = [
        `<link rel="canonical" href="${origin}/" />`,
        `<meta property="og:url" content="${origin}/" />`,
        `<script type="application/ld+json">${structuredData}</script>`,
      ].join('\n    ')
      return html.replace('</head>', `    ${seoTags}\n  </head>`)
    },
    generateBundle() {
      const origin = getSiteOrigin()
      const sitemapLine = origin ? `Sitemap: ${origin}/sitemap.xml\n` : ''
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\n${sitemapLine}`,
      })

      if (!origin) return
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${origin}/</loc></url>\n</urlset>\n`,
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    aplymacSeoPlugin(),
    react(), 
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'brand/mark-sign-light.svg',
        'brand/mark-sign-dark.svg',
        'icons/apple-touch-icon.png',
        'icons/favicon-32.png',
        'icons/favicon-48.png',
      ],
      manifest: {
        name: 'Aplymac — Make It Yours',
        short_name: 'Aplymac',
        description: 'Create consistent photo watermarks with text or your logo, then export locally.',
        theme_color: '#0b0b14',
        background_color: '#0b0b14',
        display: 'standalone',
        orientation: 'any',
        id: '/',
        start_url: '/',
        scope: '/',
        lang: 'en',
        categories: ['photo', 'productivity', 'utilities'],
        icons: [
          { src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5000000,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365 // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      }
    })
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})