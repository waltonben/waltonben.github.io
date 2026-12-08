import { readFile, writeFile, mkdir } from 'node:fs/promises'

const settings = JSON.parse(await readFile(new URL('../cms.settings.json', import.meta.url), 'utf8'))
const turboId = process.env.DECAP_TURBO_SITE_ID || settings.turbo_site_id
if (turboId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(turboId)) throw Error('The Decap Turbo site ID must be the UUID from the site overview.')
const string = (label, name, extra = {}) => ({ label, name, widget: 'string', ...extra })
const text = (label, name, extra = {}) => ({ label, name, widget: 'text', ...extra })
const image = (label, name, extra = {}) => ({ label, name, widget: 'image', ...extra })
const heading = string('Section heading', 'heading', { required: false })
const caption = string('Caption', 'caption', { required: false })
const description = text('Supporting text', 'text', { required: false })
const mediaFields = [image('Image', 'src'), string('Image description (alt text)', 'alt'), caption]
const collection = {
  name: 'projects', label: 'Projects', label_singular: 'Project', folder: 'content/projects', create: true,
  format: 'json', extension: 'json', slug: '{{fields.slug}}', identifier_field: 'title',
  summary: '{{title}} · {{category}}', sortable_fields: ['order', 'title', 'year'],
  fields: [
    string('Project title', 'title'),
    string('Page address', 'slug', { hint: 'Lowercase words separated by hyphens. The addresses impo, pdf and ripkit are reserved for your existing apps.', pattern: ['^(?!(?:about|play|admin|uploads|impo|pdf|ripkit|404|200|portfolio-preview)$)[a-z0-9]+(?:-[a-z0-9]+)*$', 'Use lowercase letters, numbers and hyphens; avoid reserved names.'] }),
    string('Category', 'category'), string('Year', 'year', { default: '2026' }),
    { label: 'Display order', name: 'order', widget: 'number', value_type: 'int', default: 10, min: 0, hint: 'Lower numbers appear first.' },
    { label: 'Published', name: 'published', widget: 'boolean', default: false, hint: 'Enable to include this project on the website after publishing.' },
    { label: 'Show sample project label', name: 'sample', widget: 'boolean', default: false },
    image('Project thumbnail', 'thumbnail'), string('Thumbnail description (alt text)', 'thumbnailAlt'),
    text('Short introduction', 'introduction'),
    image('Large hero image', 'hero'), string('Hero image description (alt text)', 'heroAlt'),
    image('Overview image', 'overviewImage'), string('Overview image description (alt text)', 'overviewAlt'),
    text('Overview', 'overview'), text('Problem / brief', 'problem', { required: false }), text('Solution / approach', 'solution', { required: false }),
    { label: 'External links', name: 'links', widget: 'list', required: false, default: [], fields: [string('Link label', 'label'), string('URL', 'url', { pattern: ['^https?://', 'Start the URL with https:// or http://.'] })] },
    {
      label: 'Project sections', name: 'sections', widget: 'list', required: false, default: [], collapsed: true,
      summary: '{{fields.heading}}', hint: 'Add sections and use the arrow controls to reorder them.',
      types: [
        { label: 'Full-width image', name: 'image', widget: 'object', fields: [heading, image('Image', 'image'), string('Image description (alt text)', 'alt'), caption, description] },
        { label: 'Two images', name: 'pair', widget: 'object', fields: [heading, { label: 'Images', name: 'items', widget: 'list', min: 2, max: 2, fields: mediaFields }, description] },
        { label: 'Text', name: 'text', widget: 'object', fields: [heading, text('Text', 'text')] },
        { label: 'Image carousel', name: 'gallery', widget: 'object', fields: [heading, { label: 'Images', name: 'items', widget: 'list', min: 1, fields: mediaFields }, description] },
        { label: 'Video', name: 'video', widget: 'object', fields: [heading, { label: 'Video file', name: 'video', widget: 'file', hint: 'Use a compressed MP4 for broad browser support.' }, image('Poster image', 'poster', { required: false }), caption, description] }
      ]
    }
  ]
}
const config = {
  backend: turboId ? { name: 'turbo-github', turbo_site_id: turboId, branch: settings.branch || 'main' } : { name: 'test-repo' },
  load_config_file: false,
  media_folder: 'public/uploads', public_folder: '/uploads',
  media_processing: { max_width: 2560, max_height: 2560, format: 'webp', quality: 85 },
  display_url: '../', logo_url: '../favicon.svg',
  collections: [collection, {
    name: 'play', label: 'Play gallery', files: [{
      name: 'gallery', label: 'Artwork & explorations', file: 'content/play/gallery.json', format: 'json',
      fields: [{ label: 'Artworks', name: 'items', widget: 'list', default: [], collapsed: true, summary: '{{fields.title}}', fields: [
        string('Artwork title', 'title'), image('Image', 'image'), string('Image description (alt text)', 'alt'),
        string('Caption', 'caption', { required: false }),
        { label: 'Card shape', name: 'format', widget: 'select', options: ['portrait', 'square', 'landscape'], default: 'square' },
        string('Related project address', 'project', { required: false, hint: 'Optional: enter the project address without slashes, e.g. field.' })
      ] }]
    }]
  }, {
    name: 'settings', label: 'Website settings', files: [{
      name: 'site', label: 'Homepage, About & Contact', file: 'content/settings/site.json', format: 'json',
      fields: [
        string('Name', 'name', { default: 'Ben Walton' }),
        text('Homepage introduction', 'introduction'), text('Search engine description', 'description'),
        string('Contact email', 'email', { required: false }),
        { label: 'Social links', name: 'socials', widget: 'list', required: false, default: [], fields: [string('Label', 'label'), string('URL', 'url', { pattern: ['^https?://', 'Start the URL with https:// or http://.'] })] },
        { label: 'About page', name: 'about', widget: 'object', fields: [string('Heading', 'heading'), text('Introduction', 'introduction'), image('Portrait', 'portrait', { required: false }), string('Portrait description', 'portraitAlt', { required: false }), { label: 'Biography paragraphs', name: 'paragraphs', widget: 'list', fields: [text('Paragraph', 'text')] }, { label: 'Areas of focus', name: 'areas', widget: 'list', fields: [string('Area', 'name')] }, {
          label: 'Work experience', name: 'experience', widget: 'list', required: false, default: [], collapsed: true, summary: '{{fields.role}} · {{fields.company}}',
          hint: 'Add roles and use the ordering controls to put your most recent experience first.',
          fields: [
            string('Job title', 'role'), string('Company', 'company'), string('Employment type', 'employment', { required: false, hint: 'Optional, e.g. Full-time.' }),
            string('Location', 'location', { required: false }),
            string('Start month', 'startDate', { pattern: ['^[0-9]{4}-(0[1-9]|1[0-2])$', 'Use YYYY-MM, e.g. 2017-01.'] }),
            string('End month', 'endDate', { required: false, hint: 'Use YYYY-MM. Leave empty for Present; use the same month as the start for a one-month role.', pattern: ['^$|^[0-9]{4}-(0[1-9]|1[0-2])$', 'Use YYYY-MM or leave empty for Present.'] }),
            text('Description', 'description', { required: false })
          ]
        }] }
      ]
    }]
  }]
}
await mkdir(new URL('../public/admin/', import.meta.url), { recursive: true })
await writeFile(new URL('../public/admin/config.yml', import.meta.url), JSON.stringify(config, null, 2) + '\n')
await writeFile(new URL('../public/admin/status.json', import.meta.url), JSON.stringify({ connected: Boolean(turboId) }))
console.log(`Project editor prepared (${turboId ? 'Decap Turbo connected' : 'demo mode — changes are temporary'}).`)
