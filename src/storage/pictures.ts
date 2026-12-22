import { db, sha256 } from './db'
import { entitySchemas } from '../types/schema'
import type { Wrong } from '../domain/wrongFlow'
export async function compress(file: File) {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  try {
    const ratio = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  } finally {
    bitmap.close()
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error('图片压缩失败'))),
      'image/jpeg',
      0.82,
    ),
  )
  const hash = await sha256(await blob.arrayBuffer())
  const mediaId = crypto.randomUUID()
  return {
    blob,
    media: entitySchemas.mediaManifest.parse({
      mediaId,
      kind: 'image',
      mimeType: blob.type,
      byteLength: blob.size,
      sha256: hash,
      relativePath: 'media/' + mediaId + '.jpg',
      updatedAt: new Date().toISOString(),
    }),
  }
}
export async function saveWrong(row: Wrong, files: File[], editing: boolean) {
  const pictures: Awaited<ReturnType<typeof compress>>[] = []
  for (const f of files) pictures.push(await compress(f))
  const t = db.records('wrongItems')
  await db.transaction(
    'rw',
    t,
    db.records('mediaManifest'),
    db.blobs,
    async () => {
      const old = await t.get(row.id)
      if (editing && !old) throw Error('原题已删除，请重新录入')
      const value = entitySchemas.wrongItems.parse({
        ...row,
        mastery: old?.mastery ?? row.mastery,
        pinnedForNextWeek: old?.pinnedForNextWeek ?? false,
        reviewHistory: old?.reviewHistory ?? [],
        nextReviewDate: old?.nextReviewDate ?? row.nextReviewDate,
        updatedAt: new Date().toISOString(),
        mediaIds: [
          ...(old?.mediaIds ?? row.mediaIds),
          ...pictures.map((p) => p.media.mediaId),
        ],
      })
      for (const { media, blob } of pictures) await db.saveMedia(media, blob)
      await t.put(value)
    },
  )
}
export async function deleteWrong(id: string) {
  const t = db.records('wrongItems'),
    manifest = db.records('mediaManifest')
  await db.transaction(
    'rw',
    t,
    manifest,
    db.blobs,
    db.records('adminMilestones'),
    db.records('speakingRecordings'),
    async () => {
      const row = await t.get(id)
      await t.delete(id)
      await reclaim(row?.mediaIds ?? [])
    },
  )
}
// Caller must hold a write transaction on all owner tables, manifest and blobs.
export async function reclaim(keys: string[]) {
  const t = db.records('wrongItems'),
    manifest = db.records('mediaManifest')
  for (const key of keys) {
    if (
      (await t.filter((x) => x.mediaIds.includes(key)).first()) ||
      (await db
        .records('adminMilestones')
        .filter((x) => x.evidenceMediaIds.includes(key))
        .first()) ||
      (await db
        .records('speakingRecordings')
        .filter((x) => x.mediaId === key)
        .first())
    )
      continue
    const media = await manifest.get(key)
    await manifest.delete(key)
    if (
      media &&
      !(await manifest.filter((x) => x.sha256 === media.sha256).first())
    )
      await db.blobs.delete(media.sha256)
  }
}
