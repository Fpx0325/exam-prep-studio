import { it, expect } from 'vitest'
import { presets } from '../editions/opensource'
import {
  buildSchedule,
  subjects,
  fallbackMinutes,
  summarize,
  validateExamConfig,
} from './scheduleEngine'
const config = {
  ...presets[0],
  reviewEndDate: '2030-01-05',
  kaoyanDay1Date: '2030-01-06',
  planProfile: {
    ...presets[0].planProfile,
    startDate: '2029-12-28',
    endDate: '2030-01-07',
    taperDays: 2,
    examMilestones: [{ id: 'a', title: '加试', date: '2030-01-02' }],
  },
}
it.each([2, 3, 5])('%i 科跨年、考日、周末与收官', (n) => {
  const c = structuredClone(config)
  subjects.forEach((s, i) =>
    Object.assign(c.planProfile.subjects[s], {
      enabled: i < n,
      weekdayMinutes: 40,
      weekendMinutes: 60,
      taperMinutes: 20,
    }),
  )
  const a = buildSchedule(c)
  expect(a.days.map((d) => d.total)).toEqual(
    [40, 60, 60, 40, 40, 0, 20, 20, 15, 0, 0].map((v) => v * n),
  )
  expect(a.monthly.map((m) => m.monthKey)).toEqual(['2029-12', '2030-01'])
  expect(a.weekly).toHaveLength(2)
  expect(a.yearly.reduce((v, x) => v + x.total, 0)).toBe(a.annual.total)
  expect(summarize([fallbackMinutes(a.days[1])]).total).toBe(60)
  expect(fallbackMinutes(a.days[1]).math).toBe(60 / n)
  expect(summarize([fallbackMinutes(a.days[5])]).total).toBe(0)
})
it('拒绝超长、非法日期、负数和全关', () => {
  for (const endDate of ['2033-01-01', '2030-02-30', '2030-01-01'])
    expect(() =>
      buildSchedule({
        ...config,
        planProfile: { ...config.planProfile, endDate },
      }),
    ).toThrow()
  const c = structuredClone(config)
  subjects.forEach((s) => (c.planProfile.subjects[s].enabled = false))
  expect(validateExamConfig(c).status).toBe('warning')
  Object.assign(c.planProfile.subjects.math, {
    enabled: true,
    weekdayMinutes: -1,
  })
  expect(() => buildSchedule(c)).toThrow()
})
it('731 天上限包含闰日，第 105 周允许合并自定义内容', () => {
  const c = structuredClone(config)
  const p = {
    ...c.planProfile,
    startDate: '2028-01-01',
    endDate: '2029-12-31',
    customWeeks: [
      {
        weekNumber: 105,
        start: '2029-12-29',
        end: '2029-12-31',
        tasks: { math: '回顾', cs408: '', eng1: '', lang: '', politics: '' },
        summary: '总结',
      },
    ],
  }
  const s = buildSchedule({ ...c, reviewEndDate: p.endDate, planProfile: p })
  expect(s.days).toHaveLength(731)
  expect(s.days[59].date).toBe('2028-02-29')
  expect(s.weekly[104].tasks?.math).toBe('回顾')
  expect(s.days.at(-1)?.focus).toBe('总结')
  expect(s.monthly.reduce((n, r) => n + r.total, 0)).toBe(s.annual.total)
  expect(() =>
    buildSchedule({ ...c, planProfile: { ...p, endDate: '2030-01-01' } }),
  ).toThrow(/731/)
})
it('保底按最大余数分配，低负荷日不增量', () => {
  expect(
    fallbackMinutes(
      { math: 90, cs408: 25, eng1: 0, politics: 0, lang: 0 },
      true,
    ),
  ).toEqual({ math: 47, cs408: 13, eng1: 0, politics: 0, lang: 0 })
  expect(
    fallbackMinutes({ math: 10, cs408: 0, eng1: 0, politics: 0, lang: 0 }, true)
      .math,
  ).toBe(10)
})
it('每个通用预设都能独立排程', () => {
  expect(presets).toHaveLength(4)
  for (const preset of presets)
    expect(buildSchedule(preset).days.at(-1)?.total).toBe(0)
})
