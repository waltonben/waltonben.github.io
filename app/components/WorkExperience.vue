<script setup lang="ts">
const { site } = usePortfolio()
const dateFormatter = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const formatMonth = (date: string) => dateFormatter.format(new Date(`${date}-01T12:00:00Z`))
</script>

<template>
  <section v-if="site.about.experience?.length" id="experience" class="experience-section" aria-labelledby="experience-heading">
    <aside class="experience-profile" aria-label="Profile and contact links">
      <h2>{{ site.name }}</h2>
      <nav class="experience-socials" aria-label="About page social links">
        <a v-for="link in site.socials" :key="link.url" class="roll-link" :href="link.url" target="_blank" rel="noopener noreferrer"><RollLabel :text="link.label" /><RollArrow /></a>
        <a v-if="site.email" class="roll-link" :href="`mailto:${site.email}`"><RollLabel text="Email" /><RollArrow /></a>
      </nav>
    </aside>
    <div class="experience-content">
      <h2 id="experience-heading" class="section-heading"><span aria-hidden="true" />Work Experience</h2>
      <ol class="experience-list">
        <li v-for="(entry, index) in site.about.experience" :key="`${entry.company}-${entry.startDate}-${index}`" class="experience-row">
          <article>
            <div class="experience-row-heading">
              <h3>{{ entry.role }}</h3>
              <p class="experience-dates"><time :datetime="entry.startDate">{{ formatMonth(entry.startDate) }}</time><template v-if="entry.endDate !== entry.startDate"><span aria-hidden="true"> – </span><time v-if="entry.endDate" :datetime="entry.endDate">{{ formatMonth(entry.endDate) }}</time><span v-else>Present</span></template></p>
            </div>
            <p class="experience-company">{{ entry.company }}<span v-if="entry.employment"> · {{ entry.employment }}</span><span v-if="entry.location" class="experience-location"> / {{ entry.location }}</span></p>
            <p v-if="entry.description" class="experience-description">{{ entry.description }}</p>
          </article>
        </li>
      </ol>
    </div>
  </section>
</template>
