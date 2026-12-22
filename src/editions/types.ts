import type { ExamConfig, PlanProfile } from '../types/schema'
export type Preset = Omit<
  ExamConfig,
  'updatedAt' | 'preferences' | 'planProfile'
> & { planProfile: PlanProfile }
export const slots = ['math', 'cs408', 'lang', 'eng1', 'politics'] as const
export function makeSubjects(
  labels: string[],
  enabled: number[],
  minutes: number[],
  scores: number[],
  targets: number[],
) {
  return Object.fromEntries(
    slots.map((k, i) => [
      k,
      {
        label: labels[i],
        shortLabel: labels[i].slice(0, 4).trim(),
        enabled: enabled.includes(i),
        weekdayMinutes: minutes[i],
        weekendMinutes: minutes[i] * 1.5,
        taperMinutes: Math.floor(minutes[i] / 2),
        fullScore: scores[i],
        targetScore: targets[i],
      },
    ]),
  ) as PlanProfile['subjects']
}
export const commonTargets = {
  kaoyan: { math: 100, cs408: 100, eng1: 65, politics: 65, total: 330 },
  ielts: { main: 6.5, stretch: 7 },
  cet6: 425,
}
