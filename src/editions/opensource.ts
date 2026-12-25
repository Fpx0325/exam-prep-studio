import type { Entities, StudyPack, StudyQuestion } from '../types/schema'
import { makeSubjects, commonTargets, type Preset } from './types'
import type { SchoolWorkbenchState } from '../domain/schoolWorkbench'
export const dbName = 'exam-prep-studio',
  appId = dbName,
  title = '备考专著工作台',
  isOpen = true
export const defaultSchoolWorkbench: SchoolWorkbenchState = {
  schools: [
    {
      id: 'target-a',
      schoolName: '目标院校 A',
      collegeName: '相关学院（按当年简章核对）',
      majorCode: '085400',
      majorName: '电子信息 / 方向一',
      tier: 'match',
      examSubjects: '按目标专业初试目录填写',
      eligibility: 'unverified',
      eligibilityNote: '核对专业限制、培养地点与统考名额',
      location: '目标城市',
      cutoff3Yr: 320,
      median3Yr: 345,
      unifiedQuota: '扣除推免后统考名额待查',
      retestRatio: '约 1.2:1',
      isFirstChoice: true,
      notes: '可自由编辑或新增冲/稳/保多所院校进行并排对比。',
    },
  ],
  overseas: {
    region: '境外 / 双轨留底方案（选填）',
    targetSchools: '按语言成绩与均分自由填写梯度学校',
    programDirection: '相关硕士项目',
    ieltsOverallReq: 6.5,
    ieltsSubMin: 6.0,
    gpaNote: '提前整理成绩单与推荐信',
    deadlineBatch: '秋季首轮开放',
    checklist: ['语言成绩达标', '官方成绩单', '推荐信与文书'],
    notes: '',
  },
}
import type {
  DayPlan,
  ExamScheduleConfig,
  Minutes,
} from '../domain/scheduleEngine'
// Shared consumers narrow this optional adapter before using old schedules.
type Totals = Minutes & { total: number }
interface ScheduleAdapter {
  demoDate: string
  routineIndex(
    date: string,
    month: number,
    weekday: number,
    phase: string,
  ): number
  weekIndex(date: string): number
  fallbackMinutes(m: Minutes): Minutes
  validateExamConfig(
    c: ExamScheduleConfig,
  ): { status: 'warning'; issues: string[] } | { status: 'ok'; message: string }
  buildSchedule(c: ExamScheduleConfig): {
    days: DayPlan[]
    monthly: Totals[]
    weekly: Totals[]
    annual: Totals
  }
  weeks: Array<{
    weekNumber: number
    start: string
    end: string
    math: string
    cs408: string
    english: string
    politics: string
  }>
  months: Array<{ focus: string; check: string }>
}
export const legacy: ScheduleAdapter | undefined = undefined
export const schoolHeading = '目标院校与方向'
export const routines = [
  {
    stage: '平日',
    morning: '闭卷回想昨日要点，标出遗忘处。',
    afternoon: '分两轮做专项练习，每轮结束核对答案。',
    evening: '复述错因，列出明天第一题。',
    notes: '优先完成最难的一科，留足睡眠。',
  },
  {
    stage: '周末',
    morning: '按考场节奏限时完成一组题。',
    afternoon: '按失分原因归类，重做高频错题。',
    evening: '检查本周完成量，调整下一周计划。',
    notes: '保留半天休整。',
  },
]
export const rules = [
  {
    title: '忙日保底',
    detail: '按当日科目配额比例缩至最多 60 分钟，优先重做错题。',
  },
  { title: '间隔复测', detail: '两天后闭卷重做，能独立解释每一步再标为掌握。' },
  {
    title: '每周复盘',
    detail: '统计最常见的失分原因，只选一项改进并约定检查日期。',
  },
]
const today = new Date()
const iso = (offset: number) =>
  new Date(
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + offset),
  )
    .toISOString()
    .slice(0, 10)
