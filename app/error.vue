<script setup lang="ts">
defineProps<{ error: { statusCode: number } }>()
</script>
<template><main class="shell error-page"><p class="eyebrow">{{ error.statusCode }}</p><h1>Nothing here. Yet.</h1><p>This page may have moved, or the project is no longer available.</p><NuxtLink class="text-link" to="/">Back to selected work ↗</NuxtLink></main></template>
