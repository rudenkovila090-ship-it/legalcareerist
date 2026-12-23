import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

test('free materials require identity and give a private download link', () => {
  const output = execFileSync(process.execPath, [new URL('./http-reliability.mjs', import.meta.url).pathname, '--free-material'], {
    encoding: 'utf8', timeout: 30000, env: { ...process.env, RELIABILITY_TEST_PORT: String(20000 + Math.floor(Math.random() * 40000)) },
  })
  assert.match(output, /free material checks passed/)
})
