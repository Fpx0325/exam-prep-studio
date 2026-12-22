import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const allowed = new Set()
let scanned = 0,
  errors = 0
const root = process.argv.slice(2).find((x) => x !== '--open') ?? 'dist'
for (const path of readdirSync(root, { recursive: true })) {
  if (!/\.(html|js|css|webmanifest|svg)$/i.test(path)) continue
  scanned++
  let s = readFileSync(join(root, path), 'utf8')
    .replaceAll('\\/', '/')
    .replace(/\\u002f|\\x2f/gi, '/')
  // Namespace identifiers and vendor diagnostics are not network requests.
  if (path.endsWith('.js'))
    s = s
      .replaceAll(
        'IndexedDB API missing. Please visit https://tinyurl.com/y2uuvskb',
        '',
      )
      .replaceAll(
        'Transaction committed too early. See http://bit.ly/2kdckMn',
        '',
      )
      .replace(
        /(var \w+=")https:\/\/react\.dev\/errors\/(?="\+\w+;if\(1<arguments)/g,
        '$1',
      )
      .replace(
        /(\.\$schema=")https?:\/\/json-schema\.org\/(draft\/2020-12|draft-07|draft-04)\/schema#?"/g,
        '$1"',
      )
      .replace(/`http:\/\/\[\$\{\w+\}\]`/g, '')
      .replace(
        /"http:\/\/www\.w3\.org\/(2000\/svg|1998\/Math\/MathML|1999\/xlink|XML\/1998\/namespace)"/g,
        '""',
      )
  if (path.endsWith('.svg'))
    s = s.replace('xmlns="http://www.w3.org/2000/svg"', '')
  const urls =
    /(?:https?:\/\/|(?<=["'\x60(=\s])\/\/(?=[\w.-]+\.))[^\s"'\x60<>()]+/gi
  for (const m of s.matchAll(urls)) {
    const context = s.slice(Math.max(0, m.index - 70), m.index)
    if (
      allowed.has(m[0]) &&
      /(?:["']?url["']?\s*:|href\s*=)\s*["']$/i.test(context) &&
      !/<link\b/i.test(context)
    )
      continue
    console.error(path, m[0])
    errors++
  }
  if (
    /fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i.test(
      s,
    )
  ) {
    console.error(path, '禁用 CDN')
    errors++
  }
}
console.log('扫描 ' + scanned + ' 个产物，非法外链 ' + errors + ' 条')
if (!scanned || errors) process.exitCode = 1
