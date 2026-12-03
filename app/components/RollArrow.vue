<script setup lang="ts">
withDefaults(defineProps<{ direction?: 'diagonal' | 'left' | 'right' | 'up' }>(), { direction: 'diagonal' })
</script>

<template>
  <span class="rolling-arrow" :class="`arrow-${direction}`" aria-hidden="true"><span class="arrow-axis"><svg v-for="copy in 2" :key="copy" :class="copy === 1 ? 'arrow-out' : 'arrow-in'" viewBox="0 0 24 24" fill="none"><path d="M5 19 19 5M5 5h14v14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg></span></span>
</template>
