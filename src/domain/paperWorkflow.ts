import { addDays, subjects } from './scheduleEngine'
import { points } from './packParser'
import { actualMinutesTotal } from './rescheduleEngine'
import type { Log } from './stallDetector'
import type { Wrong } from './wrongFlow'

export type Subject = (typeof subjects)[number]

export interface BookEntry {
  id: string
  isbn: string
  title: string
  author: string
  publisher: string
  subject: Subject
  pageCount: number
  tocChapters: string[]
  errataUrl: string
  localPdfRef: string
  notes: string
  updatedAt: string
}

export interface ByokVisionConfig {
  providerName: string
  endpointHost: string // 仅存 host/path（如 open.bigmodel.cn/api/paas/v4/chat/completions），零硬编码外链
  model: string
  apiKey: string // 仅存本机 localStorage，绝不随备份导出
}

export interface InteractiveQuestionCard {
  subject: Subject
  chapter: string
  questionType: 'single_choice' | 'fill_blank' | 'subjective'
  promptText: string
  options: string[]
  correctOption: string
  modelAnswer: string
  scoringPoints: string[]
  formulaHints: string
  bookPageRef: string
  errorTags: Wrong['errorTags']
}

export const BYOK_HOST_PRESETS = [
  {
    name: '智谱 GLM-4V-Flash（国内免 VPN）',
    host: 'open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4v-flash',
  },
  {
    name: '通义 Qwen-VL-Plus（国内免 VPN）',
    host: 'dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-vl-plus',
  },
  {
    name: '硅基流动 SiliconFlow（国内免 VPN）',
    host: 'api.siliconflow.cn/v1/chat/completions',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct',
  },
] as const

export function normalizeIsbn(raw: string): string {
  return raw.replace(/[^0-9xX]/g, '').toUpperCase()
}

export function isValidIsbn10(raw: string): boolean {
  const s = normalizeIsbn(raw)
  if (s.length !== 10) return false
  let sum = 0
  for (let i = 0; i < 9; i++) {
    const d = Number(s[i])
    if (!Number.isInteger(d)) return false
    sum += d * (10 - i)
  }
  const last = s[9] === 'X' ? 10 : Number(s[9])
  if (!Number.isInteger(last)) return false
  return (sum + last) % 11 === 0
}

export function isValidIsbn13(raw: string): boolean {
  const s = normalizeIsbn(raw)
  if (!/^\d{13}$/.test(s)) return false
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const d = Number(s[i])
    sum += i % 2 === 0 ? d : d * 3
  }
  const check = (10 - (sum % 10)) % 10
  return check === Number(s[12])
}

export function isValidIsbn(raw: string): boolean {
  return isValidIsbn13(raw) || isValidIsbn10(raw)
}

export function isbn10To13(raw: string): string | null {
  const s = normalizeIsbn(raw)
  if (isValidIsbn13(s)) return s
  if (!isValidIsbn10(s)) return null
  const body = '978' + s.slice(0, 9)
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const d = Number(body[i])
    sum += i % 2 === 0 ? d : d * 3
  }
  return body + String((10 - (sum % 10)) % 10)
}

export function parseTocLines(rawText: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const line of rawText.split(/\r?\n/)) {
    const cleaned = line.trim().replace(/^[-*•·]\s*/, '')
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned)
      out.push(cleaned)
    }
  }
  return out
}

export function loadBookshelf(storageKey: string): BookEntry[] {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return []
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

export function saveBookshelf(storageKey: string, books: BookEntry[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(books))
  } catch {
    // ignore storage errors
  }
}

export function loadByokConfig(storageKey: string): ByokVisionConfig {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) {
      return {
        providerName: BYOK_HOST_PRESETS[0].name,
        endpointHost: BYOK_HOST_PRESETS[0].host,
        model: BYOK_HOST_PRESETS[0].model,
        apiKey: '',
      }
    }
    const j = JSON.parse(raw) as Partial<ByokVisionConfig>
    return {
      providerName: String(j.providerName ?? BYOK_HOST_PRESETS[0].name),
      endpointHost: String(j.endpointHost ?? ''),
      model: String(j.model ?? ''),
      apiKey: String(j.apiKey ?? ''),
    }
  } catch {
    return {
      providerName: BYOK_HOST_PRESETS[0].name,
      endpointHost: BYOK_HOST_PRESETS[0].host,
      model: BYOK_HOST_PRESETS[0].model,
      apiKey: '',
    }
  }
}

export function saveByokConfig(storageKey: string, cfg: ByokVisionConfig) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(cfg))
  } catch {
    // ignore storage errors
  }
}

