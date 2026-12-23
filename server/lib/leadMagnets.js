import fs from 'node:fs'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import defaults from './leadMagnets.json' with { type: 'json' }
import { getMaterialPdf, MAX_PDF_BYTES } from './materialPdfs.js'

const metadataDir = path.join(import.meta.dirname, '..', 'data', 'lead-magnets')
const fields = { title: 160, summary: 250, description: 1500, audience: 300, benefit: 500, serviceLabel: 160, serviceUrl: 500, cover: 200 }
const products = new Set(defaults.map(item => item.product))
const statuses = new Set(['draft', 'published', 'archived'])
const base = defaults.map(item => ({
  ...item,
  storageSlug: `lead-${item.slug}`,
  cover: `/lead-magnets/${item.slug}.jpg`,
  status: 'published',
  publishedAt: '2026-12-23',
  updatedAt: '2026-12-23',
}))

function dataPath(slug) {
  return path.join(metadataDir, `${slug}.json`)
}
export function getLeadMagnet(slug) {
  const item = base.find(entry => entry.slug === slug)
  if (!item) return null
  try {
    return { ...item, ...JSON.parse(fs.readFileSync(dataPath(slug), 'utf8')) }
  } catch (error) {
    if (error.code === 'ENOENT') return item
    throw error
  }
}
export const getLeadMagnets = () => base.map(item => getLeadMagnet(item.slug)).sort((a, b) => a.order - b.order)
export function getLeadMagnetByStorageSlug(slug) {
  return typeof slug === 'string' && slug.startsWith('lead-') ? getLeadMagnet(slug.slice(5)) : null
}

