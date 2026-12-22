import { appId } from '@edition'
import { strToU8, strFromU8, unzipSync, zipSync, type Zippable } from 'fflate'
import {
  envelope,
  entitySchemas,
  type Payload,
  type BackupEnvelope,
} from '../types/schema'
import { validateExamConfig } from '../domain/scheduleEngine'
import { lists, keyField, sha256, type StudyDB } from './db'

// Canonical JSON: sorted object keys (UTF-16), original array order, UTF-8.
function canonical(x: unknown): string {
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']'
  if (x && typeof x === 'object')
    return (
      '{' +
      Object.entries(x)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v))
        .join(',') +
      '}'
    )
  return JSON.stringify(x)
}
export const checksum = (x: unknown) =>
  sha256(new TextEncoder().encode(canonical(x)).buffer)
export async function serialize(payload: Payload) {
  const file: BackupEnvelope = {
    schemaVersion: '1.0.0',
    appId,
    sourcePlatform: 'web',
    exportedAt: new Date().toISOString(),
    checksumSha256: await checksum(payload),
    payload,
  }
  return JSON.stringify(file)
}
export async function exportJSON(db: StudyDB) {
  return serialize((await db.snapshot()).payload)
}
type Snapshot = Awaited<ReturnType<StudyDB['snapshot']>>
export async function zipSnapshot({ payload, blobs }: Snapshot) {
  const files: Zippable = { 'backup.json': strToU8(await serialize(payload)) }
  for (const m of payload.mediaManifest) {
    const blob = blobs.get(m.sha256)
    if (!blob) throw Error('缺少媒体：' + m.mediaId)
    const buffer = await blob.arrayBuffer()
    if (
      buffer.byteLength !== m.byteLength ||
      (await sha256(buffer)) !== m.sha256
    )
      throw Error('媒体校验失败')
    files[m.relativePath] = new Uint8Array(buffer)
  }
  return zipSync(files)
}
export async function exportZIP(db: StudyDB) {
  return zipSnapshot(await db.snapshot())
}
export type BackupInput = string | Uint8Array

export async function inspectBackup(file: BackupInput) {
  const files = typeof file === 'string' ? undefined : unzipSync(file)
  if (files && !files['backup.json']) throw Error('缺少 backup.json')
  const raw = JSON.parse(
    typeof file === 'string' ? file : strFromU8(files!['backup.json']),
  )
  if (!/^1\.\d+\.\d+$/.test(raw?.schemaVersion)) throw Error('备份版本不兼容')
  const meta = envelope.parse(raw)
  if ((await checksum(meta.payload)) !== meta.checksumSha256)
    throw Error('SHA-256 校验失败，备份损坏')
  const payload = meta.payload as Payload
  entitySchemas.examConfig.parse(payload.examConfig)
  const valid = validateExamConfig(payload.examConfig)
  if (valid.status === 'warning') throw Error(valid.issues.join('，'))
  for (const k of lists) {
    const rows = payload[k]
    if (!Array.isArray(rows)) throw Error('缺少数据表 ' + k)
    const keys = new Set()
    for (const row of rows) {
      entitySchemas[k].parse(row)
      const key = Reflect.get(row, keyField(k))
      if (keys.has(key)) throw Error('重复主键 ' + k)
      keys.add(key)
    }
  }
  const blobs = new Map<string, Blob>()
  for (const m of payload.mediaManifest) {
    if (!m.relativePath.startsWith('media/' + m.mediaId + '.'))
      throw Error('媒体路径无效')
    if (!files) continue
    const bytes = files[m.relativePath]
    if (
      !bytes ||
      bytes.length !== m.byteLength ||
      (await sha256(bytes.slice().buffer)) !== m.sha256
    )
      throw Error('媒体 SHA-256 校验失败：' + m.mediaId)
    blobs.set(m.sha256, new Blob([bytes.slice()], { type: m.mimeType }))
  }
  return {
    ...meta,
    payload,
    blobs,
    counts: Object.fromEntries(lists.map((k) => [k, payload[k].length])),
  }
}
function timestamp(row: object) {
  for (const k of ['updatedAt', 'attemptedAt', 'endedAt', 'createdAt']) {
    const t = Reflect.get(row, k)
    if (t) return Date.parse(t)
  }
  return -Infinity
}
export async function importBackup(
  db: StudyDB,
  file: BackupInput,
  mode: 'replace' | 'merge',
) {
  const incoming = await inspectBackup(file)
  if (mode !== 'replace' && mode !== 'merge') throw Error('请选择恢复模式')
  return db.transaction('rw', db.tables, async () => {
    const rollback = mode === 'replace' ? await db.snapshot() : undefined
    if (
      mode === 'replace' ||
      timestamp(incoming.payload.examConfig) > timestamp(await db.settings())
    )
      await db.config.put(incoming.payload.examConfig, 1)
    for (const k of lists) {
      const table = db.table(k)
      if (mode === 'replace') await table.clear()
      const rows = incoming.payload[k]
      if (mode === 'replace') {
        await table.bulkPut(rows)
        continue
      }
      for (const row of rows) {
        const current = await table.get(Reflect.get(row, keyField(k)))
        if (!current || timestamp(row) > timestamp(current))
          await table.put(row)
      }
    }
    // Media IDs remain stable for foreign keys. The physical content is shared by hash.
    if (mode === 'replace' && typeof file !== 'string') await db.blobs.clear()
    for (const [hash, blob] of incoming.blobs)
      if (!(await db.blobs.get(hash))) await db.blobs.put(blob, hash)
    return rollback
  })
}
// Only accept snapshots captured locally by importBackup. External files must go through inspectBackup.
export function restoreSnapshot(db: StudyDB, { payload, blobs }: Snapshot) {
  return db.transaction('rw', db.tables, async () => {
    await db.config.put(entitySchemas.examConfig.parse(payload.examConfig), 1)
    for (const key of lists) {
      const table = db.table(key)
      await table.clear()
      for (const row of payload[key]) entitySchemas[key].parse(row)
      await table.bulkPut(payload[key])
    }
    await db.blobs.clear()
    for (const [hash, blob] of blobs) await db.blobs.put(blob, hash)
  })
}
export function exportCSV(rows: (string | number | boolean | null)[][]) {
  const escape = (value: unknown) =>
    '"' + String(value ?? '').replaceAll('"', '""') + '"'
  return '\uFEFF' + rows.map((row) => row.map(escape).join(',')).join('\r\n')
}
