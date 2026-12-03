<script setup lang="ts">
import type { ProjectSection } from '~/types/content'
const props = defineProps<{ section: ProjectSection }>()
const media = useMediaPath()
const active = ref(0)
const items = computed(() => props.section.items || [])
const current = computed(() => items.value[active.value])
function move(direction: number) {
  if (items.value.length) active.value = (active.value + direction + items.value.length) % items.value.length
}
</script>

<template>
  <section class="project-section" :class="`section-${section.type}`">
    <h2 v-if="section.heading" class="section-heading"><span aria-hidden="true" />{{ section.heading }}</h2>
    <div v-if="section.type === 'text'" class="editorial-text"><p>{{ section.text }}</p></div>
    <figure v-else-if="section.type === 'image'">
      <img class="project-media" :src="media(section.image)" :alt="section.alt || ''" loading="lazy" decoding="async">
      <figcaption v-if="section.caption">{{ section.caption }}</figcaption>
    </figure>
    <div v-else-if="section.type === 'pair'" class="media-pair">
      <figure v-for="item in items" :key="item.src">
        <img class="project-media" :src="media(item.src)" :alt="item.alt" loading="lazy" decoding="async">
        <figcaption v-if="item.caption">{{ item.caption }}</figcaption>
      </figure>
    </div>
    <div v-else-if="section.type === 'gallery' && current" class="gallery" tabindex="0" aria-roledescription="carousel" :aria-label="section.heading || 'Project gallery'" @keydown.left.prevent="move(-1)" @keydown.right.prevent="move(1)">
      <figure>
        <img class="project-media gallery-image" :src="media(current.src)" :alt="current.alt" loading="lazy" decoding="async">
        <figcaption v-if="current.caption">{{ current.caption }}</figcaption>
      </figure>
      <div class="gallery-controls">
        <span aria-live="polite">{{ String(active + 1).padStart(2, '0') }} / {{ String(items.length).padStart(2, '0') }}</span>
        <div><button class="roll-link" type="button" aria-label="Previous image" @click="move(-1)"><RollArrow direction="left" /></button><button class="roll-link" type="button" aria-label="Next image" @click="move(1)"><RollArrow direction="right" /></button></div>
      </div>
    </div>
    <figure v-else-if="section.type === 'video'">
      <video class="project-media" :src="media(section.video)" :poster="section.poster ? media(section.poster) : undefined" controls playsinline preload="metadata" :aria-label="section.caption || section.heading || 'Project video'" />
      <figcaption v-if="section.caption">{{ section.caption }}</figcaption>
    </figure>
    <p v-if="section.text && section.type !== 'text'" class="section-description">{{ section.text }}</p>
  </section>
</template>
