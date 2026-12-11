export default defineNuxtConfig({
  devtools: { enabled: false },
  css: ['~/assets/main.css'],
  runtimeConfig: { public: { ratesFeed: '' } },
  app: {
    head: {
      title: 'Pocket Rates — THB & VND to GBP',
      meta: [
        { name: 'description', content: 'Convert Thai baht and Vietnamese dong to British pounds.' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#f5f3ee' },
      ],
    },
  },
})
