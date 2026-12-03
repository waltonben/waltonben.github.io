<script setup lang="ts">
const { site, projects } = usePortfolio()
useSeoMeta({ title: `${site.name} — Design & Creative`, description: site.description, ogTitle: `${site.name} — Design & Creative`, ogDescription: site.description })
</script>

<template>
  <main id="main">
    <section class="hero shell">
      <BenMonogram />
      <h1>{{ site.introduction }}</h1>
      <a class="hero-down" href="#works" aria-label="View selected work">↓</a>
    </section>
    <section id="works" class="works-section shell">
      <div class="section-header"><h2 class="section-heading"><span aria-hidden="true" />Selected Works</h2><span class="work-count">{{ String(projects.length).padStart(2, '0') }} projects</span></div>
      <div class="project-grid"><ProjectCard v-for="project in projects" :key="project.slug" :project="project" /></div>
    </section>
  </main>
</template>
