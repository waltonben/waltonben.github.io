<script setup lang="ts">
defineProps<{ text: string }>()
</script>

<template>
  <span class="rolling-label"><span class="rolling-track"><span>{{ text }}</span><span class="rolling-copy" aria-hidden="true">{{ text }}</span></span></span>
</template>
