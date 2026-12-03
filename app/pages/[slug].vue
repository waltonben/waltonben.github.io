<script setup lang="ts">
const route = useRoute()
const { projects } = usePortfolio()
const project = projects.find(item => item.slug === route.params.slug)
if (!project) throw createError({ statusCode: 404, statusMessage: 'Project not found' })
const media = useMediaPath()
const related = projects.filter(item => item.slug !== project.slug).slice(0, 2)
useSeoMeta({ title: `${project.title} — Ben Walton`, description: project.introduction, ogTitle: `${project.title} — Ben Walton`, ogDescription: project.introduction })
</script>

<template>
  <main v-if="project" id="main" class="project-page shell">
    <section class="project-intro">
      <div><p v-if="project.sample" class="eyebrow">Sample project · Layout demonstration</p><h1>{{ project.title }}</h1><p class="project-subtitle">{{ project.introduction }}</p></div>
      <dl class="project-details">
        <div><dt>Category:</dt><dd>{{ project.category }}</dd></div>
        <div><dt>Year:</dt><dd>{{ project.year }}</dd></div>
        <div v-if="project.links.length"><dt>Links:</dt><dd><a v-for="link in project.links" :key="link.url" :href="link.url" target="_blank" rel="noopener noreferrer">{{ link.label }} ↗</a></dd></div>
      </dl>
    </section>
    <figure class="hero-media"><img class="project-media" :src="media(project.hero)" :alt="project.heroAlt" width="1600" height="1000" fetchpriority="high"></figure>
    <section class="project-overview">
      <img class="project-media overview-image" :src="media(project.overviewImage)" :alt="project.overviewAlt" loading="lazy" decoding="async">
      <div class="overview-copy"><div><h2>Overview</h2><p>{{ project.overview }}</p></div><div v-if="project.problem"><h2>Problem</h2><p>{{ project.problem }}</p></div><div v-if="project.solution"><h2>Solution</h2><p>{{ project.solution }}</p></div></div>
    </section>
    <ProjectSection v-for="(section, index) in project.sections" :key="`${project.slug}-${index}`" :section="section" />
    <section class="more-works"><h2 class="section-heading"><span aria-hidden="true" />More Works</h2><div class="project-grid related-grid"><ProjectCard v-for="item in related" :key="item.slug" :project="item" /></div><NuxtLink class="text-link roll-link" to="/#works"><RollArrow direction="left" /><RollLabel text="All projects" /></NuxtLink></section>
  </main>
</template>
