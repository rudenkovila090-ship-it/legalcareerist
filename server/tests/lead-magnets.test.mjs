import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import express from 'express'

test('published lead magnets use stable pages and private versioned storage', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lead-magnets-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(new URL('../lib', import.meta.url), path.join(dir, 'lib'), { recursive: true })
  cpSync(new URL('../assets/materials', import.meta.url), path.join(dir, 'assets/materials'), { recursive: true })
  symlinkSync(path.resolve(import.meta.dirname, '../node_modules'), path.join(dir, 'node_modules'))
  writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}')
  const indexFile = path.join(dir, 'index.html')
  writeFileSync(indexFile, '<head><title>Old</title><meta name="description" content="Old"></head><body></body>')
  const { registerLeadMagnets } = await import(pathToFileURL(path.join(dir, 'lib/leadMagnets.js')))
  const { saveMaterialPdf } = await import(pathToFileURL(path.join(dir, 'lib/materialPdfs.js')))
  const { registerAdminMaterials } = await import(pathToFileURL(path.join(dir, 'lib/adminMaterials.js')))
  const app = express()
  app.use(express.json())
  const downloads = []
  registerLeadMagnets(app, { indexFile, onDownload: item => downloads.push(item.slug) })
  registerAdminMaterials(app, { requireOwner: (req, res) => {
    if (req.get('Authorization') === 'Bearer owner-test') return { login: 'owner' }
    res.sendStatus(req.get('Authorization') ? 403 : 401)
    return null
  } })
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)) })
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve) }))
  const base = `http://127.0.0.1:${server.address().port}`
  const list = async () => (await (await fetch(base + '/api/lead-magnets')).json()).materials
  const previousCatalog = await fetch(base + '/materials/free?utm_source=test', { redirect: 'manual' })
  assert.equal(previousCatalog.status, 301)
  assert.equal(previousCatalog.headers.get('location'), '/marketplace?utm_source=test')
  const original = await list()
  assert.deepEqual(original.map(item => item.id), ['lm_rec_01', 'lm_vac_01', 'lm_con_01', 'lm_com_01'])
  for (const item of original) {
    const page = await fetch(`${base}/materials/free/${item.slug}`)
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.ok(html.includes(item.title))
    assert.ok(html.includes(`rel="canonical" href="https://legalcareerist.ru/materials/free/${item.slug}"`))
    assert.ok(html.includes(`property="og:image" content="https://legalcareerist.ru${item.cover}"`))
    const response = await fetch(`${base}/api/lead-magnets/${item.slug}/download`)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/pdf')
    assert.match(response.headers.get('content-disposition'), /attachment;.*filename\*=UTF-8/i)
    assert.equal(response.headers.get('x-material-version'), item.version)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(path.join(dir, 'lib/lead-magnet-pdfs', `lead-${item.slug}.pdf`)))
  }
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(downloads, original.map(item => item.slug))
  const mail = new URL(original[1].serviceUrl)
  assert.equal(mail.pathname, 'recruitmentagency@legalcareerist.ru')
  assert.equal(mail.searchParams.get('subject'), 'Размещение вакансии | LM-VAC-01')
  const item = original[0]
  const update = (body, token = 'owner-test') => fetch(base + '/api/account/materials/lead-magnets/recruitment', {
    method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })
  assert.equal((await update(item, '')).status, 401)
  assert.equal((await update(item, 'resident-test')).status, 403)
  assert.equal((await update({ ...item, status: 'invalid' })).status, 400)
  assert.equal((await update({ ...item, status: 'draft' })).status, 200)
  assert.equal((await list()).length, 3)
  const hidden = await fetch(base + '/materials/free/recruitment')
  assert.equal(hidden.status, 404)
  assert.equal(hidden.headers.get('x-robots-tag'), 'noindex')
  assert.equal((await fetch(base + '/api/lead-magnets/recruitment/download')).status, 404)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(downloads.length, 4)
  assert.equal((await update({ ...item, status: 'archived' })).status, 200)
  assert.equal((await list()).length, 3)
  assert.equal((await update(item)).status, 200)
  const cover = readFileSync(new URL('../../public/lead-magnets/recruitment.jpg', import.meta.url))
  const uploadCover = (body, token) => fetch(base + '/api/account/materials/lead-magnets/recruitment/cover', {
    method: 'PUT', body, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
  })
  assert.equal((await uploadCover(cover, 'resident-test')).status, 403)
  assert.equal((await uploadCover(Buffer.from('not a JPEG'), 'owner-test')).status, 400)
  assert.equal((await uploadCover(cover, 'owner-test')).status, 200)
  const uploadedCover = await fetch(base + '/api/lead-magnets/recruitment/cover')
  assert.equal(uploadedCover.headers.get('content-type'), 'image/jpeg')
  assert.deepEqual(Buffer.from(await uploadedCover.arrayBuffer()), cover)
  const replacement = Buffer.from('%PDF-1.4\nReplacement fixture\n%%EOF')
  saveMaterialPdf('lead-recruitment', replacement)
  const response = await fetch(base + '/api/lead-magnets/recruitment/download')
  assert.notEqual(response.headers.get('x-material-version'), item.version)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), replacement)
  rmSync(path.join(dir, 'lib/lead-magnet-pdfs/lead-community.pdf'))
  assert.equal((await fetch(base + '/api/lead-magnets/community/download')).status, 404)
  assert.equal((await list()).find(entry => entry.id === 'lm_com_01').version, null)
  assert.equal((await fetch(base + '/api/lead-magnets/unknown/download')).status, 404)
})
