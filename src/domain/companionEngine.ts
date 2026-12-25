import { addDays } from './scheduleEngine'
import { actualMinutesTotal } from './rescheduleEngine'
import type { Log } from './stallDetector'
import type { Entities } from '../types/schema'

export const ROUTINE_TOAST_COOLDOWN_MS = 20 * 60 * 1000 // 20 分钟防刷屏

export type CompanionMode = 'standard' | 'minimal' | 'muted'
export type CompanionScene =
  | 'greeting'
  | 'checkIn'
  | 'fallback'
  | 'timerDone'
  | 'reschedule'
  | 'methodTip'
  | 'lateNight'

export interface MilestoneDef {
  id: string
  emoji: string
  sealTitle: string
  subtitle: string
  quote: string
  priority: number
}

export interface EarnedMilestone {
  id: string
  earnedDate: string
  statLabel: string
}

export interface CompanionState {
  mode: CompanionMode
  bags: Record<string, number[]>
  lastIndex: Record<string, number>
  earned: Record<string, EarnedMilestone>
  lastRoutineToastMs: number
  cachedGreetingBucket: string
  cachedGreetingText: string
}

export const MILESTONE_CATALOG: readonly MilestoneDef[] = [
  {
    id: 'first_checkin',
    emoji: '🏅',
    sealTitle: '启程之印',
    subtitle: '完成首日有效学习打卡',
    quote: '千里长卷，已落下第一枚清晰注脚。',
    priority: 10,
  },
  {
    id: 'timer_first',
    emoji: '🎯',
    sealTitle: '首场定心',
    subtitle: '完成首次考场或专注计时结算',
    quote: '把注意力安放在当下这一段，节奏就真正属于你了。',
    priority: 20,
  },
  {
    id: 'reschedule_first',
    emoji: '🌅',
    sealTitle: '掌舵自如',
    subtitle: '首次按自身节奏校准计划起点',
    quote: '计划为学习者服务，按自己步调校准同样是一种笃定。',
    priority: 25,
  },
  {
    id: 'first_full_day',
    emoji: '✨',
    sealTitle: '日拱一卒',
    subtitle: '单日达成全部计划配额（100%）',
    quote: '今天交出了一份干净踏实的答卷，合上书本好好歇会儿。',
    priority: 30,
  },
  {
    id: 'streak_3',
    emoji: '🌿',
    sealTitle: '三日成韵',
    subtitle: '连续 3 天留下学习足迹',
    quote: '起势最难，你已经稳稳走过了最初的磨合期。',
    priority: 40,
  },
  {
    id: 'hours_10',
    emoji: '☕',
    sealTitle: '十时初成',
    subtitle: '累计有效实学满 10 小时',
    quote: '十小时的静水深流，足以让新知识生出最初的骨架。',
    priority: 50,
  },
  {
    id: 'streak_7',
    emoji: '📖',
    sealTitle: '七日成章',
    subtitle: '连续 7 天保持稳定节奏',
    quote: '完整走完一周，习惯已悄然成为最省力的推进器。',
    priority: 60,
  },
  {
    id: 'streak_14',
    emoji: '🧭',
    sealTitle: '半月守常',
    subtitle: '连续 14 天不疾不徐',
    quote: '半月如一的定力，比任何冲刺都更值得信赖。',
    priority: 70,
  },
  {
    id: 'hours_50',
    emoji: '📜',
    sealTitle: '五十积微',
    subtitle: '累计有效实学满 50 小时',
    quote: '五十小时的沉淀，已经能听见思路逐渐清亮的声音。',
    priority: 80,
  },
  {
    id: 'streak_30',
    emoji: '🏆',
    sealTitle: '满月藏书',
    subtitle: '累计完成 30 个有效学习日',
    quote: '三十页专注记录，为你铺就了一条从容长跑的底气。',
    priority: 90,
  },
  {
    id: 'hours_100',
    emoji: '🌟',
    sealTitle: '百时见山',
    subtitle: '累计有效实学满 100 小时',
    quote: '百小时稳扎稳打，群山轮廓已在脚下渐次清晰。',
    priority: 100,
  },
]

