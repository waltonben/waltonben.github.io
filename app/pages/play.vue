<script setup lang="ts">
import type { PlayItem } from '~/types/content'
const { play } = usePortfolio()
useSeoMeta({ title: 'Play — Ben Walton', description: 'Experiments, ideas and things in between. An interactive gallery of design explorations by Ben Walton.' })
</script>

<template>
  <main id="main" class="play-page"><h1 class="sr-only">Play — Experiments & explorations</h1><PlayGallery :items="play.items as PlayItem[]" /></main>
</template>
