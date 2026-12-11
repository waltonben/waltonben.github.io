# Pocket Rates

Pocket Rates is a Nuxt currency converter for Thai baht and Vietnamese dong to British pounds. The price scanner runs OCR in the browser. Open the HTTPS site on your phone, choose a currency and capture a price tag or select a photo.

## Develop

Use Node.js 24 and run `npm ci` followed by `npm run dev`. The local version uses the bundled, dated Google Finance quotes in `public/rates.json` unless you set `NUXT_PUBLIC_RATES_FEED`.

To rebuild the static site from this directory, run:

```sh
NUXT_APP_BASE_URL=/pocket-rates/ \
NUXT_PUBLIC_RATES_FEED=https://raw.githubusercontent.com/waltonben/waltonben.github.io/pocket-rates-data/rates.json \
npm run build
```

Copy the contents of `.output/public/` to the repository's `pocket-rates/` directory. The portfolio publishes that directory using its existing GitHub Pages configuration.

## Exchange rates

The **Pocket Rates exchange rates** workflow runs every 15 minutes and can be run manually from Actions. It reads the Thai baht and Vietnamese dong quotes from Google Finance, using the reciprocal page when the direct quote is rounded or unavailable. Successful updates go to `rates.json` on the separate `pocket-rates-data` branch. Repeated and older quotes leave the record unchanged.

The app reloads that file when opened, when returning to the tab, every five minutes while visible, and when **Refresh rates** is pressed. If a quote is delayed or unavailable, the app keeps the last available rate and shows its date and saved status. The bundled rates also make the converter usable before the first successful workflow run.
