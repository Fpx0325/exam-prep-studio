import type { Entities } from '../types/schema'
import { diffDays, summarize, type DayPlan } from './scheduleEngine'
export type Log = Entities['dailyLogs']
export const checked = (log?: Log) =>
  !!log &&
  (summarize([log.actualMinutes]).total > 0 ||
    Object.values(log.completedSubjects).some(Boolean))
export function detectStall(
  days: DayPlan[],
  logs: Record<string, Log>,
  date: string,
  threshold = 0.65,
) {
  const valid = days.filter((d) => d.total > 0 && d.date <= date)
  const recorded = valid.filter((d) => checked(logs[d.date]))
  const window = valid.filter((d) => diffDays(date, d.date) < 14)
  const planned = summarize(window).total
  const actual = summarize(
    window.flatMap((d) => (logs[d.date] ? [logs[d.date].actualMinutes] : [])),
  ).total
  const mature =
    recorded.length > 0 &&
    (new Set(recorded.map((d) => d.weekNumber)).size >= 2 ||
      diffDays(date, recorded[0].date) >= 14)
  return {
    planned,
    actual,
    warn:
      mature &&
      planned > 0 &&
      actual / planned < threshold &&
      window.at(-1)?.date === date,
  }
}
