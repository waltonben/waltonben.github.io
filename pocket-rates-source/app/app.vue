<script setup lang="ts">
import { currencies, currencyCodes, financeUrl, localNumber, parseAmount, pounds, rateNumber, type Currency, type Quote, type Quotes } from '#shared/currency'

import bundledRates from '../public/rates.json'

const snapshots: Quotes = {
  THB: { ...bundledRates.THB, status: 'saved' },
  VND: { ...bundledRates.VND, status: 'saved' },
}
const storageKey = 'pocket-rates-v1'
const currency = ref<Currency>('THB')
const inputs = reactive<Record<Currency, string>>({ THB: '1,000', VND: '100,000' })
const quotes = ref<Quotes>({ ...snapshots })
const loading = ref(false)
const mounted = ref(false)
const amountInput = ref<HTMLInputElement>()
const info = computed(() => currencies[currency.value])
const quote = computed(() => quotes.value[currency.value])
const amount = computed(() => parseAmount(inputs[currency.value], currency.value))
const total = computed(() => amount.value === null || !quote.value ? null : amount.value * quote.value.rate)
const invalid = computed(() => !!inputs[currency.value].trim() && amount.value === null)
const updated = computed(() => {
  const active = quote.value
  const timestamp = active?.quotedAt ?? active?.checkedAt
  if (!timestamp) return ''
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(timestamp))
  return active.status === 'saved' ? `Saved rate · ${date}` : `${active.quotedAt ? 'Quoted' : 'Checked'} ${date}`
})
const config = useRuntimeConfig()
const feed = config.public.ratesFeed || `${config.app.baseURL}rates.json`
let refreshTimer: ReturnType<typeof setInterval> | undefined

function preferQuote(candidate: Quote | null, previous: Quote | null) {
  if (!candidate || !Number.isFinite(candidate.rate) || candidate.rate <= 0) return previous
  const stamp = (rate: Quote) => Date.parse(rate.quotedAt ?? rate.checkedAt ?? '')
  return previous && stamp(previous) > stamp(candidate) ? previous : candidate
}

function storePreferences() {
  if (!mounted.value) return
  try {
    localStorage.setItem(storageKey, JSON.stringify({ currency: currency.value, quotes: quotes.value }))
  } catch {
    // Conversion remains available when browser storage is disabled.
  }
}

async function refreshRates() {
  if (loading.value) return
  loading.value = true
  try {
    const next = await $fetch<Quotes>(feed, {
      query: { minute: Math.floor(Date.now() / 60_000) },
      responseType: 'json',
      cache: 'no-store',
      timeout: 10_000,
      retry: 0,
    })
    for (const code of currencyCodes) {
      const previous = quotes.value[code]
      const saved = previous ? { ...previous, status: 'saved' as const } : null
      const candidate = next[code]
      if (!candidate || ![`${code}-GBP`, `GBP-${code}`].includes(candidate.pair)) {
        quotes.value[code] = saved
        continue
      }
      const checked = Date.parse(candidate.checkedAt ?? '')
      const fresh = Number.isFinite(checked) && Date.now() - checked < 45 * 60_000
      quotes.value[code] = preferQuote({ ...candidate, status: fresh ? 'current' : 'saved' }, saved)
    }
  } catch {
    for (const code of currencyCodes) {
      const previous = quotes.value[code]
      if (previous) quotes.value[code] = { ...previous, status: 'saved' }
    }
  } finally {
    loading.value = false
    storePreferences()
  }
}

function refreshOnReturn() {
  if (!document.hidden) void refreshRates()
}

function usePrice(value: number) {
  inputs[currency.value] = localNumber.format(value)
  amountInput.value?.focus()
}

