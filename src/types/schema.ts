import { z } from 'zod'
const text = z.string(),
  id = text.min(1),
  n = z.number().nonnegative(),
  bool = z.boolean(),
  date = z.iso.date(),
  stamp = z.iso.datetime({ offset: true }),
  strings = z.array(text)
const subject = z.enum(['math', 'cs408', 'lang', 'eng1', 'politics'])
const mastery = z.enum(['unmastered', 'reviewing', 'mastered'])
const weekNumber = n.int().min(1).max(105)
const base = { id, updatedAt: stamp }
const event = { id, date, updatedAt: stamp }
const updatedAt = stamp.optional()
const band = n.max(9).optional()
const question = z.object({
  id,
  type: z.enum([
    'single_choice',
    'true_false',
    'fill_blank',
    'subjective',
    'code_rewrite',
  ]),
  promptText: text,
  options: strings,
  acceptedAnswers: strings,
  modelAnswer: text,
  scoringPoints: strings,
  pageRef: text,
  complexityHint: text.optional(),
})
const minutes = n.int().max(1440)
const label = text.trim().min(1)
const slot = z
  .strictObject({
    label,
    shortLabel: label,
    enabled: bool,
    weekdayMinutes: minutes,
    weekendMinutes: minutes,
    taperMinutes: minutes,
    fullScore: n.positive(),
    targetScore: n,
  })
  .refine((s) => s.targetScore <= s.fullScore, '目标分不得超过满分')
export const planProfileSchema = z
  .strictObject({
    mode: z.enum(['personal_2027', 'custom']),
    presetId: id,
    title: label,
    subtitle: text,
    startDate: date,
    endDate: date,
    taperDays: n.int().max(30).default(6),
    subjects: z.record(subject, slot),
    modules: z.strictObject({
      studio: bool,
      cs408Tools: bool,
      languageExam: bool,
      cet6: bool,
      schoolComparison: bool,
    }),
    examMilestones: z.array(z.strictObject({ id, title: label, date })),
    targetChoices: z
      .array(z.strictObject({ title: label, note: text, reminder: text }))
      .optional(),
    targetAlert: text.optional(),
    customMonths: z
      .array(
        z.strictObject({
          monthKey: text.regex(/^\d{4}-(0[1-9]|1[0-2])$/),
          focus: text,
          check: text,
        }),
      )
      .optional(),
    customWeeks: z
      .array(
        z.strictObject({
          weekNumber,
          start: date,
          end: date,
          tasks: z.record(subject, text),
          summary: text,
        }),
      )
      .optional(),
    customRoutines: z
      .array(
        z.strictObject({
          stage: label,
          morning: text,
          afternoon: text,
          evening: text,
          notes: text,
        }),
      )
      .optional(),
    customRules: z
      .array(z.strictObject({ title: label, detail: text }))
      .optional(),
  })
  .superRefine((p, ctx) => {
    function issue(message: string) {
      ctx.addIssue({ code: 'custom', message })
    }
    const span = (Date.parse(p.endDate) - Date.parse(p.startDate)) / 86400000
    if (span < 0 || span > 730) issue('计划须为 1 至 731 天')
    const active = Object.values(p.subjects).filter((s) => s.enabled)
    if (!active.length) issue('至少启用一科')
    if (new Set(active.map((s) => s.label)).size !== active.length)
      issue('启用科目名称不能重复')
    for (const k of [
      'weekdayMinutes',
      'weekendMinutes',
      'taperMinutes',
    ] as const)
      if (active.reduce((a, s) => a + s[k], 0) > 1440)
        issue('每日配额总计不能超过 1440 分钟')
    const weeks = p.customWeeks ?? []
    if (new Set(weeks.map((w) => w.weekNumber)).size !== weeks.length)
      issue('周次重复')
    for (const w of weeks) {
      const offset = (w.weekNumber - 1) * 7
      if (
        Date.parse(w.start) !== Date.parse(p.startDate) + offset * 86400000 ||
        Date.parse(w.end) !==
          Math.min(Date.parse(p.endDate), Date.parse(w.start) + 6 * 86400000) ||
        w.start > w.end
      )
        issue('第 ' + w.weekNumber + ' 周日期与计划区间不符')
    }
  })
