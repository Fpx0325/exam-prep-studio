import { z } from 'zod'
import {
  entitySchemas as schemas,
  planProfileSchema,
  type ExamConfig,
  type PlanProfile,
} from '../types/schema'
import {
  addDays,
  profileFor,
  subjects,
  validateExamConfig,
  weeksFor,
} from './scheduleEngine'
import { commonTargets } from '../editions/types'
import { parsePack } from './packParser'
const targetFields = schemas.examConfig.shape.targets.shape
const targets = z.strictObject({
  ...targetFields,
  kaoyan: targetFields.kaoyan.strict(),
  ielts: targetFields.ielts.strict(),
})
const packSchema = z.strictObject({
  packSchemaVersion: z.literal('1.0.0'),
  planProfile: planProfileSchema,
  ...schemas.examConfig.pick({
    reviewEndDate: true,
    kaoyanDay1Date: true,
    ieltsDate: true,
    cet6Date: true,
    cet6Mode: true,
  }).shape,
  targets,
  adminMilestones: z
    .array(
      schemas.adminMilestones
        .strict()
        .extend({
          evidenceMediaIds: z.array(z.string()).max(0),
          notes: z.literal(''),
          status: z.literal('todo'),
        }),
    )
    .optional(),
  quickLinks: z.array(schemas.quickLinks.strict()).optional(),
  studyPacks: z.array(schemas.studyPacks.strict()).optional(),
})
export type PlanPack = z.infer<typeof packSchema>
const active = (p: PlanProfile) => subjects.filter((k) => p.subjects[k].enabled)
export function exportPlanPack(
  snapshot:
    { examConfig: ExamConfig } | { payload: { examConfig: ExamConfig } },
) {
  const c =
    'payload' in snapshot ? snapshot.payload.examConfig : snapshot.examConfig
  const {
    reviewEndDate,
    kaoyanDay1Date,
    ieltsDate,
    cet6Date,
    cet6Mode,
    targets,
  } = c
  // Whitelist plan data only. Never carry attachments, school contacts or journals.
  const { targetChoices, targetAlert, ...profile } = profileFor(c)
  return JSON.stringify(
    packSchema.parse({
      packSchemaVersion: '1.0.0',
      planProfile: profile,
      reviewEndDate,
      kaoyanDay1Date,
      ieltsDate,
      cet6Date,
      cet6Mode,
      targets,
    }),
    null,
    2,
  )
}
export function parsePlanPack(text: string) {
  let value: unknown
  try {
    value = JSON.parse(text.trim())
  } catch {
    throw Error('方案 JSON 损坏，请检查引号和逗号')
  }
  const parsed = packSchema.safeParse(value)
  if (!parsed.success)
    throw Error(
      '方案字段或版本无效：' +
        parsed.error.issues
          .map((e) => e.path.join('.') || '顶层字段')
          .join('、'),
    )
  const pack = parsed.data,
    p = pack.planProfile
  for (const rows of [pack.studyPacks, pack.adminMilestones, pack.quickLinks]) {
    if (rows && new Set(rows.map((x) => x.id)).size !== rows.length)
      throw Error('方案附件 ID 重复')
  }
  const check = validateExamConfig(pack)
  if (check.status === 'warning')
    throw Error('方案日期或配额无效：' + check.issues.join('，'))
  for (const book of pack.studyPacks ?? [])
    try {
      parsePack(JSON.stringify(book), 'json')
    } catch (e) {
      throw Error('方案手册无效：' + String(e))
    }
  return {
    pack,
    preview: {
      title: p.title,
      startDate: p.startDate,
      endDate: p.endDate,
      subjects: active(p).map((k) => p.subjects[k].label),
      weekCount: p.customWeeks?.length ?? 0,
      packCount: pack.studyPacks?.length ?? 0,
    },
  }
}
function header(p: PlanProfile) {
  return [
    '周次',
    '开始日期',
    '结束日期',
    ...active(p).map((k) => p.subjects[k].label + '任务'),
    '备注',
  ]
}
function quote(value: string) {
  const safe = /^(?:'|[\s\u200b\ufeff]*[=+\-@＝＋－＠]|\t|\r|\n)/.test(value)
    ? "'" + value
    : value
  return /[,"，\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}
export function weeklyCsvTemplate(p: PlanProfile) {
  const keys = active(p)
  return (
    '\ufeff' +
    [
      header(p),
      ...weeksFor(p).map((w) => [
        String(w.weekNumber),
        w.start,
        w.end,
        ...keys.map((k) => w.tasks[k]),
        w.summary,
      ]),
    ]
      .map((r) => r.map(quote).join(','))
      .join('\r\n')
  )
}
function csvRows(input: string) {
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false
  const s = input.replace(/^\ufeff/, '') + '\n'
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (s[i + 1] === '"') {
        cell += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === ',' || c === '，' || c === '\n' || c === '\r') {
      row.push(
        cell.replace(/^'(?='|[\s\u200b\ufeff]*[=+\-@＝＋－＠]|\t|\r|\n)/, ''),
      )
      cell = ''
      closed = false
      if (c === '\r' || c === '\n') {
        if (row.some(Boolean)) rows.push(row)
        row = []
        if (c === '\r' && s[i + 1] === '\n') i++
      }
    } else if (closed) throw Error('CSV 引号后存在多余字符')
    else if (c === '"') {
      if (cell) throw Error('CSV 引号位置错误')
      quoted = true
    } else cell += c
  }
  if (quoted) throw Error('CSV 引号未闭合')
  return rows
}
function excelDate(s: string) {
  return s
    .trim()
    .replace(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/, (_, y, m, d) =>
      [y, m.padStart(2, '0'), d.padStart(2, '0')].join('-'),
    )
}
export function parseWeeklyCsv(text: string, p: PlanProfile) {
  const [labels, ...rows] = csvRows(text),
    expected = header(p),
    weeks = weeksFor(p)
  if (
    !labels ||
    labels.length !== expected.length ||
    expected.some((h) => !labels.includes(h))
  )
    throw Error('CSV 表头与启用科目不匹配，请下载当前模板')
  if (!rows.length) throw Error('CSV 未填写周计划')
  const seen = new Set<number>()
  return rows.map((r, i) => {
    const values = expected.map((h) => r[labels.indexOf(h)])
    const n = Number(values[0]),
      w = weeks[n - 1]
    if (
      r.length !== expected.length ||
      !w ||
      seen.has(n) ||
      !/^\d+$/.test(values[0]) ||
      excelDate(values[1]) !== w.start ||
      excelDate(values[2]) !== w.end
    )
      throw Error('CSV 第 ' + (i + 2) + ' 行周次、列数或起止日期错误')
    seen.add(n)
    const tasks = { ...w.tasks }
    active(p).forEach((k, j) => (tasks[k] = values[j + 3]))
    return { ...w, tasks, summary: values.at(-1)! }
  })
}
export function buildAiPlanPrompt(p: PlanProfile) {
  const {
    title,
    subtitle,
    startDate,
    endDate,
    taperDays,
    subjects: slots,
    modules,
  } = p
  const sample: PlanPack = {
    packSchemaVersion: '1.0.0',
    planProfile: {
      mode: 'custom',
      presetId: 'ai',
      title,
      subtitle,
      startDate,
      endDate,
      taperDays,
      subjects: slots,
      modules,
      examMilestones: [],
    },
    reviewEndDate: startDate === endDate ? endDate : addDays(endDate, -1),
    kaoyanDay1Date: endDate,
    ieltsDate: endDate,
    cet6Date: endDate,
    cet6Mode: modules.cet6 ? 'continue' : 'skip',
    targets: commonTargets,
  }
  return [
    '请按照我的备考时间和目标制定逐周计划。仅输出一个合法 PlanPack JSON，不加代码围栏或解释。信息不足时按示例安排，勿填写个人身份、联系方式或学习记录。',
    '严格沿用下例所有字段、嵌套层级和类型，不改键名。版本固定 1.0.0，mode 固定 custom，cet6Mode 为 continue 或 skip。日期 YYYY-MM-DD，起止含首尾最多 731 天，收官在区间内。taperDays 为 0 至 30 整数。五科键全部保留，至少启用一科，名称唯一，三类分钟均为非负整数且每日合计不超过 1440，满分为正且目标在 0 至满分间。模块开关均为布尔值。考试日停课。',
    '在 planProfile 内补充 customWeeks 数组，每项 {"weekNumber":1,"start":"起始日期","end":"本周末日期","tasks":{"math":"","cs408":"","lang":"","eng1":"","politics":""},"summary":"验收方式"}。从计划首日每七天分一周，末周截到结束日。为启用科目逐周填写具体练习量和检查方法。examMilestones 为 {id,title,date} 字符串对象数组。可选 customMonths 为 {monthKey:"YYYY-MM",focus,check} 数组，targetChoices 为 {title,note,reminder} 数组，targetAlert 为字符串。',
    '下列 JSON Schema 定义方案字段，禁止附带资料与隐私记录。',
    JSON.stringify(
      z.toJSONSchema(
        packSchema.omit({
          adminMilestones: true,
          studyPacks: true,
          quickLinks: true,
        }),
        { io: 'input' },
      ),
    ),
    '示例：',
    JSON.stringify(sample, null, 2),
  ].join('\n')
}
