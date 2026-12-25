import { isOpen, dbName } from '@edition'
import { PlanContext, viewPlan, localDay, quota } from './common'
import { profileFor, buildSchedule, summarize } from './domain/scheduleEngine'
import {
  actualMinutesTotal,
  applyAdaptiveReschedule,
  evaluateScheduleEvent,
  loadAnchor,
  saveAnchor,
  type RescheduleAnchor,
  type ScheduleEventKind,
} from './domain/rescheduleEngine'
import {
  drawFromShuffleBag,
  evaluateMilestones,
  loadCompanionState,
  saveCompanionState,
  type CompanionMode,
  type CompanionScene,
  type CompanionState,
  type EarnedMilestone,
  type MilestoneDef,
} from './domain/companionEngine'
import { ExLibrisModal, SealsDrawer } from './Companion'
import { Studio } from './Studio'
import { Scores } from './Scores'
import { Admin } from './Admin'
import { StudyHub } from './StudyHub'
import { WrongPool } from './WrongPool'
import { useEffect, useState, useMemo, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { liveQuery } from 'dexie'
import {
  BookOpen,
  CalendarDays,
  Timer,
  Library,
  NotebookPen,
  Mic,
  GraduationCap,
  Database,
  Printer,
} from 'lucide-react'
import { db } from './storage/db'
import type { Subject } from './domain/timerEngine'
import { Clock } from './Clock'
import { Today } from './Today'
import { Planner } from './Planner'
import { home, pad, fmt, type Model } from './common'
import './styles/tokens.css'
import './styles/print.css'

const titles = [
  '今日作战台',
  '全景排程',
  '考场计时',
  '复习刷题',
  '错题池',
  '口语写作',
  '模考择校',
  '考务备份',
]
const icons = [
  BookOpen,
  CalendarDays,
  Timer,
  Library,
  NotebookPen,
  Mic,
  GraduationCap,
  Database,
]
const anchorStorageKey = dbName + '.reschedule.v2'
const companionStorageKey = dbName + '.companion.v2'

async function read() {
  const config = await db.settings()
  const logs = Object.fromEntries(
    (await db.records('dailyLogs').toArray()).map((l) => [l.date, l]),
  )
  const reviews = Object.fromEntries(
    (await db.records('weeklyReviews').toArray()).map((r) => [r.weekNumber, r]),
  )
  const wrong = await db.records('wrongItems').toArray()
  const packs = await db.records('studyPacks').toArray()
  const attempts = await db.records('studyAttempts').toArray()
  const timerSessions = await db.records('timerSessions').toArray()
  const extra = {
    speakingRecordings: await db.records('speakingRecordings').toArray(),
    writingDrafts: await db.records('writingDrafts').toArray(),
    mockKaoyan: await db.records('mockKaoyan').toArray(),
    mockIelts: await db.records('mockIelts').toArray(),
    mockCet6: await db.records('mockCet6').toArray(),
    adminMilestones: await db.records('adminMilestones').toArray(),
    quickLinks: await db.records('quickLinks').toArray(),
  }
  return {
    config,
    logs,
    reviews,
    wrong,
    packs,
    attempts,
    timerSessions,
    ...extra,
  }
}

function App() {
  const [data, set] = useState<Awaited<ReturnType<typeof read>>>()
  const [error, warn] = useState(''),
    [cached, cache] = useState('准备离线缓存…')
  const [date, change] = useState(() => sessionStorage.getItem('date') ?? '')
  const [selected, select] = useState(
    () => Number(sessionStorage.getItem('page')) || 0,
  )
  const [guide, showGuide] = useState(
    isOpen && !localStorage.getItem(dbName + '.guide'),
  )
  const [queue, setQueue] = useState({ initial: 3, target: '' })
  const [anchor, setAnchor] = useState<RescheduleAnchor>(() =>
    loadAnchor(anchorStorageKey),
  )
  const [companion, setCompanion] = useState<CompanionState>(() =>
    loadCompanionState(companionStorageKey),
  )
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const [pendingSeal, setPendingSeal] = useState<{
    milestone: MilestoneDef
    earned: EarnedMilestone
  } | null>(null)
  const [openSealModal, setOpenSealModal] = useState(false)
  const [openSealsDrawer, setOpenSealsDrawer] = useState(false)

  function showToast(msg: string | null) {
    if (!msg) return
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2400)
  }

  function updateAnchor(next: RescheduleAnchor) {
    setAnchor(next)
    saveAnchor(anchorStorageKey, next)
  }

  function updateCompanion(next: CompanionState) {
    setCompanion(next)
    saveCompanionState(companionStorageKey, next)
  }

  function pool(initial: number, target = '') {
    setQueue({ initial, target })
    navigate(4)
  }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        navigate(3)
        requestAnimationFrame(() =>
          document.getElementById('global-search')?.focus(),
        )
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const [subject, bind] = useState<Subject>('math')
  const [hour, time] = useState(new Date().getHours())
  const fail = (e: unknown) =>
    warn('本地读写失败，请检查存储空间并刷新。' + String(e))

  useEffect(() => {
    const sub = liveQuery(read).subscribe({ next: set, error: fail })
    const interval = setInterval(() => time(new Date().getHours()), 15000)
    if (import.meta.env.PROD && navigator.serviceWorker)
      navigator.serviceWorker
        .register('./sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then(() => cache('离线缓存就绪'))
        .catch(() => cache('缓存失败，请联网重试'))
    else cache('离线缓存需生产构建和安全环境')
    return () => {
      sub.unsubscribe()
      clearInterval(interval)
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
    }
  }, [])

  const config = data?.config
  const theme = config?.preferences.themeMode
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const baseSchedule = useMemo(() => buildSchedule(config), [config])
  const todayIso = localDay()
  const adaptive = useMemo(
    () =>
      config
        ? applyAdaptiveReschedule(
            baseSchedule,
            config,
            anchor,
            data?.logs ?? {},
            todayIso,
          )
        : undefined,
    [baseSchedule, config, anchor, data?.logs, todayIso],
  )
  const schedule = adaptive?.schedule ?? baseSchedule

  if (!data || !config || !adaptive)
    return <p role="status">{error || '正在读取本地计划…'}</p>

  const profile = profileFor(config)
  const d =
    schedule.days.find((day) => day.date === date) ??
    schedule.days.find((day) => day.date === home(profile)) ??
    schedule.days[0]
  const plan = viewPlan(profile, d.weekNumber, schedule.weeks.length)
  const page = selected === 5 && !plan.modules.studio ? 0 : selected
  const peak = Math.max(1, ...schedule.monthly.map((m) => m.total))

  function navigate(i: number) {
    sessionStorage.setItem('page', String(i))
    select(i)
    window.scrollTo(0, 0)
  }

  function emitCompanion(
    scene: CompanionScene,
    slots: Record<string, string> = {},
  ) {
    const drawn = drawFromShuffleBag(companion, scene, { slots })
    if (drawn.nextState !== companion) updateCompanion(drawn.nextState)
    showToast(drawn.message)
  }

  function checkMilestones(rescheduledNow = false) {
    const activeDay =
      schedule.days.find((x) => x.date === d.date) ?? schedule.days[0]
    const activeLog = data!.logs[d.date]
    const planned = summarize([quota(activeDay, activeLog)]).total
    const actual = actualMinutesTotal(activeLog)
    const res = evaluateMilestones(companion, {
      logs: data!.logs,
      timerSessions: data!.timerSessions,
      todayDate: d.date,
      todayPlannedMinutes: planned,
      todayActualMinutes: actual,
      rescheduledNow,
    })
    if (res.newlyUnlocked.length) {
      updateCompanion(res.nextState)
      if (res.highlight && res.highlightEarned) {
        setPendingSeal({
          milestone: res.highlight,
          earned: res.highlightEarned,
        })
      }
    }
  }

  function dispatchSchedule(
    kind: ScheduleEventKind,
    targetDate = d.date,
    switchToToday = false,
  ) {
    const decision = evaluateScheduleEvent({
      kind,
      currentViewDate: d.date,
      targetDate,
      anchor,
      config: config!,
      logs: data!.logs,
      todayDate: todayIso,
      currentSchedule: schedule,
    })
    if (decision.nextAnchor !== anchor) updateAnchor(decision.nextAnchor)
    if (decision.nextViewDate && decision.nextViewDate !== d.date) {
      sessionStorage.setItem('date', decision.nextViewDate)
      change(decision.nextViewDate)
    }
    if (switchToToday) navigate(0)
    if (decision.rejected) {
      showToast(decision.reason)
    } else if (decision.shouldReschedule && kind === 'setPlanStartDate') {
      checkMilestones(true)
      emitCompanion('reschedule', {
        startDate: decision.nextAnchor.planStartDate,
      })
    } else if (decision.shouldReschedule && kind === 'toggleAutoSync') {
      showToast(decision.reason)
    }
    return decision
  }

  function go(value: string) {
    if (schedule.days.some((day) => day.date === value)) {
      dispatchSchedule('browseDate', value, true)
    }
  }

  function handleProgressAction(info: {
    actionType: 'check_in' | 'fallback_on'
    subjectLabel?: string
    deltaMinutes?: number
    todayPct?: number
  }) {
    if (info.actionType === 'fallback_on') {
      emitCompanion('fallback')
    } else {
      emitCompanion('checkIn', {
        subject: info.subjectLabel ?? '当前科目',
        minutes:
          info.deltaMinutes && info.deltaMinutes > 0
            ? String(info.deltaMinutes)
            : '新',
        todayPct: String(info.todayPct ?? 0),
      })
    }
    checkMilestones(false)
  }

  function handleCompanionMode(mode: CompanionMode) {
    updateCompanion({ ...companion, mode })
    if (mode === 'muted') {
      setPendingSeal(null)
      setOpenSealModal(false)
    }
  }

  const model: Model = {
    config,
    logs: data.logs,
    reviews: data.reviews,
    schedule,
    go,
    fail,
    anchor,
    adaptive,
    dispatchSchedule,
    companion,
    pendingSeal,
    onDismissSeal: () => {
      setPendingSeal(null)
      setOpenSealModal(false)
    },
    onOpenSeals: () => setOpenSealsDrawer(true),
    onCompanionChange: updateCompanion,
    onCompanionModeChange: handleCompanionMode,
    onProgressAction: handleProgressAction,
  }

  return (
    <PlanContext.Provider value={plan}>
      <header>
        <div>
          <div className="imprint">{profile.subtitle}</div>
          <h1>{profile.title}</h1>
          <div className="themes">
            {(['light', 'eye', 'dark'] as const).map((t, i) => (
              <button
                key={t}
                aria-pressed={theme === t}
                onClick={() =>
                  db.config
                    .update(1, {
                      'preferences.themeMode': t,
                      updatedAt: new Date().toISOString(),
                    })
                    .catch(fail)
                }
              >
                {['亮色', '护眼', '深色'][i]}
              </button>
            ))}
          </div>
        </div>
        <div className="scale">
          <div className="line">
            <strong>{plan.custom ? '周期计划负荷' : '全年计划负荷'}</strong>
            <small>单位 · 小时</small>
          </div>
          <div
            className="bars"
            style={{
              gridTemplateColumns:
                'repeat(' + schedule.monthly.length + ', minmax(28px,1fr))',
            }}
          >
            {schedule.monthly.map((m, i) => (
              <button
                key={i}
                aria-pressed={d.date.startsWith(schedule.months[i].monthKey)}
                aria-label={
                  (m.monthKey ?? i + 1) + ' 月 ' + fmt(m.total) + ' 小时'
                }
                title={
                  (m.monthKey ? m.monthKey + ' · ' : '') +
                  fmt(m.total) +
                  ' 小时'
                }
                onClick={() => go(schedule.months[i].start)}
              >
                <i style={{ height: (m.total / peak) * 42 + 'px' }} />
                {m.monthKey && (!i || m.monthKey.endsWith('-01')) ? (
                  <span>
                    {m.monthKey.slice(2, 4)}/{m.monthKey.slice(5)}
                  </span>
                ) : (
                  (m.monthKey?.slice(5) ?? pad(i + 1))
                )}
              </button>
            ))}
          </div>
        </div>
        <div className="annual">
          <div>
            <b aria-live="polite">{fmt(schedule.annual.total)}</b> h
          </div>
          <small>
            {plan.custom
              ? config.reviewEndDate
              : config.reviewEndDate.slice(5).replace('-', '.')}{' '}
            复习收官　/　{plan.custom ? '全周期' : '全年计划'}
          </small>
        </div>
      </header>
      {error && (
        <p role="alert" className="warning">
          {error}
        </p>
      )}
      {config.allowOutOfRangeOverride && (
        <div className="warning">已开启自定义考期覆盖</div>
      )}
      {guide && (
        <div className="tools welcome">
          <strong>通用模板就绪</strong>
          <button
            onClick={() => {
              navigate(1)
              requestAnimationFrame(() =>
                document.getElementById('plan-studio')?.scrollIntoView(),
              )
            }}
          >
            立即定制我的方案 / 导入 CSV·JSON·AI 方案
          </button>
          <button
            onClick={() => {
              showGuide(false)
              localStorage.setItem(dbName + '.guide', '1')
            }}
          >
            收起
          </button>
        </div>
      )}
      <div className="spread">
        <nav aria-label="索引">
          {icons.map((Icon, i) =>
            i === 5 && !plan.modules.studio ? null : (
              <button
                key={i}
                id={'nav' + i}
                aria-current={page === i ? 'page' : undefined}
                onClick={() => (i === 4 ? pool(3) : navigate(i))}
              >
                <Icon />
                {titles[i]}
              </button>
            ),
          )}
          <button onClick={() => window.print()}>
            <Printer />
            打印
          </button>
        </nav>
        {page === 0 && (
          <Today
            adminMilestones={data.adminMilestones}
            wrong={data.wrong.filter((w) => plan.enabled.includes(w.subject))}
            pool={pool}
            key={d.date}
            {...model}
            d={d}
            hour={hour}
            onOpenSealModal={() => setOpenSealModal(true)}
            start={(s) => {
              bind(s)
              navigate(2)
            }}
          />
        )}
        {page === 1 && <Planner {...model} />}
        <Clock
          {...model}
          visible={page === 2}
          d={d}
          hour={hour}
          subject={plan.enabled.includes(subject) ? subject : plan.enabled[0]}
          onSettled={(subjectName, minutes) => {
            emitCompanion('timerDone', {
              subject: subjectName,
              minutes: String(Math.round(minutes)),
            })
            checkMilestones(false)
          }}
        />
        {page === 3 && (
          <StudyHub
            {...data}
            date={d.date}
            fail={fail}
            jump={(id) => pool(3, id)}
          />
        )}
        {page === 4 && (
          <WrongPool {...queue} date={d.date} wrong={data.wrong} fail={fail} />
        )}
        {page === 5 && <Studio {...data} fail={fail} />}
        {page === 6 && <Scores {...data} date={d.date} fail={fail} />}
        {page === 7 && (
          <Admin {...data} {...model} week={d.weekNumber} cached={cached} />
        )}
      </div>
      <footer>本地存储正常　/　{cached}</footer>
      {toast && (
        <div className="toast-pill" role="status">
          {toast}
        </div>
      )}
      {openSealModal && pendingSeal && (
        <ExLibrisModal
          milestone={pendingSeal.milestone}
          earned={pendingSeal.earned}
          onClose={() => {
            setOpenSealModal(false)
            setPendingSeal(null)
          }}
        />
      )}
      {openSealsDrawer && (
        <SealsDrawer
          state={companion}
          onChangeMode={handleCompanionMode}
          onClose={() => setOpenSealsDrawer(false)}
        />
      )}
    </PlanContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
