import { it, expect } from 'vitest'
import { buildSchedule } from './scheduleEngine'
import { detectStall } from './stallDetector'
import { blank } from '../storage/ledger'
import { isOpen } from '@edition'
import { presets } from '../editions/opensource'
const { days } = buildSchedule(
  isOpen
    ? {
        ...presets[0],
        reviewEndDate: '2031-02-04',
        kaoyanDay1Date: '2031-02-06',
        planProfile: {
          ...presets[0].planProfile,
          startDate: '2031-01-01',
          endDate: '2031-02-09',
          examMilestones: [{ id: 'test', title: '笔试', date: '2031-01-21' }],
        },
      }
    : undefined,
)
function logs(start: number, count: number, rate: number) {
  return Object.fromEntries(
    days.slice(start, start + count).map((d) => {
      const l = blank(d.date)
      l.actualMinutes.math = d.total * rate
      return [d.date, l]
    }),
  )
}
it('does not flag a new learner or notes alone', () => {
  expect(
    detectStall(days, logs(isOpen ? 0 : 3, 5, 0.1), days[isOpen ? 4 : 7].date)
      .warn,
  ).toBe(false)
  expect(detectStall(days, logs(0, 30, 0), days[29].date).warn).toBe(false)
})
it('uses strict threshold and a rolling fortnight', () => {
  for (const rate of [0.5, 0.65, 1])
    expect(detectStall(days, logs(0, 14, rate), days[13].date).warn).toBe(
      rate < 0.65,
    )
  expect(detectStall(days, logs(0, 1, 1), days[14].date).warn).toBe(true)
})
it('excludes exams and free days from both sides', () => {
  for (const date of isOpen
    ? ['2031-01-21', '2031-02-05', '2031-02-06', '2031-02-09']
    : ['2027-05-15', '2027-06-12', '2027-12-16', '2027-12-19', '2027-12-31']) {
    const l = blank(date)
    l.actualMinutes.math = 500
    expect(detectStall(days, { [date]: l }, date)).toMatchObject({
      actual: 0,
      warn: false,
    })
  }
})
