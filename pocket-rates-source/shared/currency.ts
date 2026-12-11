export const currencies = {
  THB: { country: 'Thailand', name: 'Thai baht', symbol: '฿', quick: [100, 500, 1000, 2000], example: 350 },
  VND: { country: 'Vietnam', name: 'Vietnamese dong', symbol: '₫', quick: [50000, 100000, 200000, 500000], example: 150000 },
} as const

export type Currency = keyof typeof currencies
export const currencyCodes = Object.keys(currencies) as Currency[]

export type Quote = {
  rate: number
  quotedAt: string | null
  checkedAt: string | null
  pair: string
  status: 'current' | 'saved'
}
export type Quotes = Record<Currency, Quote | null>

export const financeUrl = (pair: string) => `https://www.google.com/finance/quote/${pair}?hl=en`
export const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })
export const localNumber = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
export const rateNumber = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 })

// Accept the separators found on Thai and Vietnamese price tags and mobile keyboards.
export function parseAmount(input: string, currency: Currency): number | null {
  const value = input.trim()
  if (!value || !/^\d[\d.,\s]*$/.test(value)) return null

  const plain = value.replace(/\s/g, '')
  const separator = Math.max(plain.lastIndexOf(','), plain.lastIndexOf('.'))
  const tail = separator < 0 ? '' : plain.slice(separator + 1)
  const decimal = tail.length <= 2 && tail !== ''
  const integer = decimal ? plain.slice(0, separator) : plain
  if (!/^\d+$/.test(integer) && !/^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(integer)) return null
  if (currency === 'VND' && decimal && /[1-9]/.test(tail)) return null

  const result = Number(integer.replace(/[.,]/g, '') + (decimal ? '.' + tail : ''))
  return Number.isFinite(result) && result <= 999_999_999_999 ? result : null
}
