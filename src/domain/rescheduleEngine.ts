import {
  addDays,
  buildSchedule,
  diffDays,
  hours,
  subjects,
  summarize,
  type DayPlan,
} from './scheduleEngine'
import type { ExamConfig } from '../types/schema'
import type { Log } from './stallDetector'

export type Schedule = ReturnType<typeof buildSchedule>
export type RescheduleConfig = Pick<
  ExamConfig,
  | 'ieltsDate'
  | 'cet6Date'
  | 'cet6Mode'
  | 'reviewEndDate'
  | 'kaoyanDay1Date'
  | 'allowOutOfRangeOverride'
  | 'planProfile'
>

export function emptyMinutes(
  math = 0,
  cs408 = 0,
  lang = 0,
  eng1 = 0,
  politics = 0,
) {
  return { math, cs408, lang, eng1, politics }
}

export const MAX_DAILY_MINUTES = 480
export const MAX_DAILY_SHIFT_MINUTES = 45
export const MAX_SUBJECT_SHIFT_MINUTES = 30
export const PROGRESS_TRIGGER_MINUTES = 120 // 0.5 个标准 4h 学习日

export type ScheduleEventKind =
  | 'returnToday'
  | 'stepDay'
  | 'browseDate'
  | 'setPlanStartDate'
  | 'examConfigChanged'
  | 'progressLogged'
  | 'toggleAutoSync'

export interface RescheduleAnchor {
  planStartDate: string // '' 表示沿用方案默认首日
  autoSyncProgress: boolean
  lastInputHash: string
  lastReason: string
  lastUpdatedAt: string
}

export interface ScheduleDecision {
  shouldReschedule: boolean
  rejected: boolean
  nextViewDate: string
  nextAnchor: RescheduleAnchor
  gateTriggered: string
  reason: string
}

export interface AdaptiveDayPlan extends DayPlan {
  rebalanced?: boolean
  rebalanceNote?: string
  isPreStart?: boolean
}

export interface AdaptiveScheduleResult {
  schedule: Omit<Schedule, 'days'> & { days: AdaptiveDayPlan[] }
  effectiveStartDate: string
  shiftedDaysCount: number
  progressDeltaMinutes: number
  summary: string
}

export function initialAnchor(startDate = ''): RescheduleAnchor {
  return {
    planStartDate: startDate,
    autoSyncProgress: true,
    lastInputHash: '',
    lastReason: '',
    lastUpdatedAt: '',
  }
}

export function loadAnchor(storageKey: string): RescheduleAnchor {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return initialAnchor()
    const j = JSON.parse(raw) as Partial<RescheduleAnchor>
    return {
      planStartDate:
        typeof j.planStartDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(j.planStartDate)
          ? j.planStartDate
          : '',
      autoSyncProgress: j.autoSyncProgress !== false,
      lastInputHash: typeof j.lastInputHash === 'string' ? j.lastInputHash : '',
      lastReason: typeof j.lastReason === 'string' ? j.lastReason : '',
      lastUpdatedAt: typeof j.lastUpdatedAt === 'string' ? j.lastUpdatedAt : '',
    }
  } catch {
    return initialAnchor()
  }
}

export function saveAnchor(storageKey: string, anchor: RescheduleAnchor) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(anchor))
  } catch {
    // ignore storage quota errors
  }
}

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193)
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b)
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

export function actualMinutesTotal(log?: Log): number {
  if (!log) return 0
  return subjects.reduce((sum, k) => sum + (log.actualMinutes[k] || 0), 0)
}

export function clampDateToSchedule(candidate: string, schedule: Schedule): string {
  if (!schedule.days.length) return candidate
  const first = schedule.days[0].date
  const idx = Math.max(
    0,
    Math.min(schedule.days.length - 1, diffDays(candidate, first)),
  )
  return schedule.days[idx].date
}

