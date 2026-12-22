import {
  buildSchedule,
  hours,
  fallbackMinutes,
  subjects,
  type DayPlan,
} from './domain/scheduleEngine'
import type { Entities, ExamConfig } from './types/schema'
import type { Log } from './domain/stallDetector'
import { createContext, useContext } from 'react'
import { defaults, legacy } from '@edition'
import type { PlanProfile } from './types/schema'
export function viewPlan(profile: PlanProfile, week = 1, weekCount = 53) {
  const enabled = subjects.filter((k) => profile.subjects[k].enabled)
  const names = Object.fromEntries(
    subjects.map((k) => [k, profile.subjects[k].label]),
  ) as Record<(typeof subjects)[number], string>
  return {
    profile,
    modules: profile.modules,
    enabled,
    names,
    week,
    weekCount,
    custom: profile.mode === 'custom',
  }
}
export const PlanContext = createContext(viewPlan(defaults.planProfile))
export const usePlan = () => useContext(PlanContext)
export const fmt = (m: number) => hours(m).toFixed(1)
export const pad = (n: number) => String(n).padStart(2, '0')
export function quota(d: DayPlan, l?: Log) {
  return l?.isFallbackMode ? fallbackMinutes(d) : d
}
export type Model = {
  config: ExamConfig
  schedule: ReturnType<typeof buildSchedule>
  logs: Record<string, Log>
  reviews: Record<number, Entities['weeklyReviews']>
  go: (date: string) => void
  fail: (err: unknown) => void
}
export function localDay() {
  const d = new Date()
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}
export function home(p = defaults.planProfile) {
  const date = localDay()
  return date >= p.startDate && date <= p.endDate
    ? date
    : p.mode === 'custom'
      ? p.startDate
      : (legacy?.demoDate ?? p.startDate)
}
export function label(d: DayPlan, c: ExamConfig) {
  if (d.custom) return d.phase
  if (d.date === c.ieltsDate) return '雅思考试日'
  if (c.cet6Mode === 'continue' && d.date === c.cet6Date) return '六级考试日'
  return d.phase
}
export function amount(n: number) {
  return Number(n.toFixed(2))
}
