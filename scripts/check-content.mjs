import { readdir, readFile, access } from 'node:fs/promises'
import { resolve, relative } from 'node:path'

const root = process.cwd()
const errors = []
const slugs = new Set()
const required = ['title','slug','category','year','thumbnail','thumbnailAlt','introduction','hero','heroAlt','overviewImage','overviewAlt','overview']
async function asset(path, label) {
  if (typeof path !== 'string' || !path) { errors.push(`${label}: missing asset`); return }
  if (/^https?:\/\//i.test(path)) return
  if (!path.startsWith('/uploads/')) { errors.push(`${label}: assets must use /uploads/ paths or full HTTP(S) URLs`); return }
  const absolute = resolve(root, 'public', path.slice(1))
  if (relative(resolve(root, 'public/uploads'), absolute).startsWith('..')) { errors.push(`${label}: invalid asset path`); return }
  try { await access(absolute) } catch { errors.push(`${label}: asset does not exist (${path})`) }
}
const site=JSON.parse(await readFile('content/settings/site.json','utf8'))
if (site.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(site.email)) errors.push('Contact email is invalid')
for(const link of site.socials || []) if(!/^https?:\/\//i.test(link.url)) errors.push(`Social link must use HTTP(S): ${link.label}`)
if(site.about.portrait) await asset(site.about.portrait,'About portrait')
for(const file of await readdir('content/projects')) {
  if(!file.endsWith('.json')) continue
  let project
  try { project=JSON.parse(await readFile(`content/projects/${file}`,'utf8')) } catch { errors.push(`${file}: invalid JSON`); continue }
  if(!project.published) continue
  for(const key of required) if(typeof project[key] !== 'string' || !project[key].trim()) errors.push(`${file}: missing ${key}`)
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.slug) || ['about','admin','uploads','_nuxt','impo','pdf','ripkit','404','200'].includes(project.slug)) errors.push(`${file}: invalid or reserved slug`)
  if(slugs.has(project.slug)) errors.push(`${file}: duplicate slug ${project.slug}`)
  slugs.add(project.slug)
  if(!Number.isFinite(project.order)) errors.push(`${file}: display order must be a number`)
  for(const key of ['thumbnail','hero','overviewImage']) await asset(project[key],`${file}/${key}`)
  if(!Array.isArray(project.links)||!Array.isArray(project.sections)) { errors.push(`${file}: links and sections must be arrays`); continue }
  for(const link of project.links) if(!/^https?:\/\//i.test(link.url)) errors.push(`${file}: project links must use HTTP(S)`)
  for(const [index,section] of project.sections.entries()) {
    const label=`${file}/section ${index+1}`
    if(!['text','image','pair','gallery','video'].includes(section.type)) errors.push(`${label}: unknown section type`)
    if(section.type==='text'&&!section.text?.trim()) errors.push(`${label}: text is required`)
    if(section.type==='image') { await asset(section.image,label); if(!section.alt) errors.push(`${label}: image description is required`) }
    if(section.type==='video') { await asset(section.video,label); if(section.poster) await asset(section.poster,`${label}/poster`) }
    if(['pair','gallery'].includes(section.type)) {
      if(!Array.isArray(section.items)||!section.items.length) { errors.push(`${label}: add at least one image`); continue }
      if(section.type==='pair'&&section.items.length!==2) errors.push(`${label}: paired sections need exactly two images`)
      for(const item of section.items) { await asset(item.src,label); if(!item.alt) errors.push(`${label}: image description is required`) }
    }
  }
}
if(errors.length){ console.error(errors.join('\n')); process.exit(1) }
console.log(`Content validated: ${slugs.size} published projects; all local media found.`)
