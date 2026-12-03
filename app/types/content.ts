export interface MediaItem { src: string; alt: string; caption?: string }
export interface ProjectSection {
  type: 'image' | 'pair' | 'text' | 'gallery' | 'video'
  heading?: string
  text?: string
  image?: string
  alt?: string
  caption?: string
  items?: MediaItem[]
  video?: string
  poster?: string
}
export interface Project {
  title: string
  slug: string
  category: string
  year: string
  order: number
  published: boolean
  sample: boolean
  thumbnail: string
  thumbnailAlt: string
  introduction: string
  hero: string
  heroAlt: string
  overviewImage: string
  overviewAlt: string
  overview: string
  problem: string
  solution: string
  links: { label: string; url: string }[]
  sections: ProjectSection[]
}
