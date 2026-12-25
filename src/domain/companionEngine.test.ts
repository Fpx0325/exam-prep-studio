import { describe, expect, it } from 'vitest'
import {
  COMPANION_TEMPLATES,
  ROUTINE_TOAST_COOLDOWN_MS,
  drawFromShuffleBag,
  evaluateMilestones,
  initialCompanionState,
} from './companionEngine'
import { emptyMinutes } from './rescheduleEngine'
import type { Log } from './stallDetector'

function makeActiveLog(date: string, mins = 120): Log {
  return {
    date,
    isFallbackMode: false,
    actualMinutes: emptyMinutes(mins, 0, 0, 0, 0),
    completedSubjects: {
      math: true,
      cs408: false,
      lang: false,
      eng1: false,
      politics: false,
    },
    dailyNote: '',
    updatedAt: `${date}T00:00:00.000Z`,
  }
}

describe('V2 companionEngine (zero-negativity, shuffle bag, throttle, milestones)', () => {
  it('contains zero banned negative/guilt terms across all templates', () => {
    const banned = [
      '来不及',
      '太差',
      '又断签',
      '别人已经',
      '警告',
      '惩罚',
      '完蛋',
      '羞耻',
    ]
    for (const pool of Object.values(COMPANION_TEMPLATES)) {
      for (const line of pool) {
        for (const word of banned) {
          expect(line.includes(word)).toBe(false)
        }
      }
    }
  })

  it('shuffle bag draws all items without repeat and avoids back-to-back boundary collision', () => {
    let st = initialCompanionState()
    const total = COMPANION_TEMPLATES.methodTip.length
    const seen = new Set<string>()
    let last = ''
    let seed = 17
    const rng = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }
    for (let i = 0; i < total; i++) {
      const r = drawFromShuffleBag(st, 'methodTip', { rng, force: true })
      expect(r.message).toBeTruthy()
      expect(seen.has(r.message!)).toBe(false)
      seen.add(r.message!)
      last = r.message!
      st = r.nextState
    }
    const nextCycle = drawFromShuffleBag(st, 'methodTip', { rng, force: true })
    expect(nextCycle.message).not.toBe(last)
  })

  it('throttles routine checkIn toasts and honors minimal/muted modes', () => {
    const t0 = 1_000_000
    const d1 = drawFromShuffleBag(initialCompanionState(), 'checkIn', {
      slots: { subject: '数学', minutes: '15', todayPct: '20' },
      nowMs: t0,
    })
    expect(d1.message).toBeTruthy()
    const d2 = drawFromShuffleBag(d1.nextState, 'checkIn', {
      slots: { subject: '数学', minutes: '15', todayPct: '30' },
      nowMs: t0 + 5 * 60 * 1000,
    })
    expect(d2.message).toBeNull()
    const d3 = drawFromShuffleBag(d2.nextState, 'checkIn', {
      slots: { subject: '数学', minutes: '15', todayPct: '40' },
      nowMs: t0 + ROUTINE_TOAST_COOLDOWN_MS + 1,
    })
    expect(d3.message).toBeTruthy()
    const muted = drawFromShuffleBag(
      { ...initialCompanionState(), mode: 'muted' },
      'fallback',
    )
    expect(muted.message).toBeNull()
  })

  it('unlocks Ex-Libris milestones once and returns single top highlight', () => {
    const logs = {
      '2027-01-01': makeActiveLog('2027-01-01', 150),
      '2027-01-02': makeActiveLog('2027-01-02', 150),
      '2027-01-03': makeActiveLog('2027-01-03', 150),
    }
    const r1 = evaluateMilestones(initialCompanionState(), {
      logs,
      todayDate: '2027-01-03',
      todayPlannedMinutes: 150,
      todayActualMinutes: 150,
      rescheduledNow: true,
    })
    expect(r1.newlyUnlocked.length).toBeGreaterThanOrEqual(4)
    expect(r1.highlight?.id).toBe('streak_3')
    const r2 = evaluateMilestones(r1.nextState, {
      logs,
      todayDate: '2027-01-03',
      todayPlannedMinutes: 150,
      todayActualMinutes: 150,
      rescheduledNow: true,
    })
    expect(r2.newlyUnlocked.length).toBe(0)
    expect(r2.highlight).toBeNull()
  })
})
