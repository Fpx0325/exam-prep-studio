import { defaults, legacy } from '@edition'
import { slots as subjects } from '../editions/types'
import {
  entitySchemas,
  planProfileSchema,
  type PlanProfile,
  type ExamConfig,
} from '../types/schema'
export { subjects }
export type Cet6Mode = ExamConfig['cet6Mode']
export type ExamScheduleConfig = Omit<
  ExamConfig,
  'preferences' | 'targets' | 'updatedAt' | 'allowOutOfRangeOverride'
> & { allowOutOfRangeOverride?: boolean }
export const defaultConfig: ExamScheduleConfig = defaults
const epoch = (d: string) => Date.parse(d + 'T00:00:00Z') / 86400000
export const addDays = (d: string, n: number) =>
  new Date((epoch(d) + n) * 86400000).toISOString().slice(0, 10)
export const diffDays = (a: string, b: string) => epoch(a) - epoch(b)
export const weekday = (d: string) => ((((epoch(d) + 3) % 7) + 7) % 7) + 1
export const weekIndex = (d: string, start?: string) =>
  start ? Math.floor(diffDays(d, start) / 7) + 1 : (legacy?.weekIndex(d) ?? 1)
export const hours = (m: number | string) => Number((Number(m) / 60).toFixed(1))
export type Minutes = Record<(typeof subjects)[number], number>
const zero = () => ({ math: 0, cs408: 0, lang: 0, eng1: 0, politics: 0 })
const total = (m: Minutes) => subjects.reduce((n, k) => n + m[k], 0)
export function summarize(days: Minutes[]) {
  const m = zero()
  for (const d of days) for (const k of subjects) m[k] += d[k]
  return { ...m, total: total(m) }
}
type Stats = ReturnType<typeof summarize>
export type DayPlan = Minutes & {
  date: string
  month: number
  weekNumber: number
  weekday: number
  phase: string
  focus: string
  total: number
  actionGuide: string
  englishPart1: string
  englishPart2: string
  englishTaskCode: string
  custom?: boolean
}
type Week = NonNullable<PlanProfile['customWeeks']>[number]
export function weeksFor(p: PlanProfile): Week[] {
  const length = diffDays(p.endDate, p.startDate) + 1
  if (!Number.isInteger(length) || length < 1 || length > 731)
    throw Error('计划须为 1 至 731 天')
  return Array.from(
    { length: Math.ceil(length / 7) },
    (_, i) =>
      p.customWeeks?.find((w) => w.weekNumber === i + 1) ?? {
        weekNumber: i + 1,
        start: addDays(p.startDate, 7 * i),
        end: addDays(p.startDate, Math.min(length - 1, 7 * i + 6)),
        tasks: { math: '', cs408: '', lang: '', eng1: '', politics: '' },
        summary: '',
      },
  )
}
export function fallbackMinutes(
  m: Minutes,
  custom = 'custom' in m && m.custom === true,
) {
  if (!custom && legacy) return legacy.fallbackMinutes(m)
  const sum = total(m),
    out = zero()
  if (!sum) return out
  // Largest remainders preserve the cap without assigning minutes to disabled slots.
  const cap = Math.min(sum, 60)
  for (const k of subjects) out[k] = Math.floor((m[k] * cap) / sum)
  const rank = [...subjects].sort(
    (a, b) => ((m[b] * cap) % sum) - ((m[a] * cap) % sum),
  )
  for (const k of rank.slice(0, cap - total(out))) out[k]++
  return out
}
// Keep imported backups intact. An edition without the private tables projects
// legacy dates onto the generic slots for display and subsequent editing.
export function profileFor(c: ExamScheduleConfig): PlanProfile {
  if (c.planProfile?.mode === 'custom') return c.planProfile
  if (legacy) return { ...defaults.planProfile, ...c.planProfile }
  const year = c.reviewEndDate.slice(0, 4)
  return {
    ...defaults.planProfile,
    startDate: year + '-01-01',
    endDate: year + '-12-31',
    examMilestones: [
      { id: 'language', title: '语言考试', date: c.ieltsDate },
      ...(c.cet6Mode === 'continue'
        ? [{ id: 'second', title: '第二场考试', date: c.cet6Date }]
        : []),
    ],
  }
}
const dates = entitySchemas.examConfig.pick({
  ieltsDate: true,
  cet6Date: true,
  kaoyanDay1Date: true,
  reviewEndDate: true,
  cet6Mode: true,
})
export function validateExamConfig(c: ExamScheduleConfig) {
  if (legacy && (!c.planProfile || c.planProfile.mode === 'personal_2027'))
    return legacy.validateExamConfig(c)
  const issues: string[] = []
  if (
    c.planProfile &&
    !['personal_2027', 'custom'].includes(c.planProfile.mode)
  )
    issues.push('未知方案模式')
  if (!dates.safeParse(c).success) issues.push('请检查考试日期和考试模式')
  else {
    const parsed = planProfileSchema.safeParse(profileFor(c))
    if (!parsed.success)
      for (const e of parsed.error.issues)
        issues.push(e.path.join('.') + ' 请检查日期、名称或数值：' + e.message)
    else if (
      c.reviewEndDate < parsed.data.startDate ||
      c.reviewEndDate > parsed.data.endDate
    )
      issues.push('收官日须在计划区间内')
  }
  return issues.length
    ? { status: 'warning' as const, issues }
    : { status: 'ok' as const, message: '可排计划' }
}
export function buildSchedule(c: ExamScheduleConfig = defaultConfig) {
  const result = validateExamConfig(c)
  if (result.status === 'warning') throw RangeError(result.issues.join('，'))
  const p = profileFor(c)
  const original =
    p.mode === 'personal_2027' && legacy ? legacy.buildSchedule(c) : undefined
  const weeks: Week[] = original && legacy
    ? legacy.weeks.map((w) => ({
        ...w,
        tasks: {
          math: w.math,
          cs408: w.cs408,
          lang: w.english,
          eng1: w.english,
          politics: w.politics,
        },
        summary: '',
      }))
    : weeksFor(p)
  const days: DayPlan[] =
    original?.days ??
    Array.from({ length: diffDays(p.endDate, p.startDate) + 1 }, (_, i) => {
      const date = addDays(p.startDate, i),
        wd = weekday(date),
        weekNumber = weekIndex(date, p.startDate),
        w = weeks[weekNumber - 1]
      const exam =
        date === c.kaoyanDay1Date ||
        p.examMilestones.some((e) => e.date === date)
      const left = diffDays(c.reviewEndDate, date)
      const phase = exam
        ? '考试日'
        : left < 0
          ? '自由调整'
          : !left
            ? '收官封箱'
            : left <= (p.taperDays ?? 6)
              ? '考前减量保温'
              : wd >= 6
                ? '周末训练'
                : '平日训练'
      const m = zero()
      for (const k of subjects) {
        const s = p.subjects[k]
        if (!exam && left >= 0 && s.enabled)
          m[k] = !left
            ? Math.min(15, s.taperMinutes)
            : left <= (p.taperDays ?? 6)
              ? s.taperMinutes
              : wd >= 6
                ? s.weekendMinutes
                : s.weekdayMinutes
      }
      return {
        ...m,
        total: total(m),
        custom: true,
        date,
        month: +date.slice(5, 7),
        weekNumber,
        weekday: wd,
        phase,
        focus: w.summary || phase,
        actionGuide:
          exam || left < 0
            ? '今日无必修配额。'
            : !left
              ? '轻量回顾，检查证件和路线。'
              : w.summary || '按分科配额完成练习，记录错因。',
        englishPart1: '',
        englishPart2: '',
        englishTaskCode: '',
      }
    })
  const monthKeys = [...new Set(days.map((d) => d.date.slice(0, 7)))]
  const months = monthKeys.map((monthKey, i) => ({
    monthKey,
    start: days.find((d) => d.date.startsWith(monthKey))!.date,
    ...(original && legacy
      ? legacy.months[i]
      : (p.customMonths?.find((m) => m.monthKey === monthKey) ?? {
          focus: '按周推进',
          check: '核对报名与复习进度',
        })),
  }))
  const monthly: (Stats & { monthKey?: string })[] =
    original?.monthly ??
    monthKeys.map((monthKey) => ({
      monthKey,
      ...summarize(days.filter((d) => d.date.startsWith(monthKey))),
    }))
  const weekly: (Stats & Partial<Week>)[] =
    original?.weekly ??
    weeks.map((w) => ({
      ...w,
      ...summarize(days.filter((d) => d.weekNumber === w.weekNumber)),
    }))
  const yearly = [...new Set(days.map((d) => d.date.slice(0, 4)))].map(
    (year) => ({
      year,
      ...summarize(days.filter((d) => d.date.startsWith(year))),
    }),
  )
  return {
    days,
    monthly,
    weekly,
    annual: original?.annual ?? summarize(days),
    yearly,
    months,
    weeks,
  }
}
