import 'fake-indexeddb/auto'
import { it, expect, afterEach } from 'vitest'
import { StudyDB, sha256 } from '../storage/db'
import { studyPacks } from '@edition'
import {
  dueReviewQueue,
  sundayRetestQueue,
  pinnedNextWeekList,
  upsertWrongFromStudy,
  recordWrongReview,
  attempt,
  blankWrong,
} from './wrongFlow'
import {
  exportZIP,
  exportJSON,
  inspectBackup,
  importBackup,
} from '../storage/backup'
const db = new StudyDB('wrong-test'),
  p = studyPacks[0],
  q = p.questions[0],
  date = '2027-01-31'
afterEach(() => db.delete())
it('同题幂等，已掌握不新建，按计划日跨月到期', async () => {
  await db.open()
  const t = db.records('wrongItems')
  await upsertWrongFromStudy(db, p, q, date, 'mastered')
  expect(await t.count()).toBe(0)
  await Promise.all(
    [1, 2].map(() => upsertWrongFromStudy(db, p, q, date, 'unmastered')),
  )
  const rows = await t.toArray()
  expect(rows).toHaveLength(1)
  expect(dueReviewQueue(rows, '2027-02-01')).toHaveLength(0)
  expect(dueReviewQueue(rows, '2027-02-02')).toHaveLength(1)
  await upsertWrongFromStudy(db, p, q, date, 'mastered')
  const done = await t.toArray()
  expect(dueReviewQueue(done, '2027-02-02')).toHaveLength(0)
  expect(sundayRetestQueue(done, date)).toHaveLength(1)
  expect(sundayRetestQueue(done, '2027-02-07')).toHaveLength(0)
  expect(
    pinnedNextWeekList([{ ...done[0], pinnedForNextWeek: true }]),
  ).toHaveLength(1)
})
it('失败回退、两次通过和历史', async () => {
  await db.open()
  await upsertWrongFromStudy(db, p, q, date, 'unmastered')
  const [row] = await db.records('wrongItems').toArray()
  const review = (day: string, pass: boolean) =>
    recordWrongReview(db, row.id, day, pass)
  expect(await review('2027-02-02', true)).toMatchObject({
    mastery: 'reviewing',
    nextReviewDate: '2027-02-06',
  })
  expect(await review('2027-02-06', false)).toMatchObject({
    mastery: 'unmastered',
    nextReviewDate: '2027-02-08',
  })
  await review('2027-02-08', true)
  const end = await review('2027-02-12', true)
  expect(end.mastery).toBe('mastered')
  expect(end.reviewHistory).toHaveLength(4)
})
it('四步与自评共存，非法写入回滚，双格式校验', async () => {
  await db.open()
  const code = p.questions.find((q) => q.type === 'code_rewrite')!
  await attempt(db, p, code, date, { selfRating: 'reviewing' })
  for (let i = 0; i < 4; i++) await attempt(db, p, code, date, {}, i)
  await expect(
    attempt(db, p, code, date, { codeRewriteSteps: [true] }),
  ).rejects.toThrow()
  for (const file of [await exportJSON(db), await exportZIP(db)]) {
    const { payload } = await inspectBackup(file)
    expect(payload.studyAttempts[0]).toMatchObject({
      selfRating: 'reviewing',
      codeRewriteSteps: [true, true, true, true],
    })
    expect(payload.wrongItems).toHaveLength(1)
  }
})
it('图片和题目原子写入、ZIP 还原与错误摘要回滚', async () => {
  await db.open()
  const blob = new Blob(['image'], { type: 'image/jpeg' })
  const media = {
    kind: 'image' as const,
    mediaId: 'photo',
    relativePath: 'media/photo.jpg',
    mimeType: blob.type,
    byteLength: blob.size,
    sha256: await sha256(await blob.arrayBuffer()),
    updatedAt: new Date().toISOString(),
  }
  const row = { ...blankWrong(date, 'math'), mediaIds: ['photo'] }
  const write = (hash: string) =>
    db.transaction(
      'rw',
      db.records('wrongItems'),
      db.records('mediaManifest'),
      db.blobs,
      async () => {
        await db.records('wrongItems').put(row)
        await db.saveMedia({ ...media, sha256: hash }, blob)
      },
    )
  await expect(write('0'.repeat(64))).rejects.toThrow()
  expect(await db.records('wrongItems').count()).toBe(0)
  await write(media.sha256)
  const file = await exportZIP(db)
  await db.blobs.clear()
  await importBackup(db, file, 'replace')
  expect(await (await db.blobs.get(media.sha256))?.text()).toBe('image')
  expect(await db.records('wrongItems').get(row.id)).toEqual(row)
})
