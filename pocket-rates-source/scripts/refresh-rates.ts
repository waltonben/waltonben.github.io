import { readFile, writeFile } from 'node:fs/promises'
import { currencyCodes, financeUrl, type Currency, type Quote, type Quotes } from '../shared/currency.ts'
import { parseGoogleQuote } from './google-finance.ts'

async function fetchQuote(currency: Currency): Promise<Quote | null> {
  let direct: Quote | undefined
  for (const pair of [`${currency}-GBP`, `GBP-${currency}`]) {
    try {
      const response = await fetch(financeUrl(pair), {
        headers: { 'Accept-Language': 'en-GB,en;q=0.9', Accept: 'text/html' },
        signal: AbortSignal.timeout(7000),
      })
      if (!response.ok) continue
      const quote = parseGoogleQuote(await response.text(), pair)
      if (!quote) continue

      const rate = pair.startsWith('GBP-') ? 1 / quote.rate : quote.rate
      const plausible = currency === 'THB' ? rate >= 0.005 && rate <= 0.1 : rate >= 0.000005 && rate <= 0.0001
      if (!plausible) continue

      const result: Quote = { rate, quotedAt: quote.quotedAt, checkedAt: new Date().toISOString(), pair, status: 'current' }
      if (pair.startsWith('GBP-')) {
        if (direct?.quotedAt && result.quotedAt
          && Date.parse(direct.quotedAt) > Date.parse(result.quotedAt) + 30 * 60_000) return direct
        return result
      }
      if (quote.precise) return result
      direct = result
    } catch {
      // Try the reciprocal quote from the same source.
    }
  }
  return direct ?? null
}

const [path] = process.argv.slice(2)
if (!path) throw new Error('Usage: node scripts/refresh-rates.ts /path/to/rates.json')

const saved = JSON.parse(await readFile(path, 'utf8')) as Quotes
const quotes = await Promise.all(currencyCodes.map(fetchQuote))
for (const [index, code] of currencyCodes.entries()) {
  const quote = quotes[index]
  const previous = saved[code]

  if (!quote) {
    console.warn(`${code}: Google Finance unavailable. Keeping the previous quote.`)
    continue
  }
  if (quote.quotedAt && previous?.quotedAt && Date.parse(quote.quotedAt) < Date.parse(previous.quotedAt)) {
    console.warn(`${code}: Google Finance returned an older quote. Keeping the previous quote.`)
    continue
  }
  if (previous && quote.rate === previous.rate && quote.quotedAt === previous.quotedAt && quote.pair === previous.pair && previous.checkedAt) {
    console.log(`${code}: quote unchanged.`)
    continue
  }

  saved[code] = quote
  console.log(`${code}: updated from Google Finance (${quote.pair}).`)
}

if (quotes.every(quote => !quote)) process.exitCode = 1
await writeFile(path, JSON.stringify(saved, null, 2) + '\n')
