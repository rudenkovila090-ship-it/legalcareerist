import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../../scripts/send-newcomer-quest-to-owner.mjs',import.meta.url))
test('quest helper sends only to a configured private admin and never prints the token', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'quest-helper-'))
  try {
    fs.mkdirSync(path.join(dir,'runtime/data/community-assets'),{recursive:true})
    fs.writeFileSync(path.join(dir,'runtime/index.js'),'')
    fs.writeFileSync(path.join(dir,'runtime/data/community-assets/newcomer-quest.pdf'),'%PDF-1.4\nsynthetic')
    const apps=[{name:'legalcareerist-api',pid:999999,pm2_env:{status:'online',pm_exec_path:path.join(dir,'runtime/index.js'),env:{TELEGRAM_BOT_TOKEN:'12345:synthetic_token',TELEGRAM_ADMIN_CHAT_ID:'123456'}}}]
    fs.writeFileSync(path.join(dir,'apps.json'),JSON.stringify(apps))
    const pm2=path.join(dir,'pm2');fs.writeFileSync(pm2,`#!/bin/sh\ncat '${dir}/apps.json'\n`,{mode:0o755})
    const stub=path.join(dir,'fetch.mjs');fs.writeFileSync(stub,`globalThis.fetch=async (url,init)=>{const form=init.body;if(!url.endsWith('/sendDocument')||form.get('chat_id')!=='123456'||(await form.get('document').text())!=='%PDF-1.4\\nsynthetic')throw Error('bad');return Response.json({ok:true,result:{message_id:1}})};`)
    const run=()=>spawnSync(process.execPath,['--import',stub,script,'--send'],{encoding:'utf8',env:{...process.env,PATH:dir+':'+process.env.PATH}})
    let result=run();assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/Квест отправлен/);assert.doesNotMatch(result.stdout+result.stderr,/synthetic_token/)
    apps[0].pm2_env.env.TELEGRAM_ADMIN_CHAT_ID='-100123456'
    fs.writeFileSync(path.join(dir,'apps.json'),JSON.stringify(apps))
    result=run();assert.notEqual(result.status,0);assert.match(result.stderr,/личный Telegram-чат/);assert.doesNotMatch(result.stdout+result.stderr,/synthetic_token/)
  } finally { fs.rmSync(dir,{recursive:true,force:true}) }
})
