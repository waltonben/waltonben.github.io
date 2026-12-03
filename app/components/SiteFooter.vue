<script setup lang="ts">
const { site } = usePortfolio()
const year = new Date().getFullYear()
const socialLinks = computed(() => ['LinkedIn', 'Instagram'].map(label => ({
  label,
  url: site.socials.find(link => link.label.toLowerCase() === label.toLowerCase())?.url || ''
})))
</script>

<template>
  <footer id="contact" class="site-footer">
    <div class="shell">
      <div class="footer-top">
        <h2 class="connect-heading"><a class="connect-link roll-link" :href="site.email ? `mailto:${site.email}` : '#social-links'"><RollLabel text="Let’s connect." /><span class="connect-circle"><RollArrow /></span></a></h2>
        <div class="footer-links">
          <div id="social-links" class="footer-column">
            <span class="footer-label">Follow</span>
            <template v-for="link in socialLinks" :key="link.label">
              <a v-if="link.url" class="roll-link footer-social" :href="link.url" target="_blank" rel="noopener noreferrer"><RollLabel :text="link.label" /><RollArrow /></a>
              <span v-else class="roll-link footer-social social-pending" tabindex="0" :title="`${link.label} profile link coming soon`"><RollLabel :text="link.label" /><RollArrow /></span>
            </template>
            <a v-if="site.email" class="roll-link footer-social" :href="`mailto:${site.email}`"><RollLabel text="Email" /><RollArrow /></a>
            <span v-else class="roll-link footer-social social-pending" tabindex="0" title="Email address coming soon"><RollLabel text="Email" /><RollArrow /></span>
          </div>
          <div class="footer-column">
            <span class="footer-label">Explore</span>
            <NuxtLink class="roll-link" to="/#works"><RollLabel text="Work" /></NuxtLink>
            <NuxtLink class="roll-link" to="/play"><RollLabel text="Play" /></NuxtLink>
            <NuxtLink class="roll-link" to="/about"><RollLabel text="About" /></NuxtLink>
          </div>
        </div>
      </div>
      <div class="footer-bottom"><span>© {{ year }} {{ site.name }}</span><a class="roll-link" href="#main"><RollLabel text="Back to top" /><RollArrow direction="up" /></a></div>
    </div>
  </footer>
</template>