export const COMPANION_TEMPLATES: Record<CompanionScene, readonly string[]> = {
  greeting: [
    '🌿 {timeGreeting}，今天处在「{phase}」，先从最顺手的一小块开始就很好。',
    '📖 {timeGreeting}，把书摊开的那一刻，今天就已经赢了一半。',
    '☕ {timeGreeting}，倒杯温水，挑一个 25 分钟的小目标慢慢进入状态。',
    '✨ {timeGreeting}，不需要一口气做完所有事，先点亮今天的第一科。',
    '🧭 {timeGreeting}，当前阶段「{phase}」，稳住手感比追求极限更长久。',
    '🍃 {timeGreeting}，给自己留出呼吸感，按节奏推进每一段就好。',
    '🌅 {timeGreeting}，新的一页已翻开，愿今天的思路清亮又顺滑。',
    '🎯 {timeGreeting}，聚焦当下这一章，把模糊的地方理清一点就是收获。',
    '📖 {timeGreeting}，纸质题做完随手记下实学分钟，进度会自动为你铺好前路。',
    '🌿 {timeGreeting}，长跑最美的是匀速前行，今天也轻装上阵吧。',
    '✨ {timeGreeting}，距离复习收官还有 {daysToReview} 天，每天扎实一小步就很从容。',
    '☕ {timeGreeting}，把难啃的题拆成两小段，先拿下前半段就值得鼓励。',
  ],
  checkIn: [
    '✨ 「{subject}」又添 {minutes} 分钟，今天已完成 {todayPct}%，节奏很稳。',
    '🌿 记下一笔「{subject}」，每多理解一个小点都在替未来省力。',
    '📖 「{subject}」稳步推进中，今日累计已达 {todayPct}%，做得很扎实。',
    '🎯 刚给「{subject}」添了新进度，顺手活动一下肩颈再继续吧。',
    '☕ 「{subject}」实学入账，不疾不徐的手感最适合长线备考。',
    '🍃 清晰落下一笔「{subject}」，专注过的每一分钟都会算数。',
    '✨ 「{subject}」进度 +{minutes}m，保持这份笃定，已经非常棒了。',
    '🌿 「{subject}」又往前挪了一格，累了就喝口水歇两分钟。',
    '📖 「{subject}」稳稳收口，记得把卡壳的那一道放进错题池留痕。',
    '🧭 今日进度来到 {todayPct}%，「{subject}」的积累正在悄悄发芽。',
  ],
  fallback: [
    '☕ 已切到 60m 保底模式，忙碌日守住手感就是最好的安排。',
    '🌿 轻装上阵也很明智，保底 60 分钟不断档，明天状态会更饱满。',
    '🍃 给今天留一点弹性，完成核心小热身就已经很棒了。',
    '✨ 懂得在忙日降载，才是能跑完长跑的成熟节奏。',
    '📖 保底 60m 已就位，先收下这几小段，其余交给明天的自己。',
    '☕ 节奏有张有弛才走得远，今天轻盈过关就好。',
    '🌿 守住 60 分钟底盘，连续感没有断，心情也会更松弛。',
    '🧭 保底模式已开启，专注核心手感，不必给自己加压。',
  ],
  timerDone: [
    '🎯 刚刚稳稳专注了 {minutes} 分钟「{subject}」，这一段含金量十足！',
    '✨ {minutes} 分钟计时入账，起身远眺 20 秒，让大脑把刚学的整理归档。',
    '🌿 完整收官一场 {minutes} 分钟的「{subject}」专注，手感越来越顺了。',
    '☕ 「{subject}」{minutes} 分钟已落袋，喝口水喘口气，你配得上一次小休。',
    '📖 一场漂亮的 {minutes} 分钟定心练习，已经自动写入今日进度。',
    '🍃 {minutes} 分钟沉心投入，比漫无目的耗两小时更有效率。',
    '🏅 「{subject}」计时结算完成，稳稳把这一段收入囊中。',
    '🧭 专注 {minutes} 分钟收尾漂亮，顺手把刚才最关键的一点记进笔记吧。',
  ],
  reschedule: [
    '🌅 计划起点已校准为 {startDate}，后续日程已按你的步调重新铺平。',
    '🧭 日程表已温和更新，每一步都留足了余量，放心按新节奏推进。',
    '🌿 已按最新起点 {startDate} 排好前路，从今天这一页从容开始吧。',
    '✨ 日程微调完成，计划会跟着你的真实步调走，而不是反过来催促你。',
    '📖 新的排程坐标已就位，顺手看看今日配额，先拿下一小块就好。',
    '🍃 时间轴已按你的选择对齐，轻装起步，步步清晰。',
    '☕ 排程校准完毕，所有历史记录都原封不动为你好好留着。',
    '🎯 已同步最新日程安排，接下来只需专注眼前这一科。',
  ],
  methodTip: [
    '📖 小贴士：卡壳超过 10 分钟，先标出卡点看一眼思路，过两天闭卷重算一遍最省时。',
    '🌿 小贴士：容易混淆的概念，用自己的话写一句「一句话区别」比抄整页更牢。',
    '☕ 小贴士：英语真题精读完，挑 3 个地道表达念出声，记忆留存会高很多。',
    '🎯 小贴士：做纸质卷时顺手开本机考场计时，考场时间感会在不知不觉中练出来。',
    '✨ 小贴士：晚上合书前花 2 分钟回看今天标记的 1 道错题，睡一觉记忆更稳固。',
    '🧭 小贴士：遇到状态低谷，先做 10 分钟最熟悉的旧题热身，大脑很快就能热起来。',
    '🍃 小贴士：每周末只写下「下周只改一件事」，小改动复利起来威力惊人。',
    '📖 小贴士：背单词追求高频多次见面，模糊的标上 D+2 交给间隔回顾去记就行。',
    '🌿 小贴士：长难句先找主干谓语，再挂修饰成分，阅读速度会明显轻快起来。',
    '☕ 小贴士：学完 45–60 分钟起身走 3 分钟，比硬撑两小时吸收率更高。',
  ],
  lateNight: [
    '🌙 夜色已深，留出晚间休息放松时间，明早思路会更清亮。',
    '🌙 今晚辛苦啦，留出晚间休息，把剩下的交给明早清醒的大脑。',
    '✨ 留出晚间休息，睡前不补时长，充分睡眠本来就是高效备考的一部分。',
    '🍃 夜深了，合上书本让今天的记忆在睡眠里悄悄巩固吧。',
    '🌙 今天的份量已经足够，安心休息，明天继续稳稳前行。',
    '☕ 晚间留白能帮明天提速，祝你今夜好眠。',
    '🌿 备考是长跑不是熬夜赛，早点歇息才更有底气。',
    '🌙 今晚就到这里吧，你已经做得很好了。',
  ],
}

