export type ParsedQuote = { rate: number, quotedAt: string | null, precise: boolean }

function attribute(tag: string, name: string) {
  return tag.match(new RegExp(`\\s${name}=["']([^"']*)["']`, 'i'))?.[1]
}

function parseDisplayedTime(label: string | undefined) {
  if (!label) return null
  const compact = label.replace(/&(?:nbsp|#160|#8239);/g, ' ').replace(/\s+/g, ' ').trim()
  const parts = compact.match(/^([A-Za-z]{3,9}) (\d{1,2}), (\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M) UTC$/i)
  if (!parts) return null

  const now = new Date()
  const year = now.getUTCFullYear()
  const [, month, day, time] = parts
  const dateFor = (value: number) => new Date(`${month} ${day}, ${value} ${time} UTC`)
  let date = dateFor(year)
  if (date.getTime() > now.getTime() + 86_400_000) date = dateFor(year - 1)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

export function parseGoogleQuote(html: string, pair: string): ParsedQuote | null {
  const title = html.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1] ?? ''
  const [base, target] = pair.split('-')
  if (!new RegExp(`^\\s*${base}\\s*[/–-]\\s*${target}\\b`, 'i').test(title)) return null

  // The beta page repeats the price component in a sidebar. Read only after the pair heading.
  const heading = html.search(/<h1\b/i)
  const panel = heading < 0 ? '' : html.slice(heading, heading + 6000)
  const betaPrice = panel.match(/<span\b[^>]*\bjsname=["']Pdsbrc["'][^>]*>\s*(?:<span\b[^>]*>\s*)?([\d,.]+)\s*<\//i)?.[1]
  const betaTime = panel.match(/<div\b[^>]*\bclass=["'][^"']*\bjZZ2de\b[^"']*["'][^>]*>\s*([^<]+)\s*<\/div>/i)?.[1]
  const classicPrice = html.match(/<div\b[^>]*\bclass=["'][^"']*\bYMlKec\s+fxKbKc\b[^"']*["'][^>]*>\s*([\d,.]+)\s*<\/div>/i)?.[1]
  const display = (betaPrice ?? classicPrice)?.replace(/,/g, '')
  const visible = display ? Number(display) : NaN
  const tolerance = display ? 0.51 * 10 ** -(display.split('.')[1]?.length ?? 0) : 0
  const valid = (rate: number) => Number.isFinite(rate) && rate > 0

  const quotes = Array.from(html.matchAll(/<[a-z][\w:-]*\b[^<>]*\sdata-last-price=["'][^"']+["'][^<>]*>/gi), ([tag]) => ({
    rate: Number(attribute(tag, 'data-last-price')),
    timestamp: Number(attribute(tag, 'data-last-normal-market-timestamp')),
    symbol: (attribute(tag, 'data-symbol') ?? attribute(tag, 'data-ticker'))?.replace(/\s*\/\s*/g, '-'),
    currency: attribute(tag, 'data-currency-code'),
  })).filter(quote => valid(quote.rate) && (!quote.currency || quote.currency === target))

  const explicit = quotes.find(quote => quote.symbol === pair)
  const matching = quotes.filter(quote => !quote.symbol && Math.abs(quote.rate - visible) <= tolerance)
  const unique = new Set(matching.map(quote => quote.rate)).size === 1 ? matching[0] : undefined
  const best = explicit ?? unique

  if (best) {
    const seconds = best.timestamp
    const quotedAt = seconds >= 946684800 && seconds <= Date.now() / 1000 + 86400
      ? new Date(seconds * 1000).toISOString() : parseDisplayedTime(betaTime)
    return { rate: best.rate, quotedAt, precise: true }
  }

  return valid(visible) ? { rate: visible, quotedAt: parseDisplayedTime(betaTime), precise: false } : null
}
