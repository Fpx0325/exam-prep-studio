import 'fake-indexeddb/auto'
import { afterEach, it, expect } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { StudyDB, sha256, lists } from './db'
import {
  exportJSON,
  exportZIP,
  importBackup,
  inspectBackup,
  zipSnapshot,
  restoreSnapshot,
  exportCSV,
  checksum,
} from './backup'
import { studyPacks, isOpen } from '@edition'
const a = new StudyDB('source'),
  b = new StudyDB('destination')
afterEach(async () => {
  await a.delete()
  await b.delete()
})
const t = '2027-01-01T01:00:00Z',
  date = '2027-01-01',
  id = 'one',
  updatedAt = t,
  event = { id, date, updatedAt }
async function populate() {
  await a.open()
  await b.open()
  if (isOpen)
    await a.records('quickLinks').put({
      id: 'example',
      title: '示例',
      category: '考试',
      url: 'https://example.org/',
      updatedAt,
      isBuiltIn: false,
    })
  const blob = new Blob(['demo'], { type: 'audio/webm' })
  const hash = await sha256(await blob.arrayBuffer())
  for (const mediaId of ['clip', 'copy'])
    await a.saveMedia(
      {
        mediaId,
        kind: 'audio',
        mimeType: blob.type,
        sha256: hash,
        byteLength: blob.size,
        relativePath: 'media/' + mediaId + '.webm',
      },
      blob,
    )
  await a.records('dailyLogs').put({
    date,
    isFallbackMode: true,
    actualMinutes: { math: 30, cs408: 20, lang: 10, eng1: 0, politics: 0 },
    completedSubjects: {
      math: true,
      cs408: true,
      lang: true,
      eng1: false,
      politics: false,
    },
    dailyNote: '第一天',
    updatedAt,
  })
  await a.records('weeklyReviews').put({
    weekNumber: 1,
    oneChangeForNextWeek: '早读',
    notes: '记录',
    topErrorTags: [],
    updatedAt,
  })
  await a.records('timerSessions').put({
    id,
    date,
    mode: 'daily',
    subject: 'math',
    startedAt: t,
    endedAt: t,
    durationMinutes: 0,
    segmentsCompleted: [],
    status: 'aborted',
  })
  await a.records('mockKaoyan').put({
    ...event,
    paperName: 'A',
    isJointMock: false,
    totalScore: null,
    mainLossPoints: '',
    nextAction: '',
  })
  await a
    .records('mockIelts')
    .put({ ...event, listeningRaw: 33, topFixItem: '听力' })
  await a
    .records('mockCet6')
    .put({ ...event, paperCode: 'B', errorReason: '定位' })
  await a.records('writingDrafts').put({
    id,
    updatedAt,
    taskType: 'cet6',
    promptTitle: '题',
    originalText: 'word',
    revisedText: 'two words',
    wordCountOriginal: 1,
    wordCountRevised: 2,
    timeSpentSec: 50,
    rubricChecklist: { logic: true },
    feedbackNote: '复习',
  })
  await a.records('speakingRecordings').put({
    id,
    topicTitle: '介绍',
    part: 'part1',
    mediaId: 'clip',
    takeNumber: 1,
    durationSec: 3,
    timestampNotes: [{ sec: 1, note: '停顿' }],
    createdAt: t,
  })
  await a.records('wrongItems').put({
    id,
    subject: 'math',
    chapter: '极限',
    sourceType: 'manual',
    promptText: '题',
    answerText: '解',
    scoringPoints: [],
    errorTags: ['concept'],
    mastery: 'reviewing',
    nextReviewDate: '2027-01-03',
    pinnedForNextWeek: true,
    mediaIds: ['copy'],
    reviewHistory: [],
    createdAt: t,
    updatedAt,
  })
  await a.records('studyAttempts').put({
    id,
    packId: studyPacks[0].id,
    questionId: studyPacks[0].questions[0].id,
    userAnswer: '128',
    attemptedAt: t,
  })
}
it('首次灌入幂等，删除的种子重开不复活', async () => {
  await a.open()
  expect(await a.records('studyPacks').count()).toBe(isOpen ? 2 : 4)
  await a.records('studyPacks').delete(studyPacks[0].id)
  a.close()
  await a.open()
  expect(await a.records('studyPacks').count()).toBe(isOpen ? 1 : 3)
})
it('轻量记录缺少原附件也能在 ZIP 覆盖后撤销', async () => {
  await populate()
  await importBackup(b, await exportJSON(a), 'replace')
  await b.records('weeklyReviews').clear()
  const before = await exportJSON(b)
  const rollback = await importBackup(b, await exportZIP(a), 'replace')
  await restoreSnapshot(b, rollback!)
  expect(JSON.parse(await exportJSON(b)).payload).toEqual(
    JSON.parse(before).payload,
  )
  expect(await b.blobs.count()).toBe(0)
})
it('JSON 全表往返，保留本地 Blob，内存快照可恢复', async () => {
  await populate()
  const original = await exportJSON(a)
  const preview = await inspectBackup(original)
  expect(lists.every((k) => preview.counts[k] > 0)).toBe(true)
  await importBackup(b, original, 'replace')
  expect((await b.snapshot()).payload).toEqual((await a.snapshot()).payload)
  await a.records('weeklyReviews').clear()
  const rollback = await importBackup(a, original, 'replace')
  expect(await a.blobs.count()).toBe(1)
  await importBackup(a, await zipSnapshot(rollback!), 'replace')
  expect(await a.records('weeklyReviews').count()).toBe(0)
})
it('ZIP 整包恢复与重复合并，两个媒体引用共享一个 Blob', async () => {
  await populate()
  const zip = await exportZIP(a)
  for (const mode of ['replace', 'merge', 'merge'] as const)
    await importBackup(b, zip, mode)
  expect((await b.snapshot()).payload).toEqual((await a.snapshot()).payload)
  expect(await b.blobs.count()).toBe(1)
  expect(await (await b.blobs.toArray())[0].text()).toBe('demo')
})
it('LWW 按时区换算，配置和普通记录均取较新', async () => {
  await populate()
  await b.open()
  await b.records('weeklyReviews').put({
    weekNumber: 1,
    updatedAt: '2027-01-01T08:00:00+08:00',
    oneChangeForNextWeek: '',
    notes: '旧',
    topErrorTags: [],
  })
  await b.saveSettings({
    ...(await b.settings()),
    cet6Mode: 'skip',
    updatedAt: t,
  })
  await importBackup(b, await exportJSON(a), 'merge')
  expect((await b.settings()).cet6Mode).toBe('skip')
  expect((await b.records('weeklyReviews').get(1))?.notes).toBe('记录')
  await b
    .records('weeklyReviews')
    .update(1, { updatedAt: '2027-01-01T10:00:00+08:00', notes: '新' })
  await importBackup(b, await exportJSON(a), 'merge')
  expect((await b.records('weeklyReviews').get(1))?.notes).toBe('新')
})
it('拒绝 SHA-256 篡改、版本不兼容、缺表及附件损坏，旧库不变', async () => {
  await populate()
  await b.open()
  const before = await b.snapshot()
  const json = await exportJSON(a)
  await expect(
    importBackup(b, json.replace('第一天', '篡改'), 'replace'),
  ).rejects.toThrow('SHA-256')
  await expect(
    importBackup(b, json.replace('1.0.0', '2.0.0'), 'replace'),
  ).rejects.toThrow('版本')
  await inspectBackup(json.replace('1.0.0', '1.1.1'))
  const f = JSON.parse(json)
  delete f.payload.dailyLogs
  f.checksumSha256 = await checksum(f.payload)
  await expect(importBackup(b, JSON.stringify(f), 'replace')).rejects.toThrow(
    '缺少',
  )
  const files = unzipSync(await exportZIP(a))
  files['media/clip.webm'][0] ^= 1
  await expect(importBackup(b, zipSync(files), 'replace')).rejects.toThrow(
    '媒体',
  )
  expect(await b.snapshot()).toEqual(before)
})
it('事务写入中断后保留整库', async () => {
  await populate()
  const before = await b.snapshot()
  const stop = () => {
    throw Error('模拟中断')
  }
  b.records('weeklyReviews').hook('creating', stop)
  try {
    await expect(
      importBackup(b, await exportJSON(a), 'replace'),
    ).rejects.toThrow('模拟中断')
    expect(await b.snapshot()).toEqual(before)
  } finally {
    b.records('weeklyReviews').hook('creating').unsubscribe(stop)
  }
})
it('CSV UTF-8 BOM、双引号与换行', () => {
  const csv = exportCSV([
    ['列', '值'],
    ['a,b', '"'],
  ])
  expect([...new TextEncoder().encode(csv).slice(0, 3)]).toEqual([
    239, 187, 191,
  ])
  expect(csv).toContain('"a,b",""""')
})
