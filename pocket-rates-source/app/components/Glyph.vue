<script setup lang="ts">
defineProps<{ name: 'camera' | 'refresh' | 'arrows' | 'close' | 'image' | 'plus' | 'check' }>()
</script>

<template>
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <template v-if="name === 'camera'"><path d="M4 6.5h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3.7"/></template>
    <template v-else-if="name === 'refresh'"><path d="M20 11a8 8 0 0 0-14-5L3 9m0-5v5h5m-4 4a8 8 0 0 0 14 5l3-3m0 5v-5h-5"/></template>
    <template v-else-if="name === 'arrows'"><path d="M3 8h16m-4-4 4 4-4 4M21 16H5m4-4-4 4 4 4"/></template>
    <path v-else-if="name === 'close'" d="m6 6 12 12M18 6 6 18"/>
    <template v-else-if="name === 'image'"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.6"/><path d="m3 17 5-4 4 3 4-6 5 5"/></template>
    <path v-else-if="name === 'plus'" d="M12 5v14M5 12h14"/>
    <path v-else d="m5 12 4 4L19 6"/>
  </svg>
</template>
