import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const projects = readdirSync(join(process.cwd(), 'content/projects'))
  .filter(file => file.endsWith('.json'))
  .map(file => JSON.parse(readFileSync(join(process.cwd(), 'content/projects', file), 'utf8')))

export default defineNuxtConfig({
  compatibilityDate: '2026-07-01',
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  app: {
    baseURL: process.env.NUXT_APP_BASE_URL || '/',
    head: {
      htmlAttrs: { lang: 'en-GB' },
      title: 'Ben Walton — Design & Creative',
      meta: [{ name: 'theme-color', content: '#FAFAFA' }],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: `${process.env.NUXT_APP_BASE_URL || '/'}favicon.svg` },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;450;500;550;600;650;700;800;900&display=swap' }
      ]
    },
    pageTransition: { name: 'page', mode: 'out-in' }
  },
  nitro: {
    prerender: {
      crawlLinks: true,
      failOnError: true,
      routes: ['/', '/about', '/play', ...projects.filter(project => project.published).map(project => `/${project.slug}`)]
    }
  },
  typescript: { strict: true }
})
