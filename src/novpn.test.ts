import { it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { quickLinks, isOpen } from '@edition'
it('仅放行指定入口，拒绝协议相对路径及非白名单在线资源', () => {
  const root = '.tmp/scan'
  mkdirSync(root, { recursive: true })
  function check(html: string) {
    writeFileSync(root + '/fixture.html', html)
    return spawnSync(process.execPath, ['scripts/check-novpn.mjs', root]).status
  }
  const url = quickLinks[0]?.url ?? 'https://example.org/'
  expect(check('<a href="./index.html">本地</a>')).toBe(0)
  expect(check('<a href="' + url + '">原文</a>')).toBe(isOpen ? 1 : 0)
  expect(check('<script src="' + url + '"></script>')).toBe(1)
  expect(check('<script src="//example.org/a.js"></script>')).toBe(1)
  expect(check('<style>@import "https://example.org/a.css"</style>')).toBe(1)
})
