import site from '../../content/settings/site.json'
import play from '../../content/play/gallery.json'
import type { Project } from '~/types/content'

const modules = import.meta.glob('../../content/projects/*.json', { eager: true, import: 'default' })
const projects = (Object.values(modules) as Project[])
  .filter(project => project.published)
  .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))

export const usePortfolio = () => ({ site, projects, play })

export function useMediaPath() {
  const config = useRuntimeConfig()
  return (path?: string) => {
    if (!path) return ''
    if (/^https?:\/\//i.test(path)) return path
    return `${config.app.baseURL.replace(/\/$/, '')}/${path.replace(/^\//, '')}`
  }
}
