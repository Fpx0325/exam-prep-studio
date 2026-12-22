import type { Entities, ExamConfig } from '../types/schema'
type Score = number | null | undefined
function sum(scores: Score[], limits: number[]) {
  return scores.every(
    (n, i) => typeof n === 'number' && n >= 0 && n <= limits[i],
  )
    ? (scores as number[]).reduce((a, b) => a + b, 0)
    : null
}
export const kaoyanTotal = (a: Score, b: Score, c: Score, d: Score) =>
  sum([a, b, c, d], [150, 150, 100, 100])
export function ieltsOverall(l: Score, r: Score, w: Score, s: Score) {
  const total = sum([l, r, w, s], [9, 9, 9, 9])
  return total === null ? null : Math.round(total / 2) / 2
}
// Practice estimates, lower bounds by half band starting at 2.5.
const thresholds = {
  listening: [4, 6, 8, 10, 13, 16, 18, 23, 26, 30, 32, 35, 37, 39],
  reading: [3, 5, 7, 10, 13, 15, 19, 23, 27, 30, 33, 35, 37, 39],
}
export function rawToIeltsBand(raw: number, skill: keyof typeof thresholds) {
  if (!Number.isInteger(raw) || raw < 0 || raw > 40) return null
  if (raw < 3) return raw
  return 2 + thresholds[skill].filter((n) => raw >= n).length / 2
}
export const subjects = ['math', 'cs408', 'eng1', 'politics'] as const
type Row = Pick<
  Entities['mockKaoyan'],
  'date' | 'isJointMock' | 'totalScore' | `${(typeof subjects)[number]}Score`
>
export function summarizeRecentMocks(
  records: Row[],
  targets: ExamConfig['targets']['kaoyan'],
) {
  const selected = records
    .filter(
      (r) =>
        r.totalScore != null &&
        kaoyanTotal(r.mathScore, r.cs408Score, r.eng1Score, r.politicsScore) !=
          null,
    )
    .sort(
      (a, b) =>
        Number(b.isJointMock) - Number(a.isJointMock) ||
        b.date.localeCompare(a.date),
    )
    .slice(0, 3)
  if (!selected.length) return null
  const avg = (key: 'totalScore' | `${(typeof subjects)[number]}Score`) =>
    selected.reduce((s, r) => s + r[key]!, 0) / selected.length
  const means = {
    math: avg('mathScore'),
    cs408: avg('cs408Score'),
    eng1: avg('eng1Score'),
    politics: avg('politicsScore'),
  }
  const total = avg('totalScore')
  return {
    count: selected.length,
    joint: selected.filter((r) => r.isJointMock).length,
    means,
    total,
    gap: targets.total - total,
    weak: [...subjects]
      .sort((a, b) => targets[b] - means[b] - (targets[a] - means[a]))
      .slice(0, 2),
  }
}
