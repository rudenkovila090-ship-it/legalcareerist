import fs from 'node:fs'
import path from 'node:path'

// Change one public catalog status; keep live prices, venues and all other rows.
export function prepareEventCompletion(slug, runtimeRoot, built, source, text) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw Error('Некорректный адрес завершенного мероприятия')
  const matches = built.filter(item => item.slug === slug)
  if (matches.length !== 1 || matches[0].status !== 'completed') throw Error('В сборке мероприятие не отмечено завершенным')
  if (!text.includes(slug) || !text.includes('Мероприятие уже проведено')) throw Error('Плашка завершенного мероприятия отсутствует в сборке')
  const root = fs.realpathSync(runtimeRoot), file = path.join(root, 'data/event-catalog.json')
  const owner = fs.lstatSync(file)
  if (!owner.isFile() || owner.nlink !== 1 || fs.realpathSync(path.dirname(file)) !== path.dirname(file)) throw Error('Каталог мероприятий должен быть обычным файлом API')
  const before = fs.readFileSync(file), current = JSON.parse(before.toString('utf8'))
  if (!Array.isArray(current) || current.some(item => !item || typeof item.slug !== 'string')) throw Error('Каталог мероприятий поврежден; изменений нет')
  const live = current.filter(item => item.slug === slug)
  if (live.length !== 1 || !['open', 'completed'].includes(live[0].status)) throw Error('Не найдено единственное мероприятие для завершения')
  const record = { ...live[0], status: 'completed' }
  const after = live[0].status === 'completed' ? before : Buffer.from(JSON.stringify(current.map(item => item.slug === slug ? record : item), null, 2) + '\n')
  return { kind: 'completion', slug, record, file, before, after, owner, changed: !before.equals(after), installed: false, sitemap: path.join(source.root, 'sitemap.xml') }
}
