import { it, expect } from 'vitest'
import { presets, studyPacks } from '../editions/opensource'
import {
  exportPlanPack,
  parsePlanPack,
  weeklyCsvTemplate,
  parseWeeklyCsv,
  buildAiPlanPrompt,
} from './planPack'
import { initialConfig, lists } from '../storage/db'
import { strToU8, zipSync } from 'fflate'
import { serialize, inspectBackup } from '../storage/backup'
import type { Payload } from '../types/schema'
const p = presets[0].planProfile
it('只导出模板，校验预览与版本', () => {
  const json = exportPlanPack({
    examConfig: { ...initialConfig, ...presets[0] },
    dailyLogs: [{ dailyNote: 'PRIVATE' }],
    studyPacks,
  } as unknown as Payload)
  expect(json).not.toMatch(/PRIVATE|dailyLogs|studyPacks|preferences/)
  expect(parsePlanPack(json).preview.title).toBe(p.title)
  for (const bad of [
    '{',
    json.replace('1.0.0', '2.0.0'),
    json.replace('weekdayMinutes', 'oops'),
  ])
    expect(() => parsePlanPack(bad)).toThrow(/方案/)
})
it('CSV 支持 BOM、引号、换行与防公式', () => {
  const weeks = parseWeeklyCsv(weeklyCsvTemplate(p), p)
  weeks[0].tasks.math = '=SUM(1,2)，“练习”"例"\n复习'
  const s = weeklyCsvTemplate({ ...p, customWeeks: weeks })
  expect(s.startsWith('\ufeff')).toBe(true)
  expect(s).toContain("'=SUM")
  expect(parseWeeklyCsv(s, p)).toEqual(weeks)
  expect(() => parseWeeklyCsv(s.replace('周次', '错误'), p)).toThrow()
  expect(() =>
    parseWeeklyCsv(s.replace(p.startDate, '2000-01-01'), p),
  ).toThrow()
  expect(
    parseWeeklyCsv(weeklyCsvTemplate(p).replaceAll(',', '，'), p),
  ).toHaveLength(weeks.length)
})
it('AI 样例可直接解析', () =>
  expect(
    parsePlanPack(buildAiPlanPrompt(p).split('示例：\n')[1]).preview.title,
  ).toBe(p.title))
it('旧信封无 profile 与双 appId 互通', async () => {
  const { planProfile, ...examConfig } = initialConfig
  const payload = Object.assign(Object.fromEntries(lists.map((k) => [k, []])), {
    examConfig,
  }) as unknown as Payload
  const file = await serialize(payload)
  for (const appId of ['exam-prep-studio', 'exam-prep-2027']) {
    const json = JSON.stringify({ ...JSON.parse(file), appId })
    for (const input of [json, zipSync({ 'backup.json': strToU8(json) })]) {
      const inspected = await inspectBackup(input)
      expect(inspected.payload).toEqual(payload)
      expect(inspected.appId).toBe(appId)
    }
  }
})
it('仅允许有效示例手册和空白考务，拒绝夹带隐私记录', () => {
  const base = JSON.parse(
    exportPlanPack({ examConfig: { ...initialConfig, ...presets[0] } }),
  )
  const json = JSON.stringify({ ...base, studyPacks })
  expect(parsePlanPack(json).preview.packCount).toBe(2)
  for (const b of studyPacks)
    expect(new Set(b.questions.map((q) => q.type)).size).toBe(5)
  for (const extra of [
    { dailyLogs: [] },
    { studyPacks: [studyPacks[0], studyPacks[0]] },
    { adminMilestones: [{ notes: 'PRIVATE' }] },
    { targets: { ...base.targets, personal: 'PRIVATE' } },
  ])
    expect(() => parsePlanPack(JSON.stringify({ ...base, ...extra }))).toThrow(
      /方案/,
    )
})
it('个人模板与提示词均排除院校联系信息', () => {
  const p = {
    ...initialConfig.planProfile!,
    targetAlert: initialConfig.planProfile!.targetAlert ?? 'PRIVATE_ALERT',
  }
  for (const s of [
    buildAiPlanPrompt(p),
    exportPlanPack({ examConfig: { ...initialConfig, planProfile: p } }),
  ]) {
    expect(s).not.toContain(p.targetAlert!)
    expect(s).not.toContain(p.targetChoices![0].title)
  }
})
it('列重排、Excel 斜杠日期及非法引号', () => {
  const [header, row] = weeklyCsvTemplate(p).slice(1).split('\r\n')
  const reverse = (s: string) => s.split(',').reverse().join(',')
  expect(
    parseWeeklyCsv(
      reverse(header) + '\n' + reverse(row.replaceAll('-', '/')),
      p,
    )[0].start,
  ).toBe(p.startDate)
  for (const bad of [row + '"', row + '\n' + row, row + ','])
    expect(() => parseWeeklyCsv(header + '\n' + bad, p)).toThrow()
})
