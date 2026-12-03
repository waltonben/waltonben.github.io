<script setup lang="ts">
const { site } = usePortfolio()
const route = useRoute()
</script>

<template>
  <header class="site-header">
    <div class="shell header-inner">
      <NuxtLink class="wordmark" to="/" aria-label="Ben Walton — home">{{ site.name }}</NuxtLink>
      <nav class="main-nav" aria-label="Main navigation">
        <NuxtLink to="/#works" :class="{ 'is-active': route.path === '/' }">Work</NuxtLink>
        <NuxtLink to="/about" :class="{ 'is-active': route.path === '/about' }">About</NuxtLink>
        <a href="#contact">Contact <span aria-hidden="true">↗</span></a>
      </nav>
    </div>
  </header>
</template>
