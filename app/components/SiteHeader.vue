<script setup lang="ts">
const { site } = usePortfolio()
const route = useRoute()
</script>

<template>
  <header class="site-header">
    <div class="shell header-inner">
      <NuxtLink class="wordmark" to="/" aria-label="Ben Walton — home">{{ site.name }}</NuxtLink>
      <nav class="main-nav" aria-label="Main navigation">
        <NuxtLink class="roll-link" to="/#works" :class="{ 'is-active': route.path === '/' }"><RollLabel text="Work" /></NuxtLink>
        <NuxtLink class="roll-link" to="/play" :class="{ 'is-active': route.path === '/play' }"><RollLabel text="Play" /></NuxtLink>
        <NuxtLink class="roll-link" to="/about" :class="{ 'is-active': route.path === '/about' }"><RollLabel text="About" /></NuxtLink>
        <a class="roll-link nav-contact" href="#contact"><RollLabel text="Contact" /><RollArrow /></a>
      </nav>
    </div>
  </header>
</template>
