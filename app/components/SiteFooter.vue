<script setup lang="ts">
const { site } = usePortfolio()
const year = new Date().getFullYear()
</script>

<template>
  <footer id="contact" class="site-footer">
    <div class="shell">
      <div class="footer-top">
        <a v-if="site.email" class="connect-link" :href="`mailto:${site.email}`">Let’s connect.<span aria-hidden="true">↗</span></a>
        <h2 v-else class="connect-link">Let’s connect.<span aria-hidden="true">↗</span></h2>
        <div class="footer-links">
          <div v-if="site.email || site.socials.length" class="footer-column">
            <span class="footer-label">Follow</span>
            <a v-for="link in site.socials" :key="link.url" :href="link.url" target="_blank" rel="noopener noreferrer">{{ link.label }} ↗</a>
            <a v-if="site.email" :href="`mailto:${site.email}`">Email ↗</a>
          </div>
          <div class="footer-column">
            <span class="footer-label">Explore</span>
            <NuxtLink to="/#works">Work</NuxtLink>
            <NuxtLink to="/about">About</NuxtLink>
          </div>
        </div>
      </div>
      <div class="footer-bottom"><span>© {{ year }} {{ site.name }}</span><a href="#main">Back to top ↑</a></div>
    </div>
  </footer>
</template>
