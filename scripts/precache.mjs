import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { relative, join } from 'node:path'
const root = process.argv.slice(2).find((x) => x !== '--open') ?? 'dist'
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== 'sw.js')
  .map((f) => relative(root, join(f.parentPath, f.name)).replaceAll('\\', '/'))
  .sort()
const worker = readFileSync('scripts/worker.js', 'utf8')
const hash = createHash('sha256').update(worker)
for (const path of files)
  hash.update(path).update(readFileSync(join(root, path)))
writeFileSync(
  join(root, 'sw.js'),
  'const version="' +
    hash.digest('hex').slice(0, 16) +
    '", files=' +
    JSON.stringify(files) +
    ';\n' +
    worker,
)
