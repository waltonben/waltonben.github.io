<script setup>
defineProps({ name: { type: String, required: true }, size: { type: Number, default: 20 } })

const paths = {
  book: 'M12 7c-2.4-2-5.9-2.5-9-1.4v12.8c3.1-1.1 6.6-.6 9 1.6 2.4-2.2 5.9-2.7 9-1.6V5.6C17.9 4.5 14.4 5 12 7Zm0 0v13',
  file: 'M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 15h8m-8 3h5',
  upload: 'M12 16V4m-4 4 4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  download: 'M12 4v12m-4-4 4 4 4-4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  pages: 'M3.5 3.5h6v6h-6zm11 0h6v6h-6zm-11 11h6v6h-6zm11 0h6v6h-6z',
  search: 'M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  bookmark: 'M6 4h12v16l-6-4-6 4z',
  prev: 'm15 18-6-6 6-6',
  next: 'm9 18 6-6-6-6',
  minus: 'M5 12h14',
  plus: 'M5 12h14m-7-7v14',
  fullscreen: 'M8 4H4v4m12-4h4v4m0 8v4h-4M4 16v4h4',
  exit: 'M4 8h4V4m12 4h-4V4m0 16v-4h4M4 16h4v4',
  single: 'M6 4h12v16H6z',
  spread: 'M3 5h18v14H3zm9 0v14',
  close: 'm6 6 12 12m0-12L6 18',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  keyboard: 'M3 6h18v12H3zM7 10h.01M10 10h.01M14 10h.01M17 10h.01M7 14h10',
}
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" />
  </svg>
</template>
