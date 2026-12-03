<script setup lang="ts">
import type { Project } from '~/types/content'
defineProps<{ project: Project }>()
const media = useMediaPath()
</script>

<template>
  <NuxtLink :to="`/${project.slug}`" class="project-card">
    <div class="card-title-row">
      <h3><RollLabel :text="project.title" /></h3>
      <span class="card-arrow"><RollArrow /></span>
    </div>
    <div class="card-meta"><span>Category</span><span>{{ project.category }}</span></div>
    <div class="card-image-wrap">
      <img :src="media(project.thumbnail)" :alt="project.thumbnailAlt" width="1200" height="1000" loading="lazy" decoding="async">
      <span v-if="project.sample" class="sample-label">Sample project</span>
    </div>
  </NuxtLink>
</template>