export function updateLeadMagnet(slug, input) {
  const current = getLeadMagnet(slug)
  if (!current) throw Object.assign(Error('unknown_material'), { status: 404 })
  const invalid = () => { throw Object.assign(Error('invalid_metadata'), { status: 400 }) }
  const updated = {}
  for (const [field, max] of Object.entries(fields)) {
    const value = typeof input?.[field] === 'string' ? input[field].trim() : ''
    if (!value || value.length > max) invalid()
    updated[field] = value
  }
  if (!/^\/lead-magnets\/(recruitment|vacancy|consultation|community)\.jpg$/.test(updated.cover) &&
      updated.cover !== `/api/lead-magnets/${slug}/cover`) invalid()
  const url = updated.serviceUrl
  if (!/^\/(?:kadry\/(?:employers|candidates)(?:\?tab=consultation)?|community)$/.test(url) &&
      url !== defaults.find(item => item.slug === 'vacancy').serviceUrl) invalid()
  if (!products.has(input.product) || !statuses.has(input.status) ||
      !Number.isInteger(input.order) || input.order < 0 || input.order > 9999) invalid()
  const now = new Date().toISOString()
  Object.assign(updated, { product: input.product, status: input.status, order: input.order, updatedAt: now,
    publishedAt: input.status === 'published' && current.status !== 'published' ? now : current.publishedAt })
  fs.mkdirSync(metadataDir, { recursive: true, mode: 0o700 })
  const target = dataPath(slug)
  const tmp = `${target}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(updated), { flag: 'wx', mode: 0o600 })
    fs.renameSync(tmp, target)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  return { ...current, ...updated }
}

export function saveLeadCover(slug, buffer) {
  const item = getLeadMagnet(slug)
  if (!item) throw Object.assign(Error('unknown_material'), { status: 404 })
  if (!Buffer.isBuffer(buffer) || buffer.length < 16 || buffer.length > 512 * 1024 ||
      buffer[0] !== 255 || buffer[1] !== 216 || buffer[2] !== 255 ||
      buffer.at(-2) !== 255 || buffer.at(-1) !== 217) {
    throw Object.assign(Error('invalid_cover'), { status: 400 })
  }
  fs.mkdirSync(metadataDir, { recursive: true, mode: 0o700 })
  const cover = path.join(metadataDir, slug + '.jpg')
  const tmp = cover + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, buffer, { flag: 'wx', mode: 0o600 })
    fs.renameSync(tmp, cover)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  return updateLeadMagnet(slug, { ...item, cover: `/api/lead-magnets/${slug}/cover` })
}

export function openLeadPdf(item) {
  const pdf = getMaterialPdf(item.storageSlug)
  if (!pdf || pdf.size > MAX_PDF_BYTES) return null
  try {
    const bytes = fs.readFileSync(pdf.path)
    if (bytes.length > MAX_PDF_BYTES || bytes.length < 8 || bytes.subarray(0, 5).toString() !== '%PDF-' ||
        !bytes.subarray(-2048).includes(Buffer.from('%%EOF'))) return null
    return { bytes, version: createHash('sha256').update(bytes).digest('hex').slice(0, 16) }
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

const versions = new Map()
function fileVersion(item) {
  const file = getMaterialPdf(item.storageSlug)
  if (!file) return null
  const key = `${file.path}:${file.at}:${file.size}`
  const cached = versions.get(item.id)
  if (cached?.key === key) return cached.version
  const version = openLeadPdf(item)?.version ?? null
  versions.set(item.id, { key, version })
  return version
}

const pathPrefix = '/materials/free'
const siteUrl = 'https://legalcareerist.ru'
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])

export function renderLeadMagnetHead(template, item) {
  const missing = !item
  const title = `${item?.title ?? 'Материал недоступен'} — Карьерный Юрист`
  const description = item?.summary ?? 'Материал недоступен.'
  const url = siteUrl + pathPrefix + (item ? `/${item.slug}` : '')
  const meta = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
  ]
  if (missing) meta.push('<meta name="robots" content="noindex">')
  else meta.push(`<link rel="canonical" href="${url}">`)
  if (item) {
    const cover = escapeHtml(siteUrl + item.cover)
    meta.push(`<meta property="og:image" content="${cover}">`, `<meta name="twitter:image" content="${cover}">`)
  }

  return template.replace(/<title[^>]*>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\b[^>]*(?:name|property)=["'](?:description|robots|og:(?:title|description|url)|twitter:(?:title|description))["'][^>]*>/gi, '')
    .replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, '')
    .replace(item ? /<meta\b[^>]*(?:name|property)=["'](?:og:image|twitter:image)["'][^>]*>/gi : /$^/, '')
    .replace('</head>', () => `${meta.join('\n')}\n</head>`)
}

export function registerLeadMagnets(app, { indexFile = process.env.LEAD_MAGNET_INDEX_HTML, onDownload } = {}) {
  const prefix = '/api/lead-magnets'
  app.use(prefix, (_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
    next()
  })
  app.get(prefix, (_req, res) => {
    const materials = getLeadMagnets().filter(item => item.status === 'published').map(({ storageSlug, ...item }) => ({
      ...item, version: fileVersion({ ...item, storageSlug }),
    }))
    res.json({ materials })
  })
  app.get(pathPrefix, (req, res) => {
    const search = req.originalUrl.indexOf('?')
    res.redirect(301, '/marketplace' + (search === -1 ? '' : req.originalUrl.slice(search)))
  })
  if (indexFile) {
    app.get(pathPrefix + '/:slug', (req, res) => {
      const item = getLeadMagnet(req.params.slug)
      const missing = item?.status !== 'published'
      const template = fs.readFileSync(indexFile, 'utf8')
      res.set('Cache-Control', 'no-store')
      if (missing) res.set('X-Robots-Tag', 'noindex')
      res.status(missing ? 404 : 200).type('html').send(renderLeadMagnetHead(template, missing ? null : item))
    })
  }
  app.get(prefix + '/:slug/cover', (req, res, next) => {
    const item = getLeadMagnet(req.params.slug)
    if (item?.status !== 'published' || item.cover !== `${prefix}/${item.slug}/cover`) return res.sendStatus(404)
    res.type('jpeg').set('X-Content-Type-Options', 'nosniff')
      .sendFile(path.join(metadataDir, item.slug + '.jpg'), error => {
        if (error) next(error)
      })
  })
  app.get(prefix + '/:slug/download', (req, res) => {
    const item = getLeadMagnet(req.params.slug)
    const pdf = item?.status === 'published' ? openLeadPdf(item) : null
    if (!pdf) return res.status(404).json({ error: 'file_missing' })
    if (onDownload) res.once('finish', () => {
      if (res.statusCode === 200) Promise.resolve().then(() => onDownload(item)).catch(error => console.error('[lead-magnets] уведомление:', error))
    })
    res.attachment(item.filename).set({
      'Content-Type': 'application/pdf',
      'X-Content-Type-Options': 'nosniff',
      'X-Material-Version': pdf.version,
    }).send(pdf.bytes)
  })
}
