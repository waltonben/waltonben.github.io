import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// An offline review copy of the generated pages. The deployed Nuxt site remains
// the source of truth; this file makes reviewing the design possible without a server.
const root = process.cwd()
const output = join(root, '.output/public')
const projects = await Promise.all((await readdir('content/projects')).filter(file=>file.endsWith('.json')).map(async file=>JSON.parse(await readFile(join('content/projects',file),'utf8'))))
const routes = ['/', '/about', ...projects.filter(project=>project.published).map(project=>`/${project.slug}`)]
const pages = {}
const assets = {}
const cssFiles = (await readdir(join(output,'_nuxt'))).filter(file=>file.endsWith('.css'))
const css = (await Promise.all(cssFiles.map(file=>readFile(join(output,'_nuxt',file),'utf8')))).join('\n')
for(const file of await readdir(join(output,'uploads/samples'))) {
  assets[`/uploads/samples/${file}`] = 'data:image/svg+xml;base64,' + (await readFile(join(output,'uploads/samples',file))).toString('base64')
}
for(const route of routes) {
  const html = await readFile(join(output,route==='/'?'index.html':`${route.slice(1)}/index.html`),'utf8')
  let body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1]
  if(!body) throw Error(`Missing rendered page: ${route}`)
  body=body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link[^>]*>/gi,'')
  for(const [path,data] of Object.entries(assets)) body=body.replaceAll(`src="${path}"`,`src="${data}"`)
  body=body.replaceAll('loading="lazy"','loading="eager"')
  body=body.replace(/href="(\/[^" ]*)"/g,(_,href)=>`href="#${href}"`)
  pages[route]=body
}
const state = JSON.stringify({pages,projects,assets}).replaceAll('<','\\u003c')
const script = `
const data=JSON.parse(document.getElementById('preview-data').textContent);
const root=document.getElementById('preview-root');
function render(){const hash=location.hash.slice(1)||'/';const [path,anchor]=hash.split('#');root.innerHTML=data.pages[path]||data.pages['/'];document.title=(path==='/'?'Ben Walton':path==='/about'?'About':data.projects.find(p=>'/'+p.slug===path)?.title||'Ben Walton')+' — Portfolio preview';const project=data.projects.find(p=>'/'+p.slug===path);if(project){const galleries=project.sections.filter(s=>s.type==='gallery');root.querySelectorAll('.section-gallery').forEach((section,i)=>{let active=0;const items=galleries[i]?.items||[];function move(n){if(!items.length)return;active=(active+n+items.length)%items.length;const item=items[active];const image=section.querySelector('.gallery-image');image.src=data.assets[item.src]||item.src;image.alt=item.alt;const caption=section.querySelector('figcaption');if(caption)caption.textContent=item.caption||'';section.querySelector('[aria-live]').textContent=String(active+1).padStart(2,'0')+' / '+String(items.length).padStart(2,'0');}section.querySelector('[aria-label="Previous image"]').onclick=()=>move(-1);section.querySelector('[aria-label="Next image"]').onclick=()=>move(1);section.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}});});}requestAnimationFrame(()=>{if(anchor)document.getElementById(anchor)?.scrollIntoView();else scrollTo(0,0);});}
document.addEventListener('click',e=>{const link=e.target.closest('a[href^="#"]');if(link&&!link.getAttribute('href').startsWith('#/')){e.preventDefault();document.getElementById(link.getAttribute('href').slice(1))?.scrollIntoView({behavior:'smooth'});}});
addEventListener('hashchange',render);render();
`
const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ben Walton — Portfolio preview</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;450;500;550;600;650;700;800;900&display=swap"><style>${css}</style></head><body><div id="preview-root">${pages['/']}</div><script id="preview-data" type="application/json">${state}</script><script>${script}</script></body></html>`
const destination=resolve(root,'docs/portfolio-preview.html')
await mkdir(join(root,'docs'),{recursive:true})
await writeFile(destination,html)
console.log(`Exported interactive review copy: ${html.length} characters.`)
