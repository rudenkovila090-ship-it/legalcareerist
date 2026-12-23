export type LeadMagnet = {
  id: string; slug: string; product: string; title: string; filename: string; summary: string
  description: string; audience: string; benefit: string; serviceLabel: string; serviceUrl: string
  version: string | null; cover: string
}

export async function fetchLeadMagnets(signal: AbortSignal): Promise<LeadMagnet[]> {
  const response = await fetch('/api/lead-magnets', { signal })
  if (!response.ok) throw new Error('Не удалось загрузить материалы')
  const data = await response.json() as { materials: LeadMagnet[] }
  return data.materials
}

export const leadMagnetPath = (slug: string) => `/materials/free/${slug}`
