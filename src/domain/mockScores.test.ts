import { it, expect } from 'vitest'
import {
  kaoyanTotal,
  rawToIeltsBand,
  ieltsOverall,
  summarizeRecentMocks,
} from './mockScores'
const t = { math: 115, cs408: 110, eng1: 60, politics: 65, total: 350 }
it('requires legal scores including zero', () => {
  for (const n of [null, undefined, NaN, 151, -1])
    expect(kaoyanTotal(n, 0, 0, 0)).toBeNull()
  expect(kaoyanTotal(150, 150, 100, 100)).toBe(500)
  expect(kaoyanTotal(0, 0, 0, 0)).toBe(0)
})
it('maps all raw marks monotonically', () => {
  for (const k of ['listening', 'reading'] as const) {
    const values = Array.from({ length: 41 }, (_, i) => rawToIeltsBand(i, k))
    expect(values.every(Number.isFinite)).toBe(true)
    expect(values).toEqual([...values].sort((a, b) => Number(a) - Number(b)))
    expect(values[30]).toBe(7)
    expect(values[40]).toBe(9)
    expect(rawToIeltsBand(2.5, k)).toBeNull()
  }
})
it('rounds quarter bands up', () => {
  expect(ieltsOverall(7, 7, 7, 8)).toBe(7.5)
  expect(ieltsOverall(7, 7, 8, 9)).toBe(8)
  expect(ieltsOverall(7, 7, 8, undefined)).toBeNull()
})
it('prefers joint exams then fills remaining slots by date', () => {
  const rows = [1, 2, 3, 4, 5].map((i) => ({
    date: '2027-01-0' + i,
    isJointMock: i < 3,
    mathScore: i,
    cs408Score: 80,
    eng1Score: 60,
    politicsScore: 65,
    totalScore: 205 + i,
  }))
  const s = summarizeRecentMocks(
    [...rows, { ...rows[4], totalScore: null, isJointMock: true }],
    t,
  )
  expect(s?.means.math).toBeCloseTo(8 / 3)
  expect(s?.gap).toBeCloseTo(145 - 8 / 3)
  expect(s?.weak).toEqual(['math', 'cs408'])
  expect(summarizeRecentMocks([], t)).toBeNull()
})
