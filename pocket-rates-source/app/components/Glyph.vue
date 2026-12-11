<script setup lang="ts">
defineProps<{ name: 'refresh' | 'arrows' | 'close' }>()
</script>

<template>
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <template v-if="name === 'refresh'"><path d="M20 11a8 8 0 0 0-14-5L3 9m0-5v5h5m-4 4a8 8 0 0 0 14 5l3-3m0 5v-5h-5"/></template>
    <template v-else-if="name === 'arrows'"><path d="M3 8h16m-4-4 4 4-4 4M21 16H5m4-4-4 4 4 4"/></template>
    <path v-else d="m6 6 12 12M18 6 6 18"/>
  </svg>
</template>