export function computeScheduleInputHash(params: {
  planStartDate: string
  autoSyncProgress: boolean
  config: RescheduleConfig
  logs: Record<string, Log>
  todayDate: string
}): string {
  const loggedTotals = emptyMinutes()
  let loggedDays = 0
  const dates = Object.keys(params.logs).sort()
  for (const d of dates) {
    if (params.planStartDate && d < params.planStartDate) continue
    if (d > params.todayDate) continue
    const l = params.logs[d]
    const sum = actualMinutesTotal(l)
    const done = subjects.some((k) => l.completedSubjects[k])
    if (sum > 0 || done) {
      loggedDays++
      for (const k of subjects) {
        loggedTotals[k] += Math.round(l.actualMinutes[k] || 0)
      }
    }
  }
  return fnv1aHex(
    JSON.stringify({
      start: params.planStartDate,
      auto: params.autoSyncProgress,
      today: params.todayDate,
      ielts: params.config.ieltsDate,
      cet6: params.config.cet6Date,
      cet6Mode: params.config.cet6Mode,
      reviewEnd: params.config.reviewEndDate,
      kaoyan: params.config.kaoyanDay1Date,
      override: params.config.allowOutOfRangeOverride,
      loggedDays,
      loggedTotals,
    }),
  )
}

function round5(v: number): number {
  return Math.round(v / 5) * 5
}