export function initialCompanionState(): CompanionState {
  return {
    mode: 'standard',
    bags: {},
    lastIndex: {},
    earned: {},
    lastRoutineToastMs: 0,
    cachedGreetingBucket: '',
    cachedGreetingText: '',
  }
}

export function loadCompanionState(storageKey: string): CompanionState {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return initialCompanionState()
    const j = JSON.parse(raw) as Partial<CompanionState>
    const mode: CompanionMode =
      j.mode === 'minimal' || j.mode === 'muted' ? j.mode : 'standard'
    return {
      mode,
      bags: j.bags && typeof j.bags === 'object' ? j.bags : {},
      lastIndex:
        j.lastIndex && typeof j.lastIndex === 'object' ? j.lastIndex : {},
      earned: j.earned && typeof j.earned === 'object' ? j.earned : {},
      lastRoutineToastMs: Number(j.lastRoutineToastMs) || 0,
      cachedGreetingBucket: String(j.cachedGreetingBucket ?? ''),
      cachedGreetingText: String(j.cachedGreetingText ?? ''),
    }
  } catch {
    return initialCompanionState()
  }
}

export function saveCompanionState(storageKey: string, state: CompanionState) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch {
    // ignore storage errors
  }
}

export function timeBucketOf(hour: number): string {
  if (hour >= 5 && hour < 11) return 'morning'
  if (hour >= 11 && hour < 14) return 'noon'
  if (hour >= 14 && hour < 18) return 'afternoon'
  if (hour >= 18 && hour < 22) return 'evening'
  return 'night'
}

