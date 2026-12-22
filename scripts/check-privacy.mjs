import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'

const digest = (s) => createHash('sha256').update(s).digest('hex')
// The public copy contains fingerprints only. Report matches from the input itself.
const rules = [[48,7,"ee65c7bc9370ac82a275cb6ae708a1544333a49f2c01eb6b2632493c9f741fb7"],[49,5,"35797f905db1fe53656fd57475ac8e39eaf2075335e35b48cb9f0daf7e63df94"],[49,10,"ad34fbfac30daa5ca442fbef8d9e5fb6d55cc843d057f649a7414473a67cc51c"],[49,9,"9b3624508c105f14a9069537b3c50b6e957da453fc523430bfd6b17c70a9dba6"],[28145,2,"4c3580ba8f66d480e1977def07589456bff9adea9b82214f48e57c4dcedb52a0"],[28145,4,"7e1210f44e8776732005cf0880c054dfd48127bc78d8a0128f007bcc38898bec"],[48,6,"abeb761fcf9dc88c006a0415199a1bf640b74811a23cceb45496ab7f7c8681a3"],[48,6,"a295ebdad37fe80f506b6180cc573c0d2376c4c26c00b9f35d5f6a44b36d05c4"],[115,4,"44f64833265d9cb22f661b4ed9982be42d2fb61e124b2634385de1f7fd3f078a"],[98,7,"9aa44059440dc759597a7c71b2a1543b7143133a5579a6b6c827d7d0634f2979"],[39321,2,"d448d143c4e04eb6b4f4cc790d2c17f13d0776f63746be0c27134eb225a7d36d"],[70,12,"a8cd2a61ae50b28ea0e6d19459b43e8cda04925fdcae0ff13b69f4ae5108ef76"],[56,9,"5f899b136745fc8e9e18a76daf49b9f9f30d1684400a0d41b6818ee4d8619ab9"],[26368,4,"94e7097641c6e649ff39723511c84b3219956a4b0942b5dba2bd98bb406ab3bd"],[33021,4,"5cf9a2b4990747fbac7c38a0c292d2a48310e72485438bd88b0624fe84b7e70c"],[83,22,"2ac819a7b7949f7d51584e6549abbe2f4f3ce409e4b5d437d13da1ae5c9a0a84"],[80,16,"82a9b8b3d80ede20df128d0d3682a6382c84514f2303d4d461fac4383678dc70"],[115,8,"c72688e4f0cf32ba22d2feee02a5a6d853f994c1f12cbb16729e31dacab5cb69"],[101,17,"1cc52fdacf3a55910dab5055cab54360b1cb382784473595b312c489f24e4a85"],[101,15,"1cb87a7d0fadb159e9110e67588c8e745926b84ff0190ce499d5a8f77037a1ab"],[50,7,"3c876cb815e634314da6c2bf004043753de0f492d42082a4a5c4017ae9795d2d"],[22823,3,"a57c0357e21c882fff4cca8e43c3b5203fe2b3e376d3053ae6a840e0f9e6dadd"],[37325,4,"03afecf65117e6d8b48e0456598f206e199450a7c0bc33ba99222d4de95482af"],[49,6,"b3652d7028d87a3bda21e69573a2a4d0b225971b1133cbf6f55fe0f0238f185c"],[49,6,"3249548bf207f1042e942a39c0176a1b3a2de87c3eb3a391541e7a4793086654"]]
const forbidden = ["0c34bcefeaada716100cc1043671660ee17cfc66f451718d1ff60873a4e69ad5","cbb9b639a8c75386d8c5dc619ef9931e37b24d9167772b93a2e1ed23f1bc221d","0f5393c50c67a4836b8e9f969c3b2aed8c9feefa4c61bee247d15a2a0de2505e","00cffb3ad06a433317ddbd2fc54fb620779bcf2109b078761049146ab98eadb5","4f692dc96871f2b4a1b75e6be164e9c0eb4db600981f6ef10d288210bbf0c22f","449eddd5a3e9c91b86c1057353ac015b5d7ae4736b62fbcb5ed13fe21b8774c4","ae08470e098aa9cd6ec6d18e2e8c7cba5d1e080ceacb0162878fd2cde0f3167a","950ea16efa7c554120d8ca580dc3945b8be2f60cb039dab63ef743cb965c6caf","54685311bbaadf1f6b317a83db1e3e347bd471ab78fccb3249a4bc76d239d4d8"]
export function scan(root) {
  const lengths = new Map()
  const hashes = new Set()
  for (const [first, length, hash] of rules) {
    const key = String.fromCharCode(first).toLowerCase()
    if (!lengths.has(key)) lengths.set(key, new Set())
    lengths.get(key).add(length)
    hashes.add(hash)
  }
  let scanned = 0,
    hits = 0,
    blocked = 0
  function inspect(path, text) {
    const decoded = text
      .replace(/\\u([\da-f]{4})/gi, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16)),
      )
      .replace(/\\+/g, '/')
      .replace(/\/+/g, '/')
    const found = new Set()
    for (let i = 0; i < decoded.length; i++) {
      const sizes = lengths.get(decoded[i].toLowerCase())
      if (!sizes) continue
      for (const size of sizes) {
        const token = decoded.slice(i, i + size)
        if (token.length === size && hashes.has(digest(token.toLowerCase())))
          found.add(token)
      }
    }
    for (const token of found) {
      hits++
      console.error(path, token)
    }
  }
  function walk(dir) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (['.git', 'node_modules'].includes(entry.name)) continue
      const path = dir ? dir + '/' + entry.name : entry.name
      const parts = path.toLowerCase().split('/')
      if (
        [parts.at(-1), parts.slice(-2).join('/')].some((x) =>
          forbidden.includes(digest(x)),
        )
      ) {
        blocked++
        console.error(path, '禁放路径')
      }
      inspect(path, path)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) {
        scanned++
        inspect(path, readFileSync(join(root, path), 'utf8'))
      } else throw Error('无法安全扫描链接或特殊文件 ' + path)
    }
  }
  walk('')
  console.log(
    '扫描 ' +
      scanned +
      ' 个文件，隐私词 ' +
      hits +
      ' 条，禁放路径 ' +
      blocked +
      ' 条',
  )
  if (hits || blocked) process.exitCode = 1
}
if (resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  scan(resolve(process.argv[2] ?? '.'))
