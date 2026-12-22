import Dexie, { type Table } from 'dexie'
import {
  entitySchemas,
  type Entities,
  type ExamConfig,
  type ListName,
  type Media,
  type Payload,
} from '../types/schema'
import { validateExamConfig } from '../domain/scheduleEngine'
import {
  dbName,
  defaults,
  adminMilestones,
  quickLinks,
  studyPacks,
} from '@edition'

export const lists = (Object.keys(entitySchemas) as (keyof Entities)[]).filter(
  (k): k is ListName => k !== 'examConfig',
)
export function keyField(name: ListName) {
  switch (name) {
    case 'dailyLogs':
      return 'date'
    case 'weeklyReviews':
      return 'weekNumber'
    case 'mediaManifest':
      return 'mediaId'
    default:
      return 'id'
  }
}
export const initialConfig: ExamConfig = {
  ...defaults,
  allowOutOfRangeOverride: false,
  updatedAt: '2026-12-22T12:44:00+08:00',
  preferences: {
    themeMode: 'light',
    fallbackWarnDays: 14,
    fallbackThreshold: 0.65,
    bedtimeHour: 23,
  },
}
export class StudyDB extends Dexie {
  constructor(name: string = dbName) {
    super(name)
    this.version(1).stores({
      examConfig: '',
      blobs: '',
      ...Object.fromEntries(lists.map((k) => [k, keyField(k)])),
    })
    this.on('populate', async (tx) => {
      await tx.table('examConfig').put(initialConfig, 1)
      await tx.table('adminMilestones').bulkAdd(adminMilestones)
      await tx.table('quickLinks').bulkAdd(quickLinks)
      await tx.table('studyPacks').bulkAdd(studyPacks)
    })
  }
  records<K extends ListName>(key: K): Table<Entities[K], string | number> {
    return this.table(key)
  }
  get config(): Table<ExamConfig, number> {
    return this.table('examConfig')
  }
  get blobs(): Table<Blob, string> {
    return this.table('blobs')
  }
  async settings() {
    const c = await this.config.get(1)
    if (!c) throw Error('缺少配置')
    return c
  }
  async saveSettings(config: ExamConfig) {
    const result = validateExamConfig(config)
    if (result.status === 'warning') throw Error(result.issues.join('，'))
    return this.config.put(entitySchemas.examConfig.parse(config), 1)
  }
  async saveMedia(media: Media, blob: Blob) {
    entitySchemas.mediaManifest.parse(media)
    if (
      blob.size !== media.byteLength ||
      (await Dexie.waitFor(blob.arrayBuffer().then(sha256))) !== media.sha256
    )
      throw Error('媒体校验失败')
    await this.transaction(
      'rw',
      this.records('mediaManifest'),
      this.blobs,
      async () => {
        await this.blobs.put(blob, media.sha256)
        await this.records('mediaManifest').put(media)
      },
    )
  }
  async snapshot() {
    return this.transaction('r', this.tables, async () => {
      const payload = { examConfig: await this.settings() } as Payload
      for (const k of lists)
        Object.assign(payload, { [k]: await this.records(k).toArray() })
      const blobs = new Map<string, Blob>()
      for (const m of payload.mediaManifest) {
        const blob = await this.blobs.get(m.sha256)
        if (blob) blobs.set(m.sha256, blob)
      }
      return { payload, blobs }
    })
  }
}
export const db = new StudyDB()
export async function sha256(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('')
}