watch(currency, storePreferences)
onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (currencyCodes.includes(saved?.currency)) currency.value = saved.currency
    for (const code of currencyCodes) {
      const candidate = saved?.quotes?.[code]
      if (candidate && [`${code}-GBP`, `GBP-${code}`].includes(candidate.pair)
        && Number.isFinite(Date.parse(candidate.quotedAt ?? candidate.checkedAt))) {
        quotes.value[code] = preferQuote({ ...candidate, status: 'saved' }, quotes.value[code])
      }
    }
  } catch {
    // Start with the bundled, dated rates if saved data cannot be read.
  }
  mounted.value = true
  void refreshRates()
  refreshTimer = setInterval(refreshOnReturn, 5 * 60_000)
  window.addEventListener('online', refreshOnReturn)
  document.addEventListener('visibilitychange', refreshOnReturn)
})
onBeforeUnmount(() => {
  clearInterval(refreshTimer)
  window.removeEventListener('online', refreshOnReturn)
  document.removeEventListener('visibilitychange', refreshOnReturn)
})
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <div class="wordmark"><span class="brand-icon"><Glyph name="arrows" /></span>Pocket Rates</div>
      <button type="button" class="refresh" :disabled="loading" aria-label="Refresh Google Finance rates" @click="refreshRates()">
        <Glyph name="refresh" :class="{ spinning: loading }" /> <span>{{ loading ? 'Checking rates…' : 'Refresh rates' }}</span>
      </button>
    </header>

    <main>
      <div class="intro">
        <h1>Currency converter</h1>
        <p>Thai baht and Vietnamese dong to British pounds.</p>
      </div>

      <div class="workspace">
        <section class="converter" aria-labelledby="convert-title">
          <h2 id="convert-title">Convert to GBP</h2>
          <div class="currency-picker" role="group" aria-label="Currency to convert">
            <button
              v-for="code in currencyCodes" :key="code" type="button"
              :aria-pressed="currency === code" :class="{ active: currency === code }" @click="currency = code"
            >
              <span class="flag" :class="'flag-' + code.toLowerCase()" aria-hidden="true" />
              <span>{{ currencies[code].country }}</span>
              <small>{{ code }}</small>
            </button>
          </div>

          <div class="amount-panel">
            <label for="local-amount">{{ info.name }}</label>
            <div class="amount-line">
              <span class="amount-symbol" aria-hidden="true">{{ info.symbol }}</span>
              <input
                id="local-amount" ref="amountInput" v-model="inputs[currency]"
                type="text" :inputmode="currency === 'THB' ? 'decimal' : 'numeric'" placeholder="0"
                autocomplete="off" maxlength="24" :aria-invalid="invalid" :aria-describedby="invalid ? 'amount-error' : undefined"
              >
              <button v-if="inputs[currency]" type="button" class="clear" aria-label="Clear amount" @click="inputs[currency] = ''; amountInput?.focus()"><Glyph name="close" /></button>
            </div>
          </div>
          <p v-if="invalid" id="amount-error" class="error">{{ currency === 'VND' ? 'Enter a whole amount in dong.' : 'Enter an amount with up to two decimal places.' }}</p>

          <div class="gbp-panel">
            <div class="result-heading"><label for="gbp-amount">British pounds</label><span class="result-code">GBP</span></div>
            <output id="gbp-amount" for="local-amount" aria-live="polite">{{ total === null ? '—' : pounds.format(total) }}</output>
            <p v-if="quote" class="exchange-rate">£1 ≈ {{ rateNumber.format(1 / quote.rate) }} {{ currency }}</p>
            <p v-else class="exchange-rate">Exchange rate unavailable</p>
          </div>

          <div class="quick">
            <span>Quick amounts</span>
            <div class="quick-values">
              <button v-for="value in info.quick" :key="value" type="button" :aria-pressed="amount === value" @click="inputs[currency] = localNumber.format(value)">
                {{ localNumber.format(value) }}
              </button>
            </div>
          </div>
          <div class="quote-meta">
            <a :href="financeUrl(quote?.pair ?? currency + '-GBP')" target="_blank" rel="noopener">Google Finance</a>
            <span v-if="updated" role="status" :class="{ 'saved-rate': quote?.status === 'saved' }">{{ updated }}</span>
          </div>
        </section>

        <PriceScanner :currency="currency" :rate="quote?.rate ?? null" @use="usePrice" />
      </div>
    </main>
    <footer>Indicative exchange rates. Your card or cash rate may differ.</footer>
  </div>
</template>
