export interface MicModel {
  id: number
  name: string
  type: '다이내믹' | '리본' | '콘덴서'
  head: 'round' | 'rect'
  size: number
  mesh: [string, string, string]
  body: [string, string]
}

const DARK: [string, string] = ['#141516', '#4a4d51']
const NICKEL: [string, string] = ['#6d7075', '#c9cbcd']
const SILVER_MESH: [string, string, string] = ['#e9e8e3', '#a8aaac', '#5d6063']
const DARK_MESH: [string, string, string] = ['#7d8084', '#45484c', '#1d1f21']

export const MICS: MicModel[] = [
  { id: 0, name: 'Shure SM57', type: '다이내믹', head: 'round', size: 1, mesh: SILVER_MESH, body: DARK },
  { id: 1, name: 'Sennheiser MD 421', type: '다이내믹', head: 'rect', size: 1.15, mesh: DARK_MESH, body: DARK },
  { id: 2, name: 'Sennheiser e906', type: '다이내믹', head: 'rect', size: 0.95, mesh: DARK_MESH, body: DARK },
  { id: 3, name: 'Royer R-121', type: '리본', head: 'rect', size: 1.1, mesh: SILVER_MESH, body: NICKEL },
  { id: 4, name: 'Beyerdynamic M 160', type: '리본', head: 'round', size: 0.9, mesh: SILVER_MESH, body: NICKEL },
  { id: 5, name: 'Neumann U 87', type: '콘덴서', head: 'round', size: 1.45, mesh: SILVER_MESH, body: NICKEL },
  { id: 6, name: 'AKG C414', type: '콘덴서', head: 'rect', size: 1.35, mesh: DARK_MESH, body: ['#2b2d30', '#8a8d91'] },
  { id: 7, name: 'Shure SM7B', type: '다이내믹', head: 'round', size: 1.4, mesh: DARK_MESH, body: DARK },
  { id: 8, name: 'Audix i5', type: '다이내믹', head: 'round', size: 0.95, mesh: DARK_MESH, body: DARK },
]

export const micModel = (id: number | undefined) => MICS[Math.max(0, Math.min(MICS.length - 1, Math.round(id ?? 0)))]