export function timeGreetingOf(hour: number): string {
  if (hour >= 5 && hour < 11) return '早安'
  if (hour >= 11 && hour < 14) return '午安'
  if (hour >= 14 && hour < 18) return '下午好'
  if (hour >= 18 && hour < 22) return '晚上好'
  return '夜深了'
}

function interpolate(tpl: string, slots: Record<string, string>): string {
  let out = tpl
  for (const [k, v] of Object.entries(slots)) {
    out = out.replaceAll(`{${k}}`, v)
  }
  return out
}

export function drawFromShuffleBag(
  state: CompanionState,
  scene: CompanionScene,
  options: {
    slots?: Record<string, string>
    rng?: () => number
    force?: boolean
    nowMs?: number
  } = {},
): { message: string | null; nextState: CompanionState } {
  const { slots = {}, rng = Math.random, force = false, nowMs = Date.now() } =
    options
  if (state.mode === 'muted' && !force) return { message: null, nextState: state }
  if (
    state.mode === 'minimal' &&
    !force &&
    (scene === 'checkIn' || scene === 'timerDone')
  ) {
    return { message: null, nextState: state }
  }
  if (
    !force &&
    scene === 'checkIn' &&
    state.lastRoutineToastMs > 0 &&
    nowMs - state.lastRoutineToastMs < ROUTINE_TOAST_COOLDOWN_MS
  ) {
    return { message: null, nextState: state }
  }

  const pool = COMPANION_TEMPLATES[scene]
  const nextBags: Record<string, number[]> = { ...state.bags }
  const nextLast: Record<string, number> = { ...state.lastIndex }
  let bag = [...(nextBags[scene] ?? [])]
  if (!bag.length) {
    bag = Array.from({ length: pool.length }, (_, i) => i)
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[bag[i], bag[j]] = [bag[j], bag[i]]
    }
    const prev = nextLast[scene]
    if (prev !== undefined && bag.length > 1 && bag[0] === prev) {
      const swapIdx = 1 + Math.floor(rng() * (bag.length - 1))
      ;[bag[0], bag[swapIdx]] = [bag[swapIdx], bag[0]]
    }
  }
  const picked = bag.shift()!
  nextBags[scene] = bag
  nextLast[scene] = picked

  const message = interpolate(pool[picked], slots)
  return {
    message,
    nextState: {
      ...state,
      bags: nextBags,
      lastIndex: nextLast,
      lastRoutineToastMs:
        scene === 'checkIn' ? nowMs : state.lastRoutineToastMs,
    },
  }
}

export function dailyGreetingMessage(
  state: CompanionState,
  params: {
    date: string
    hour: number
    phase: string
    daysToReview: number
    refresh?: boolean
    rng?: () => number
  },
): { message: string | null; nextState: CompanionState } {
  if (state.mode === 'muted') return { message: null, nextState: state }
  const bucket = `${params.date}:${timeBucketOf(params.hour)}`
  if (
    !params.refresh &&
    state.cachedGreetingBucket === bucket &&
    state.cachedGreetingText
  ) {
    return { message: state.cachedGreetingText, nextState: state }
  }
  const scene: CompanionScene = params.refresh
    ? 'methodTip'
    : params.hour >= 22 || params.hour < 5
      ? 'lateNight'
      : 'greeting'
  const drawn = drawFromShuffleBag(state, scene, {
    slots: {
      timeGreeting: timeGreetingOf(params.hour),
      phase: params.phase,
      daysToReview: String(Math.max(0, params.daysToReview)),
    },
    rng: params.rng,
    force: true,
  })
  const text = drawn.message ?? ''
  return {
    message: text,
    nextState: {
      ...drawn.nextState,
      cachedGreetingBucket: bucket,
      cachedGreetingText: text,
    },
  }
}

