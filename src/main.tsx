import { isOpen, dbName } from '@edition'
import { PlanContext, viewPlan } from './common'
import { profileFor } from './domain/scheduleEngine'
import { Studio } from './Studio'
import { Scores } from './Scores'
import { Admin } from './Admin'
import { StudyHub } from './StudyHub'
import { WrongPool } from './WrongPool'
import { useEffect, useState, useMemo } from 'react'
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
import { buildSchedule } from './domain/scheduleEngine'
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
  const extra = {
    speakingRecordings: await db.records('speakingRecordings').toArray(),
    writingDrafts: await db.records('writingDrafts').toArray(),
    mockKaoyan: await db.records('mockKaoyan').toArray(),
    mockIelts: await db.records('mockIelts').toArray(),
    mockCet6: await db.records('mockCet6').toArray(),
    adminMilestones: await db.records('adminMilestones').toArray(),
    quickLinks: await db.records('quickLinks').toArray(),
  }
  return { config, logs, reviews, wrong, packs, attempts, ...extra }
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
    }
  }, [])
  const config = data?.config
  const theme = config?.preferences.themeMode
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  const schedule = useMemo(() => buildSchedule(config), [config])
  if (!data || !config)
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
  function go(value: string) {
    if (schedule.days.some((day) => day.date === value)) {
      sessionStorage.setItem('date', value)
      change(value)
      navigate(0)
    }
  }
  const model: Model = {
    config,
    logs: data.logs,
    reviews: data.reviews,
    schedule,
    go,
    fail,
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
    </PlanContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
