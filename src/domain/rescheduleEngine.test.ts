import { describe, expect, it } from 'vitest'
import { buildSchedule } from './scheduleEngine'
import { defaults } from '@edition'
import {
  MAX_DAILY_MINUTES,
  applyAdaptiveReschedule,
  emptyMinutes,
  evaluateScheduleEvent,
  initialAnchor,
} from './rescheduleEngine'
import type { Log } from './stallDetector'

function makeLog(date: string, minutes: ReturnType<typeof emptyMinutes>): Log {
  return {
    date,
    isFallbackMode: false,
    actualMinutes: minutes,
    completedSubjects: {
      math: false,
      cs408: false,
      lang: false,
      eng1: false,
      politics: false,
    },
    dailyNote: '',
    updatedAt: '2027-01-01T00:00:00.000Z',
  }
}

describe('V2 rescheduleEngine (dual-cursor + 4 gates)', () => {
  it('Gate 1: returnToday / stepDay / browseDate strictly NO_OP and never reschedule', () => {
    const config = defaults
    const schedule = buildSchedule(config)
    const anchor = initialAnchor()
    const target = schedule.days[Math.min(5, schedule.days.length - 1)].date
    for (const kind of ['returnToday', 'stepDay', 'browseDate'] as const) {
      const dec = evaluateScheduleEvent({
        kind,
        currentViewDate: schedule.days[0].date,
        targetDate: target,
        anchor,
        config,
        logs: {},
        todayDate: schedule.days[0].date,
        currentSchedule: schedule,
      })
      expect(dec.shouldReschedule).toBe(false)
      expect(dec.gateTriggered).toBe('G1_BROWSE_NOOP')
      expect(dec.nextViewDate).toBe(target)
      expect(dec.nextAnchor).toBe(anchor)
    }
  })

  it('Gate 2 & 4: setPlanStartDate validates range, smoothly amortizes load and deduplicates by hash', () => {
    const config = defaults
    const schedule = buildSchedule(config)
    const anchor = initialAnchor()
    const bad = evaluateScheduleEvent({
      kind: 'setPlanStartDate',
      currentViewDate: schedule.days[0].date,
      targetDate: '2020-01-01',
      anchor,
      config,
      logs: {},
      todayDate: schedule.days[0].date,
      currentSchedule: schedule,
    })
    expect(bad.rejected).toBe(true)
    expect(bad.shouldReschedule).toBe(false)

    const shiftDate = schedule.days[Math.min(9, schedule.days.length - 1)].date
    const ok = evaluateScheduleEvent({
      kind: 'setPlanStartDate',
      currentViewDate: schedule.days[0].date,
      targetDate: shiftDate,
      anchor,
      config,
      logs: {},
      todayDate: schedule.days[0].date,
      currentSchedule: schedule,
    })
    expect(ok.shouldReschedule).toBe(true)
    expect(ok.gateTriggered).toBe('G2_START_CHANGED')
    expect(ok.nextAnchor.planStartDate).toBe(shiftDate)

    const repeat = evaluateScheduleEvent({
      kind: 'setPlanStartDate',
      currentViewDate: shiftDate,
      targetDate: shiftDate,
      anchor: ok.nextAnchor,
      config,
      logs: {},
      todayDate: schedule.days[0].date,
      currentSchedule: schedule,
    })
    expect(repeat.shouldReschedule).toBe(false)
    expect(repeat.gateTriggered).toBe('G4_HASH_NOOP')

    const adaptive = applyAdaptiveReschedule(
      schedule,
      config,
      ok.nextAnchor,
      {},
      schedule.days[0].date,
    )
    expect(adaptive.schedule.days[0].total).toBe(0)
    expect(adaptive.shiftedDaysCount).toBeGreaterThan(0)
    expect(
      adaptive.schedule.days.every((d) => d.total <= MAX_DAILY_MINUTES),
    ).toBe(true)
  })

  it('Gate 3: real progress backlog >= 120m adjusts future days only and freezes history', () => {
    const config = defaults
    const schedule = buildSchedule(config)
    const d0 = schedule.days[0].date
    const d1 = schedule.days[1].date
    const d2 = schedule.days[2].date
    const logs: Record<string, Log> = {
      [d0]: makeLog(d0, emptyMinutes(15, 0, 0, 0, 0)),
      [d1]: makeLog(d1, emptyMinutes(0, 0, 0, 0, 0)),
    }
    const adaptive = applyAdaptiveReschedule(
      schedule,
      config,
      initialAnchor(d0),
      logs,
      d2,
    )
    expect(adaptive.shiftedDaysCount).toBeGreaterThan(0)
    expect(adaptive.schedule.days[0].rebalanced).toBeUndefined()
    expect(adaptive.schedule.days[1].rebalanced).toBeUndefined()
    expect(adaptive.schedule.days[2].rebalanced).toBeUndefined()
    expect(
      adaptive.schedule.days.slice(3).some((d) => d.rebalanced === true),
    ).toBe(true)
  })
})