export function applyAdaptiveReschedule(
  base: Schedule,
  config: RescheduleConfig,
  anchor: RescheduleAnchor,
  logs: Record<string, Log>,
  todayDate: string,
): AdaptiveScheduleResult {
  if (!base.days.length) {
    return {
      schedule: base,
      effectiveStartDate: '',
      shiftedDaysCount: 0,
      progressDeltaMinutes: 0,
      summary: '按既定计划推进',
    }
  }
  const firstDate = base.days[0].date
  const reviewEnd = config.reviewEndDate
  const effectiveStart =
    anchor.planStartDate &&
    anchor.planStartDate >= firstDate &&
    anchor.planStartDate <= reviewEnd
      ? anchor.planStartDate
      : firstDate

  const days: AdaptiveDayPlan[] = base.days.map((d) => ({ ...d }))
  const delayedBacklog = emptyMinutes()
  if (effectiveStart > firstDate) {
    for (const row of days) {
      if (row.date >= effectiveStart) break
      const log = logs[row.date]
      for (const k of subjects) {
        const planned = row[k]
        const actual = log ? Math.round(log.actualMinutes[k] || 0) : 0
        if (planned > actual) delayedBacklog[k] += planned - actual
        row[k] = 0
      }
      row.total = 0
      row.phase = '起点前'
      row.isPreStart = true
      row.actionGuide = `计划起点已调整为 ${effectiveStart}，当日原定任务已平滑顺延至后续复习日。`
    }
  }

  // 统计起点至今日的实学偏差（严格冻结 <= todayDate）
  let hasAnyLog = false
  for (const l of Object.values(logs)) {
    if (l.date < effectiveStart || l.date > todayDate) continue
    if (actualMinutesTotal(l) > 0 || subjects.some((k) => l.completedSubjects[k])) {
      hasAnyLog = true
      break
    }
  }

  const subjectDelta = emptyMinutes()
  let totalDelta = 0
  if (hasAnyLog) {
    for (const row of days) {
      if (row.date < effectiveStart || row.date > todayDate) continue
      if (row.total <= 0) continue
      const log = logs[row.date]
      const act = Math.round(actualMinutesTotal(log))
      if (row.date === todayDate && act === 0) continue
      for (const k of subjects) {
        const a = log ? Math.round(log.actualMinutes[k] || 0) : 0
        subjectDelta[k] += row[k] - a
      }
    }
    totalDelta = subjects.reduce((s, k) => s + subjectDelta[k], 0)
  }

  const delayedSum = subjects.reduce((s, k) => s + delayedBacklog[k], 0)
  const hasDelayedShift = delayedSum > 0
  const hasProgressShift =
    anchor.autoSyncProgress &&
    hasAnyLog &&
    Math.abs(totalDelta) >= PROGRESS_TRIGGER_MINUTES

  if (!hasDelayedShift && !hasProgressShift) {
    return {
      schedule: base,
      effectiveStartDate: effectiveStart,
      shiftedDaysCount: 0,
      progressDeltaMinutes: totalDelta,
      summary: '节奏平稳，按原定计划稳步推进',
    }
  }

  const totalShift = emptyMinutes()
  for (const k of subjects) {
    let delta = 0
    if (hasDelayedShift) delta += Math.round(delayedBacklog[k] * 0.5)
    if (hasProgressShift) {
      const sub = subjectDelta[k]
      delta += sub > 0 ? Math.round(sub * 0.6) : Math.round(sub * 0.5)
    }
    totalShift[k] = delta
  }

  const taperStart = addDays(reviewEnd, -(config.planProfile?.taperDays ?? 6))
  const floorDate =
    effectiveStart > todayDate ? addDays(effectiveStart, -1) : todayDate
  const candidates: number[] = []
  for (let i = 0; i < days.length; i++) {
    const row = days[i]
    if (row.date <= floorDate || row.date >= taperStart || row.total <= 0) continue
    candidates.push(i)
  }

  const windowLen = hasDelayedShift
    ? Math.min(21, candidates.length)
    : Math.min(14, candidates.length)
  const targets = candidates.slice(0, windowLen)
  let shiftedDaysCount = 0

  if (targets.length && subjects.some((k) => Math.abs(totalShift[k]) >= 5)) {
    const remaining = { ...totalShift }
    for (let pos = 0; pos < targets.length; pos++) {
      const row = days[targets[pos]]
      const leftDays = targets.length - pos
      const baseTotal = row.total
      let dayDelta = 0
      let changed = false

      for (const k of subjects) {
        const rem = remaining[k]
        if (Math.abs(rem) < 5) continue
        const baseSub = row[k]
        if (baseSub <= 0) continue
        let step = round5(rem / leftDays)
        if (step === 0) step = rem > 0 ? 5 : -5
        if (step > 0) {
          const allowed = Math.min(
            step,
            MAX_SUBJECT_SHIFT_MINUTES,
            MAX_DAILY_MINUTES - (baseTotal + dayDelta),
            MAX_DAILY_SHIFT_MINUTES - Math.max(0, dayDelta),
            rem,
          )
          const applied = Math.floor(allowed / 5) * 5
          if (applied > 0) {
            row[k] = baseSub + applied
            remaining[k] = rem - applied
            dayDelta += applied
            changed = true
          }
        } else {
          const minFloor = Math.ceil(baseSub * 0.6)
          const maxRelief = Math.max(0, baseSub - minFloor)
          const want = Math.min(-step, maxRelief, -rem)
          const applied = Math.floor(want / 5) * 5
          if (applied > 0) {
            row[k] = baseSub - applied
            remaining[k] = rem + applied
            dayDelta -= applied
            changed = true
          }
        }
      }
      if (changed) {
        row.total = subjects.reduce((s, k) => s + row[k], 0)
        row.rebalanced = true
        row.rebalanceNote =
          dayDelta >= 0
            ? `已按当前进度平滑补齐 +${dayDelta}m（严守防过载上限）`
            : `当前进度领先，当日轻柔减负 ${dayDelta}m`
        shiftedDaysCount++
      }
    }
  }

  // 重新汇总 monthly / weekly / annual 保持月表和总时长精准同步
  const monthGroups = new Map<string, AdaptiveDayPlan[]>()
  const weekGroups = new Map<number, AdaptiveDayPlan[]>()
  for (const row of days) {
    const mk = row.date.slice(0, 7)
    const ml = monthGroups.get(mk) ?? []
    ml.push(row)
    monthGroups.set(mk, ml)
    const wl = weekGroups.get(row.weekNumber) ?? []
    wl.push(row)
    weekGroups.set(row.weekNumber, wl)
  }
  const monthly = base.months.map((m) => ({
    ...summarize(monthGroups.get(m.monthKey) ?? []),
    monthKey: m.monthKey,
  }))
  const weekly = base.weeks.map((w) => ({
    ...summarize(weekGroups.get(w.weekNumber) ?? []),
    weekNumber: w.weekNumber,
  }))
  const annual = summarize(days)

  const summary = hasDelayedShift && shiftedDaysCount > 0
    ? `已按新起点 ${effectiveStart} 更新日程，平滑微调未来 ${shiftedDaysCount} 日`
    : hasProgressShift && shiftedDaysCount > 0
      ? totalDelta > 0
        ? `实学小幅滞后 ${totalDelta}m · 已平滑分摊至未来 ${shiftedDaysCount} 日`
        : `实学领先 ${-totalDelta}m · 未来 ${shiftedDaysCount} 日已轻柔减负`
      : `已同步计划起点 ${effectiveStart}（共 ${hours(annual.total).toFixed(1)}h）`

  return {
    schedule: { ...base, days, monthly, weekly, annual },
    effectiveStartDate: effectiveStart,
    shiftedDaysCount,
    progressDeltaMinutes: totalDelta,
    summary,
  }
}