export function resolveRuntimeEndpoint(hostOrUrl: string): string {
  const trimmed = hostOrUrl.trim()
  if (!trimmed) return ''
  if (/^[a-z]+:\/\//i.test(trimmed)) return trimmed
  return ['https', trimmed].join('://')
}

export function buildZeroKeyVisionPrompt(subjectLabel: string): string {
  return [
    `请将这张「${subjectLabel}」纸质题目图片转换为纯 JSON（不要输出多余解释，只返回一个 JSON 对象），以便导入备考工作台生成可交互错题卡：`,
    '{',
    '  "subject": "math 或 cs408 或 lang 或 eng1 或 politics",',
    '  "chapter": "所属章节",',
    '  "questionType": "single_choice 或 fill_blank 或 subjective",',
    '  "promptText": "清晰转写的题干正文（公式可用清晰符号或 LaTeX）",',
    '  "options": ["A. 选项一", "B. 选项二", "C. 选项三", "D. 选项四"],',
    '  "correctOption": "A（选择题填正确选项，非选择题留空）",',
    '  "modelAnswer": "完整分步解析，并用 ==关键词== 标出核心踩分点",',
    '  "scoringPoints": ["踩分点1", "踩分点2"],',
    '  "formulaHints": "涉及的核心定理/公式/复杂度提示（选填）",',
    '  "bookPageRef": "原书页码或题号（选填）"',
    '}',
  ].join('\n')
}

export function parseInteractiveCardJson(
  rawText: string,
  fallbackSubject: Subject = 'math',
): InteractiveQuestionCard {
  let cleaned = rawText.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned)
  if (fenced) cleaned = fenced[1].trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) {
    throw new Error('未识别到合法 JSON 对象，请检查粘贴内容')
  }
  const j = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>
  const promptText = String(j.promptText ?? j.question ?? '').trim()
  if (!promptText) throw new Error('缺少题干 promptText')

  const rawSub = String(j.subject ?? fallbackSubject).trim() as Subject
  const subject: Subject = subjects.includes(rawSub) ? rawSub : fallbackSubject
  const rawType = String(j.questionType ?? 'subjective').trim()
  const questionType: InteractiveQuestionCard['questionType'] =
    rawType === 'single_choice' || rawType === 'fill_blank'
      ? rawType
      : 'subjective'
  const options = Array.isArray(j.options)
    ? j.options.map((x) => String(x).trim()).filter(Boolean)
    : []
  const modelAnswer =
    String(j.modelAnswer ?? j.answer ?? '').trim() || '（请补充解析）'
  const rawPoints = Array.isArray(j.scoringPoints)
    ? j.scoringPoints.map((x) => String(x).trim()).filter(Boolean)
    : []
  const scoringPoints = rawPoints.length ? rawPoints : points(modelAnswer)
  const validTags = new Set([
    'concept',
    'calculation',
    'misread',
    'listening_locate',
    'grammar_collocation',
    'timeout',
  ])
  const errorTags = (
    Array.isArray(j.errorTags)
      ? j.errorTags.map(String).filter((t) => validTags.has(t))
      : []
  ) as Wrong['errorTags']

  return {
    subject,
    chapter: String(j.chapter ?? '纸质识题').trim() || '纸质识题',
    questionType,
    promptText,
    options,
    correctOption: String(j.correctOption ?? '').trim(),
    modelAnswer,
    scoringPoints,
    formulaHints: String(j.formulaHints ?? '').trim(),
    bookPageRef: String(j.bookPageRef ?? '').trim(),
    errorTags: errorTags.length ? errorTags : ['concept'],
  }
}

export function splitInteractiveChoices(prompt: string): {
  stem: string
  options: string[]
} {
  const stem: string[] = []
  const options: string[] = []
  const optRe = /^[A-Da-d][.、)\s]\s*\S/
  for (const line of prompt.split('\n')) {
    if (optRe.test(line.trim())) options.push(line.trim())
    else stem.push(line)
  }
  if (options.length < 2) return { stem: prompt, options: [] }
  return { stem: stem.join('\n').trim(), options }
}

export interface HeatmapCell {
  date: string
  minutes: number
  level: 0 | 1 | 2 | 3 | 4
}

export function buildStudyHeatmap(
  logs: Record<string, Log>,
  anchorDate: string,
  days = 84,
): { cells: HeatmapCell[]; activeDays: number; totalHours: number } {
  const cells: HeatmapCell[] = []
  let activeDays = 0
  let totalMinutes = 0
  const start = addDays(anchorDate, -(days - 1))
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i)
    const log = logs[d]
    const mins = actualMinutesTotal(log)
    const doneAny = !!log && Object.values(log.completedSubjects).some(Boolean)
    if (mins > 0 || doneAny) activeDays++
    totalMinutes += mins
    const level: 0 | 1 | 2 | 3 | 4 =
      mins <= 0
        ? doneAny
          ? 1
          : 0
        : mins < 60
          ? 1
          : mins < 150
            ? 2
            : mins < 270
              ? 3
              : 4
    cells.push({ date: d, minutes: mins, level })
  }
  return {
    cells,
    activeDays,
    totalHours: Number((totalMinutes / 60).toFixed(1)),
  }
}
