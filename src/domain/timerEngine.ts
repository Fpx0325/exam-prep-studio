import type { Entities } from '../types/schema'
import type { Minutes } from './scheduleEngine'
export type Subject = keyof Minutes
export type Mode = Entities['timerSessions']['mode']
export const modes = {
  daily: '日常分科',
  ielts_160: '雅思机考 · 160 分',
  cet6_130: '六级笔试 · 130 分',
  kaoyan_180: '考研单科 · 180 分',
  joint_day1: '四科联考 · 第一天',
  joint_day2: '四科联考 · 第二天',
}
function segment(name: string, subject: Subject, minutes: number) {
  return { name, subject, ms: minutes * 60000 }
}
export function stages(mode: Mode, s: Subject, minutes = 0) {
  switch (mode) {
    case 'daily':
      return [segment(minutes ? '倒计时' : '正计时', s, minutes)]
    case 'ielts_160':
      return ['听力', '阅读', '小作文', '大作文', '机动余量'].map((name, i) =>
        segment(name, 'lang', [30, 60, 20, 40, 10][i]),
      )
    case 'cet6_130':
      return ['写作', '听力', '阅读', '翻译'].map((name, i) =>
        segment(name, 'lang', [30, 30, 40, 30][i]),
      )
    case 'kaoyan_180':
      return [1, 2, 3].map((i) => segment('第 ' + i + ' 段', s, 60))
    case 'joint_day1':
      return [segment('政治', 'politics', 180), segment('英语一', 'eng1', 180)]
    case 'joint_day2':
      return [
        segment('数学一', 'math', 180),
        segment('计算机 408', 'cs408', 180),
      ]
  }
}
export function startTimer(
  date: string,
  mode: Mode,
  s: Subject,
  minutes: number,
  now: number,
) {
  return {
    id: crypto.randomUUID(),
    date,
    mode,
    segments: stages(mode, s, minutes),
    created: now,
    startedAtMs: now as number | null,
    elapsedBeforePauseMs: 0,
    countUp: mode === 'daily' && !minutes,
  }
}
export type Timer = ReturnType<typeof startTimer>
export function readTimer(t: Timer, now: number) {
  const raw =
    t.elapsedBeforePauseMs +
    (t.startedAtMs === null ? 0 : Math.max(0, now - t.startedAtMs))
  const total = t.segments.reduce((n, s) => n + s.ms, 0)
  const elapsed = t.countUp ? raw : Math.min(raw, total)
  let left = elapsed
  const used = t.segments.map((s) => {
    const ms = t.countUp ? left : Math.min(left, s.ms)
    left -= ms
    return ms
  })
  const index = t.countUp ? 0 : used.findIndex((ms, i) => ms < t.segments[i].ms)
  return {
    elapsed,
    used,
    index,
    finished: index < 0,
    display: t.countUp ? elapsed : total - elapsed,
    remaining: index < 0 ? 0 : t.segments[index].ms - used[index],
  }
}
export function pause(t: Timer, now: number) {
  return {
    ...t,
    elapsedBeforePauseMs: readTimer(t, now).elapsed,
    startedAtMs: null,
  }
}
export function advance(t: Timer, now: number) {
  const { index, used } = readTimer(t, now)
  if (index < 0 || index >= t.segments.length - 1) return t
  return {
    ...t,
    segments: t.segments.map((s, i) =>
      i === index ? { ...s, ms: used[i] } : s,
    ),
  }
}