/**
 * 四闸门动态排程判定器：
 * - 闸门 1：回今日 / 前后翻日 / 仅浏览日期 100% 短路 NO_OP，绝不触发重排；
 * - 闸门 2：显式修改计划起点并校验在 [首日, 收官日] 区间内才重排；
 * - 闸门 3：实学进度偏差 >= 120m（0.5 天）且开启自动同步时重排未来窗口；
 * - 闸门 4：输入指纹未变时短路 NO_OP。
 */
export function evaluateScheduleEvent(params: {
  kind: ScheduleEventKind
  currentViewDate: string
  targetDate: string
  anchor: RescheduleAnchor
  config: RescheduleConfig
  logs: Record<string, Log>
  todayDate: string
  currentSchedule: Schedule
  nowIso?: string
}): ScheduleDecision {
  const {
    kind,
    currentViewDate,
    targetDate,
    anchor,
    config,
    logs,
    todayDate,
    currentSchedule,
  } = params
  const clamped = clampDateToSchedule(targetDate, currentSchedule)
  const stamp = params.nowIso ?? new Date().toISOString()

  if (kind === 'returnToday' || kind === 'stepDay' || kind === 'browseDate') {
    return {
      shouldReschedule: false,
      rejected: false,
      nextViewDate: clamped,
      nextAnchor: anchor,
      gateTriggered: 'G1_BROWSE_NOOP',
      reason:
        kind === 'returnToday'
          ? '已返回今日视角，日程表保持不变'
          : '仅切换浏览日期，日程表保持不变',
    }
  }

  const firstDate = currentSchedule.days[0]?.date ?? config.reviewEndDate
  const reviewEnd = config.reviewEndDate

  if (kind === 'setPlanStartDate') {
    if (targetDate < firstDate || targetDate > reviewEnd) {
      return {
        shouldReschedule: false,
        rejected: true,
        nextViewDate: currentViewDate,
        nextAnchor: anchor,
        gateTriggered: 'G2_INVALID_START',
        reason: `计划起点须在 ${firstDate} 至 ${reviewEnd} 之间`,
      }
    }
    const nextHash = computeScheduleInputHash({
      planStartDate: targetDate,
      autoSyncProgress: anchor.autoSyncProgress,
      config,
      logs,
      todayDate,
    })
    if (
      targetDate === (anchor.planStartDate || firstDate) &&
      nextHash === anchor.lastInputHash
    ) {
      return {
        shouldReschedule: false,
        rejected: false,
        nextViewDate: clamped,
        nextAnchor: anchor,
        gateTriggered: 'G4_HASH_NOOP',
        reason: '计划起点未变化，无需重复重排',
      }
    }
    const reason = `已将计划起点设为 ${targetDate} 并实时更新日程表`
    return {
      shouldReschedule: true,
      rejected: false,
      nextViewDate: targetDate,
      nextAnchor: {
        ...anchor,
        planStartDate: targetDate,
        lastInputHash: nextHash,
        lastReason: reason,
        lastUpdatedAt: stamp,
      },
      gateTriggered: 'G2_START_CHANGED',
      reason,
    }
  }

  if (kind === 'toggleAutoSync' || kind === 'examConfigChanged') {
    const nextAuto =
      kind === 'toggleAutoSync' ? !anchor.autoSyncProgress : anchor.autoSyncProgress
    const nextStart =
      anchor.planStartDate && anchor.planStartDate > reviewEnd
        ? reviewEnd
        : anchor.planStartDate
    const nextHash = computeScheduleInputHash({
      planStartDate: nextStart,
      autoSyncProgress: nextAuto,
      config,
      logs,
      todayDate,
    })
    if (
      nextHash === anchor.lastInputHash &&
      nextAuto === anchor.autoSyncProgress &&
      nextStart === anchor.planStartDate
    ) {
      return {
        shouldReschedule: false,
        rejected: false,
        nextViewDate: currentViewDate,
        nextAnchor: anchor,
        gateTriggered: 'G4_HASH_NOOP',
        reason: '排程参数未变，保持当前日程',
      }
    }
    const reason =
      kind === 'toggleAutoSync'
        ? nextAuto
          ? '已开启按进度实时更新未来日程'
          : '已切换为仅手动改起点更新日程'
        : '考期已更新，日程表已同步重算'
    return {
      shouldReschedule: true,
      rejected: false,
      nextViewDate: currentViewDate,
      nextAnchor: {
        ...anchor,
        planStartDate: nextStart,
        autoSyncProgress: nextAuto,
        lastInputHash: nextHash,
        lastReason: reason,
        lastUpdatedAt: stamp,
      },
      gateTriggered: 'G3_CONFIG_CHANGED',
      reason,
    }
  }

  // progressLogged
  if (!anchor.autoSyncProgress) {
    return {
      shouldReschedule: false,
      rejected: false,
      nextViewDate: currentViewDate,
      nextAnchor: anchor,
      gateTriggered: 'G3_AUTO_SYNC_OFF',
      reason: '已关闭进度自动重排，仅保留本次记录',
    }
  }
  const nextHash = computeScheduleInputHash({
    planStartDate: anchor.planStartDate,
    autoSyncProgress: anchor.autoSyncProgress,
    config,
    logs,
    todayDate,
  })
  if (nextHash === anchor.lastInputHash) {
    return {
      shouldReschedule: false,
      rejected: false,
      nextViewDate: currentViewDate,
      nextAnchor: anchor,
      gateTriggered: 'G4_HASH_NOOP',
      reason: '进度指纹未变，无需重排',
    }
  }
  const preview = applyAdaptiveReschedule(
    currentSchedule,
    config,
    anchor,
    logs,
    todayDate,
  )
  return {
    shouldReschedule: preview.shiftedDaysCount > 0,
    rejected: false,
    nextViewDate: currentViewDate,
    nextAnchor: {
      ...anchor,
      lastInputHash: nextHash,
      lastReason: preview.summary,
      lastUpdatedAt: stamp,
    },
    gateTriggered:
      preview.shiftedDaysCount > 0
        ? 'G3_PROGRESS_REBALANCE'
        : 'G3_DELTA_BELOW_THRESHOLD',
    reason:
      preview.shiftedDaysCount > 0
        ? preview.summary
        : '进度偏差不足 0.5 天，维持原日程节奏',
  }
}
