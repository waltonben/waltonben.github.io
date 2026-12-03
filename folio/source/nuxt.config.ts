export default defineNuxtConfig({
  compatibilityDate: '2026-12-03',
  devtools: { enabled: false },
  ssr: false,
  css: ['~/assets/reader.css'],
  runtimeConfig: {
    public: { pdfjsBase: '' },
  },
  app: {
    head: {
      title: 'Folio — PDF flipbook reader',
      htmlAttrs: { lang: 'en-GB' },
      meta: [{ name: 'description', content: 'Open a PDF and read it as a flipbook.' }],
    },
  },
})