function preset(i: number, presetId: string, name: string): Preset {
  const language = i === 2,
    blank = i === 3,
    days = language ? 84 : blank ? 28 : 350
  const labels = language
    ? ['听力', '阅读', '写作', '口语', '词汇']
    : blank
      ? ['科目一', '科目二', '科目三', '科目四', '科目五']
      : ['数学', '专业课', '语言训练', '外语', '政治']
  return {
    ieltsDate: iso(days - 1),
    cet6Date: iso(days - 1),
    reviewEndDate: iso(days - 3),
    kaoyanDay1Date: iso(days - 1),
    cet6Mode: i === 0 ? 'continue' : 'skip',
    allowOutOfRangeOverride: false,
    targets: commonTargets,
    planProfile: {
      mode: 'custom',
      presetId,
      title: name,
      subtitle: title,
      startDate: iso(0),
      endDate: iso(days - 1),
      taperDays: 6,
      subjects: makeSubjects(
        labels,
        [[0, 1, 2, 3, 4], [0, 1, 3, 4], [0, 1, 2, 3], [0]][i],
        language
          ? [40, 40, 40, 30, 20]
          : blank
            ? [0, 0, 0, 0, 0]
            : [80, 80, 40, 40, 40],
        language
          ? [9, 9, 9, 9, 9]
          : blank
            ? [100, 100, 100, 100, 100]
            : [150, 150, 100, 100, 100],
        language
          ? [7, 7, 7, 7, 7]
          : blank
            ? [60, 60, 60, 60, 60]
            : [100, 100, 70, 65, 65],
      ),
      modules: {
        studio: i === 0 || language,
        languageExam: i === 0 || language,
        cs408Tools: i < 2,
        cet6: i === 0,
        schoolComparison: i < 2,
      },
      examMilestones: [],
      targetChoices: blank
        ? []
        : ['第一志愿方向 A', '备选方向 B'].map((title) => ({
            title,
            note: '填写考试科目与分数要求',
            reminder: '核对报名条件和最新招生目录',
          })),
    },
  }
}
export const presets = [
  preset(0, 'general_postgrad_lang', '通用考研 + 语言双线'),
  preset(1, 'general_postgrad', '纯考研 / 统考四科'),
  preset(2, 'general_language', '纯语言冲刺（雅思/托福）'),
  preset(3, 'blank_custom', '空白自由定制'),
]
export const defaults = presets[0]
const updatedAt = '2025-01-01T00:00:00Z'
export const quickLinks: Entities['quickLinks'][] = []
export const adminMilestones: Entities['adminMilestones'][] = [
  '核对报考资格',
  '完成报名缴费',
  '确认考点与路线',
  '打印准考证',
].map((title, i) => ({
  title,
  id: 'general-' + i,
  detail: [
    '对照简章逐项确认材料',
    '检查支付状态并保存回执',
    '预估通勤时间，准备备用路线',
    '检查证件原件与入场时间',
  ][i],
  status: 'todo',
  notes: '',
  evidenceMediaIds: [],
  targetMonth: [1, 9, 11, 12][i],
  updatedAt,
}))
function book(
  n: number,
  title: string,
  subject: StudyPack['subject'],
  rule: string,
  trap: string,
  items: [StudyQuestion['type'], string, string, string, string[]?][],
): StudyPack {
  const id = 'example-' + n
  return {
    id,
    subject,
    title,
    version: '1.0.0',
    updatedAt,
    isBuiltIn: true,
    roadmap: [
      { step: '先测', detail: '遮住答案完成前三题，圈出不确定的条件。' },
      { step: '迁移', detail: '用一个反例解释陷阱，再独立完成最后两题。' },
    ],
    cheatSheet: [{ title: '判断依据', markdown: rule, traps: [trap] }],
    quickRecall: [{ term: title, cue: rule }],
    questions: items.map(([type, promptText, answer, point, options], i) => ({
      id: id + '-' + i,
      type,
      promptText,
      acceptedAnswers: answer ? [answer] : [],
      modelAnswer: '==' + point + '==',
      scoringPoints: [point],
      options: options ?? [],
      pageRef: '例 ' + (i + 1),
    })),
  }
}
export const studyPacks = [
  book(
    1,
    '概率入门 · 缩小样本空间',
    'math',
    '条件概率的分母是==已知事件的概率==，须大于零。',
    '互斥且概率非零的事件不独立。',
    [
      [
        'single_choice',
        '公平骰子已知为偶数，点数为 4 的概率？',
        '1/3',
        '偶数有 2、4、6 三种等可能结果',
        ['1/6', '1/3', '1/2'],
      ],
      [
        'true_false',
        '两次独立抛硬币，第一次正面会改变第二次的分布。',
        '错误',
        '独立事件的条件概率等于原概率',
        ['正确', '错误'],
      ],
      [
        'fill_blank',
        '十张票中三张中奖，抽走一张未中奖票后，余下中奖概率为几分之几？用最简分数。',
        '1/3',
        '剩余 9 张，中奖 3 张',
      ],
      [
        'subjective',
        '用骰子解释互斥与独立的区别。',
        '',
        '奇数与偶数不能同时出现，交集概率为零，小于边际概率之积',
      ],
      [
        'code_rewrite',
        '写出根据命中数与样本数计算频率的函数，考虑空样本。',
        '',
        '先检查 n > 0，再返回 hits / n，否则报告无样本',
      ],
    ],
  ),
  book(
    2,
    '有序查找 · 区间边界',
    'cs408',
    '在有序数组中找第一个不小于目标的元素，始终维护==左闭右开==区间。',
    '右端点初值是长度，不能直接访问。',
    [
      [
        'single_choice',
        '在 [1,3,3,7] 中查找首个 3 的下标，从零计。',
        '1',
        '重复值取最左位置',
        ['1', '2', '3'],
      ],
      [
        'true_false',
        '目标大于全部元素时插入点是数组长度。',
        '正确',
        '右端点允许等于长度',
        ['正确', '错误'],
      ],
      ['fill_blank', '空数组的插入下标是多少？', '0', '左右端点初值均为零'],
      [
        'subjective',
        '为什么中点小于目标时左端点要加一？',
        '',
        '中点已被排除，跳过它保证区间严格缩小',
      ],
      [
        'code_rewrite',
        '手写 lower_bound 的循环并说明复杂度。',
        '',
        'while l < r: m=(l+r)//2；若 a[m]<x 则 l=m+1，否则 r=m。返回 l，时间 O(log n)',
      ],
    ],
  ),
]
