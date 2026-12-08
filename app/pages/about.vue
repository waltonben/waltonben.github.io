<script setup lang="ts">
const { site } = usePortfolio()
const media = useMediaPath()
useSeoMeta({ title: 'About — Ben Walton', description: site.about.introduction })
</script>

<template>
  <main id="main" class="shell about-page">
    <section class="about-intro"><p class="eyebrow">A little about me</p><h1>{{ site.about.heading }}</h1><p class="about-lead">{{ site.about.introduction }}</p></section>
    <section class="about-body">
      <img v-if="site.about.portrait" class="project-media about-portrait" :src="media(site.about.portrait)" :alt="site.about.portraitAlt">
      <div v-else class="about-monogram"><BenMonogram /><span>Ben Walton</span></div>
      <div class="about-copy"><p v-for="(paragraph, index) in site.about.paragraphs" :key="index">{{ paragraph.text }}</p><div class="about-services"><h2>Areas of focus</h2><span v-for="area in site.about.areas" :key="area.name">{{ area.name }}</span></div><a v-if="site.email" class="text-link roll-link" :href="`mailto:${site.email}`"><RollLabel text="Say hello" /><RollArrow /></a></div>
    </section>
    <WorkExperience />
  </main>
</template>
