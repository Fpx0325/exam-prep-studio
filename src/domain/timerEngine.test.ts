import 'fake-indexeddb/auto'
import { it, expect } from 'vitest'
import { StudyDB } from '../storage/db'
import { settle, editLog } from '../storage/ledger'
import {
  startTimer,
  readTimer,
  advance,
  pause,
  stages,
  type Mode,
} from './timerEngine'
const date = '2027-03-13',
  m = 60000
it('presets preserve section durations and subjects', () => {
  for (const [mode, minutes] of Object.entries({
    ielts_160: [30, 60, 20, 40, 10],
    cet6_130: [30, 30, 40, 30],
    kaoyan_180: [60, 60, 60],
    joint_day1: [180, 180],
    joint_day2: [180, 180],
  }))
    expect(stages(mode as Mode, 'math').map((s) => s.ms / m)).toEqual(minutes)
  expect(stages('joint_day1', 'math').map((s) => s.subject)).toEqual([
    'politics',
    'eng1',
  ])
})
it('restores paused and running clocks without rounding', () => {
  const t = pause(startTimer(date, 'daily', 'math', 0, 100), 1334)
  expect(readTimer(JSON.parse(JSON.stringify(t)), 5000).elapsed).toBe(1234)
  expect(readTimer({ ...t, startedAtMs: 5000 }, 6001).elapsed).toBe(2235)
})
it('crosses multiple boundaries and skips without crediting unused time', () => {
  const t = startTimer(date, 'ielts_160', 'lang', 0, 0)
  expect(readTimer(t, 90 * m).index).toBe(2)
  expect(readTimer(t, 161 * m).elapsed).toBe(160 * m)
  expect(readTimer(advance(t, m), m)).toMatchObject({
    index: 1,
    elapsed: m,
    display: 130 * m,
  })
})
it('finishes joint paper once and accumulates both subjects atomically', async () => {
  const db = new StudyDB(crypto.randomUUID())
  const t = startTimer(date, 'joint_day2', 'math', 0, 0)
  await editLog(db, date, (l) => (l.actualMinutes.math = 15))
  await Promise.all([settle(db, t, 361 * m), settle(db, t, 362 * m)])
  expect(await db.records('timerSessions').toArray()).toMatchObject([
    {
      durationMinutes: 360,
      status: 'completed',
      segmentsCompleted: ['数学一', '计算机 408'],
    },
  ])
  expect(
    (await db.records('dailyLogs').get(date))?.actualMinutes,
  ).toMatchObject({ math: 195, cs408: 180 })
  await db.delete()
})
it('rolls back session if log write fails', async () => {
  const db = new StudyDB(crypto.randomUUID())
  db.records('dailyLogs').hook('creating', () => {
    throw Error('full')
  })
  await expect(
    settle(db, startTimer(date, 'daily', 'eng1', 30, 0), m),
  ).rejects.toThrow()
  expect(await db.records('timerSessions').count()).toBe(0)
  await db.delete()
})
