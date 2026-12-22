import type { StudyDB } from './db'
import { entitySchemas } from '../types/schema'
import type { Log } from '../domain/stallDetector'
import { readTimer, type Timer } from '../domain/timerEngine'
export function blank(date: string): Log {
  return {
    date,
    isFallbackMode: false,
    actualMinutes: { math: 0, cs408: 0, lang: 0, eng1: 0, politics: 0 },
    completedSubjects: {
      math: false,
      cs408: false,
      lang: false,
      eng1: false,
      politics: false,
    },
    dailyNote: '',
    updatedAt: new Date().toISOString(),
  }
}
export async function editLog(
  db: StudyDB,
  date: string,
  edit: (l: Log) => void,
) {
  const table = db.records('dailyLogs')
  return db.transaction('rw', table, async () => {
    const row = (await table.get(date)) ?? blank(date)
    edit(row)
    row.updatedAt = new Date().toISOString()
    await table.put(entitySchemas.dailyLogs.parse(row))
    return row
  })
}
export async function settle(
  db: StudyDB,
  t: Timer,
  now: number,
  abort = false,
) {
  const sessions = db.records('timerSessions')
  return db.transaction('rw', sessions, db.records('dailyLogs'), async () => {
    if (await sessions.get(t.id)) return
    const { elapsed, used } = readTimer(t, now)
    const endedAt = new Date(now).toISOString()
    await sessions.add(
      entitySchemas.timerSessions.parse({
        id: t.id,
        date: t.date,
        mode: t.mode,
        subject: t.mode.startsWith('joint') ? 'multi' : t.segments[0].subject,
        startedAt: new Date(t.created).toISOString(),
        endedAt,
        updatedAt: endedAt,
        durationMinutes: elapsed / 60000,
        segmentsCompleted: t.segments
          .filter((s, i) => s.ms && used[i] === s.ms)
          .map((s) => s.name),
        status: abort ? 'aborted' : 'completed',
      }),
    )
    if (!abort)
      await editLog(db, t.date, (l) =>
        t.segments.forEach(
          (s, i) => (l.actualMinutes[s.subject] += used[i] / 60000),
        ),
      )
  })
}