export type PlanProfile = z.infer<typeof planProfileSchema>
const examConfig = z.object({
  planProfile: planProfileSchema.optional(),
  ieltsDate: date,
  cet6Date: date,
  reviewEndDate: date,
  kaoyanDay1Date: date,
  cet6Mode: z.enum(['continue', 'skip']),
  allowOutOfRangeOverride: bool,
  targets: z.object({
    kaoyan: z.object({ math: n, cs408: n, eng1: n, politics: n, total: n }),
    ielts: z.object({ main: n, stretch: n }),
    cet6: n,
  }),
  preferences: z.object({
    themeMode: z.enum(['light', 'eye', 'dark']),
    fallbackWarnDays: n,
    fallbackThreshold: n.max(1),
    bedtimeHour: n.max(23),
  }),
  updatedAt: stamp,
})
const sha = text.regex(/^[0-9a-f]{64}$/)
export const entitySchemas = {
  examConfig,
  dailyLogs: z.object({
    date,
    isFallbackMode: bool,
    actualMinutes: z.record(subject, n),
    completedSubjects: z.record(subject, bool),
    dailyNote: text,
    updatedAt: stamp,
  }),
  timerSessions: z.object({
    id,
    date,
    mode: z.enum([
      'daily',
      'ielts_160',
      'cet6_130',
      'kaoyan_180',
      'joint_day1',
      'joint_day2',
    ]),
    subject: z.union([subject, z.literal('multi')]),
    startedAt: stamp,
    endedAt: stamp,
    durationMinutes: n,
    segmentsCompleted: strings,
    status: z.enum(['completed', 'aborted']),
    updatedAt,
  }),
  weeklyReviews: z.object({
    weekNumber,
    oneChangeForNextWeek: text,
    topErrorTags: strings,
    notes: text,
    updatedAt: stamp,
  }),
  mockKaoyan: z.object({
    ...event,
    paperName: text,
    subjectScores: z.partialRecord(subject, n).optional(),
    mathScore: n.max(150).optional(),
    cs408Score: n.max(150).optional(),
    eng1Score: n.max(100).optional(),
    politicsScore: n.max(100).optional(),
    totalScore: n.nullish(),
    mainLossPoints: text,
    nextAction: text,
    isJointMock: bool,
  }),
  mockIelts: z.object({
    ...event,
    listeningRaw: n.max(40).optional(),
    readingRaw: n.max(40).optional(),
    listeningBand: band,
    readingBand: band,
    writingBand: band,
    speakingBand: band,
    overallEstimate: band.nullable(),
    topFixItem: text,
  }),
  mockCet6: z.object({
    ...event,
    paperCode: text,
    listening: n.optional(),
    reading: n.optional(),
    writing: n.optional(),
    translation: n.optional(),
    total: n.optional(),
    errorReason: text,
    retestDate: date.optional(),
    retestResult: text.optional(),
  }),
  wrongItems: z.object({
    ...base,
    subject,
    weekNumber: weekNumber.optional(),
    chapter: text,
    sourceType: z.enum(['study_hub', 'manual']),
    sourceQuestionId: text.optional(),
    promptText: text,
    answerText: text,
    scoringPoints: strings,
    bookPageRef: text.optional(),
    errorTags: z.array(
      z.enum([
        'concept',
        'calculation',
        'misread',
        'listening_locate',
        'grammar_collocation',
        'timeout',
      ]),
    ),
    mastery,
    nextReviewDate: date,
    pinnedForNextWeek: bool,
    mediaIds: strings,
    reviewHistory: z.array(z.object({ date, passed: bool })),
    createdAt: stamp,
  }),
  studyPacks: z.object({
    ...base,
    subject,
    title: text,
    version: text,
    isBuiltIn: bool,
    roadmap: z.array(
      z.object({ step: text, detail: text, pageRef: text.optional() }),
    ),
    cheatSheet: z.array(
      z.object({ title: text, markdown: text, traps: strings.optional() }),
    ),
    questions: z.array(question),
    quickRecall: z.array(
      z.object({ term: text, cue: text, pageRef: text.optional() }),
    ),
  }),
  studyAttempts: z.object({
    id,
    packId: id,
    questionId: id,
    isCorrect: bool.optional(),
    selfRating: mastery.optional(),
    userAnswer: text,
    codeRewriteSteps: z.array(bool).length(4).optional(),
    attemptedAt: stamp,
    updatedAt,
  }),
  speakingRecordings: z.object({
    id,
    topicTitle: text,
    part: z.enum(['part1', 'part2', 'part3']),
    takeNumber: n,
    mediaId: id,
    durationSec: n,
    timestampNotes: z.array(z.object({ sec: n, note: text })),
    createdAt: stamp,
    updatedAt,
  }),
  writingDrafts: z.object({
    ...base,
    taskType: z.enum([
      'ielts_task1',
      'ielts_task2',
      'cet6',
      'eng1_small',
      'eng1_big',
    ]),
    promptTitle: text,
    originalText: text,
    revisedText: text,
    wordCountOriginal: n,
    wordCountRevised: n,
    timeSpentSec: n,
    rubricChecklist: z.record(text, bool),
    feedbackNote: text,
  }),
  adminMilestones: z.object({
    ...base,
    targetMonth: n.int().min(1).max(12),
    title: text,
    detail: text,
    contactOrUrl: text.optional(),
    status: z.enum(['todo', 'in_progress', 'done']),
    dueDate: date.optional(),
    evidenceMediaIds: strings,
    notes: text,
  }),
  quickLinks: z.object({
    id,
    title: text,
    url: z.url({ protocol: /^https?$/ }),
    category: text,
    isBuiltIn: bool,
    updatedAt,
  }),
  mediaManifest: z.object({
    mediaId: id,
    kind: z.enum(['audio', 'image', 'evidence']),
    mimeType: id,
    byteLength: n.int(),
    sha256: sha,
    relativePath: text.regex(/^media\/[\w-]+\.[a-zA-Z0-9]+$/),
    updatedAt,
  }),
}
export type Entities = {
  [K in keyof typeof entitySchemas]: z.infer<(typeof entitySchemas)[K]>
}
export type ExamConfig = Entities['examConfig']
export type StudyQuestion = z.infer<typeof question>
export type StudyPack = Entities['studyPacks']
export type Media = Entities['mediaManifest']
export type ListName = Exclude<keyof Entities, 'examConfig'>
export type Payload = { examConfig: ExamConfig } & {
  [K in ListName]: Entities[K][]
}
export interface BackupEnvelope {
  schemaVersion: '1.0.0'
  appId: 'exam-prep-2027' | 'exam-prep-studio'
  sourcePlatform: 'web' | 'android'
  exportedAt: string
  checksumSha256: string
  payload: Payload
}
export const envelope = z.object({
  schemaVersion: text.regex(/^1\.\d+\.\d+$/),
  appId: z.enum(['exam-prep-2027', 'exam-prep-studio']),
  sourcePlatform: z.enum(['web', 'android']),
  exportedAt: stamp,
  checksumSha256: sha,
  payload: z.record(text, z.unknown()),
})