export function computeActiveStreak(
  logs: Record<string, Log>,
  anchorDate: string,
): number {
  const active = (d: string) => {
    const l = logs[d]
    if (!l) return false
    return (
      actualMinutesTotal(l) > 0 ||
      Object.values(l.completedSubjects).some(Boolean)
    )
  }
  let cursor = anchorDate
  if (!active(cursor)) {
    const prev = addDays(cursor, -1)
    if (!active(prev)) return 0
    cursor = prev
  }
  let streak = 0
  while (active(cursor) && streak < 400) {
    streak++
    cursor = addDays(cursor, -1)
  }
  return streak
}

export function evaluateMilestones(
  state: CompanionState,
  params: {
    logs: Record<string, Log>
    timerSessions?: Entities['timerSessions'][]
    todayDate: string
    todayPlannedMinutes: number
    todayActualMinutes: number
    rescheduledNow?: boolean
  },
): {
  highlight: MilestoneDef | null
  highlightEarned: EarnedMilestone | null
  newlyUnlocked: MilestoneDef[]
  nextState: CompanionState
} {
  const activeDays = new Set<string>()
  let cumulativeMinutes = 0
  for (const l of Object.values(params.logs)) {
    const m = actualMinutesTotal(l)
    cumulativeMinutes += m
    if (m > 0 || Object.values(l.completedSubjects).some(Boolean)) {
      activeDays.add(l.date)
    }
  }
  const streak = computeActiveStreak(params.logs, params.todayDate)
  const cumulativeHours = cumulativeMinutes / 60
  const completedTimers = (params.timerSessions ?? []).filter(
    (s) => s.status === 'completed',
  ).length

  const candidates: Record<string, string> = {}
  if (activeDays.size > 0)
    candidates.first_checkin = `${params.todayDate} · 启程第 1 天`
  if (completedTimers > 0)
    candidates.timer_first = `${params.todayDate} · 已结算 ${completedTimers} 场专注`
  if (params.rescheduledNow)
    candidates.reschedule_first = `${params.todayDate} · 已按个人步调校准起点`
  if (
    params.todayPlannedMinutes > 0 &&
    params.todayActualMinutes >= params.todayPlannedMinutes
  ) {
    candidates.first_full_day = `${params.todayDate} · 今日 ${Math.round(params.todayActualMinutes)}/${params.todayPlannedMinutes} min`
  }
  if (streak >= 3) candidates.streak_3 = `${params.todayDate} · 连续 ${streak} 天`
  if (streak >= 7) candidates.streak_7 = `${params.todayDate} · 连续 ${streak} 天`
  if (streak >= 14)
    candidates.streak_14 = `${params.todayDate} · 连续 ${streak} 天`
  if (activeDays.size >= 30)
    candidates.streak_30 = `${params.todayDate} · 累计 ${activeDays.size} 个有效日`
  if (cumulativeHours >= 10)
    candidates.hours_10 = `${params.todayDate} · 累计 ${cumulativeHours.toFixed(1)} h`
  if (cumulativeHours >= 50)
    candidates.hours_50 = `${params.todayDate} · 累计 ${cumulativeHours.toFixed(1)} h`
  if (cumulativeHours >= 100)
    candidates.hours_100 = `${params.todayDate} · 累计 ${cumulativeHours.toFixed(1)} h`

  const nextEarned: Record<string, EarnedMilestone> = { ...state.earned }
  const newlyUnlocked: MilestoneDef[] = []
  for (const def of MILESTONE_CATALOG) {
    if (candidates[def.id] && !nextEarned[def.id]) {
      nextEarned[def.id] = {
        id: def.id,
        earnedDate: params.todayDate,
        statLabel: candidates[def.id],
      }
      newlyUnlocked.push(def)
    }
  }
  if (!newlyUnlocked.length) {
    return { highlight: null, highlightEarned: null, newlyUnlocked: [], nextState: state }
  }
  newlyUnlocked.sort((a, b) => b.priority - a.priority)
  const top = newlyUnlocked[0]
  return {
    highlight: state.mode === 'muted' ? null : top,
    highlightEarned: state.mode === 'muted' ? null : nextEarned[top.id],
    newlyUnlocked,
    nextState: { ...state, earned: nextEarned },
  }
}
