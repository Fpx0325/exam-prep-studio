import { isOpen } from '@edition'
import { useState, useEffect, useRef } from 'react'
import {
  advance,
  modes,
  pause,
  readTimer,
  stages,
  startTimer,
  type Mode,
  type Subject,
  type Timer,
} from './domain/timerEngine'
import { summarize, type DayPlan } from './domain/scheduleEngine'
import { db } from './storage/db'
import { settle } from './storage/ledger'
import { usePlan, pad, quota, amount, type Model } from './common'

const key = isOpen ? 'studio.timer.v1' : 'study.timer.v1'
function format(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map(pad)
    .join(':')
}
let audio: AudioContext | undefined
function unlock() {
  if (window.AudioContext) {
    audio ??= new AudioContext()
    void audio.resume().catch(() => {})
  }
}
function chime() {
  if (!audio || audio.state !== 'running') return
  const tone = audio.createOscillator(),
    gain = audio.createGain(),
    now = audio.currentTime
  tone.frequency.value = 550
  gain.gain.setValueAtTime(0, now)
  gain.gain.linearRampToValueAtTime(0.09, now + 0.025)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6)
  tone.connect(gain).connect(audio.destination)
  tone.start()
  tone.stop(now + 0.65)
}
type Props = Pick<Model, 'config' | 'logs' | 'schedule' | 'fail' | 'go'> & {
  d: DayPlan
  subject: Subject
  visible: boolean
  hour: number
  onSettled?: (subjectName: string, minutes: number) => void
}
export function Clock({
  d,
  subject,
  visible,
  logs,
  schedule,
  config,
  hour,
  fail,
  go,
  onSettled,
}: Props) {
  const {
    names,
    enabled: subjects,
    profile,
    modules,
    custom: isCustom,
  } = usePlan()
  const [timer, set] = useState<Timer | null>(() =>
    JSON.parse(localStorage.getItem(key) ?? 'null'),
  )
  const [now, tick] = useState(Date.now)
  const [mode, choose] = useState<Mode>('daily'),
    [s, bind] = useState(subject)
  const [up, countUp] = useState(false),
    [custom, change] = useState<string | null>(null)
  const [mute, silence] = useState(() => localStorage.getItem('mute') === '1')
  const [notice, say] = useState(''),
    [busy, lock] = useState(false)
  const settling = useRef(false),
    last = useRef(-1)
  useEffect(() => {
    if (!timer && visible) {
      say('')
      bind(subject)
      choose('daily')
      change(null)
      countUp(false)
    }
  }, [subject, d.date, visible])
  const date = timer?.date ?? d.date
  const day = schedule.days.find((x) => x.date === date) ?? d,
    log = logs[date],
    q = quota(day, log)
  const remaining = Math.max(0, q[s] - (log?.actualMinutes[s] ?? 0))
  const minutes = up ? 0 : Number(custom ?? remaining)
  const active = timer?.mode ?? mode
  const parts =
    timer?.segments ??
    stages(mode, s, Number.isFinite(minutes * 60000) ? Math.max(0, minutes) : 0)
  const state = timer && readTimer(timer, now)
  const current = state?.index ?? 0
  const overtime =
    summarize(log ? [log.actualMinutes] : []).total +
      (state?.elapsed ?? 0) / 60000 >
    summarize([q]).total
  function persist(t: Timer | null) {
    if (t) localStorage.setItem(key, JSON.stringify(t))
    else localStorage.removeItem(key)
    tick(Date.now())
    set(t)
  }
  async function finish(t: Timer, abort = false) {
    if (settling.current) return
    settling.current = true
    lock(true)
    const time = Date.now()
    try {
      await settle(db, t, time, abort)
      persist(null)
      const mins = amount(readTimer(t, time).elapsed / 60000)
      say(
        abort
          ? '已放弃，未计入实学。'
          : t.date + ' 已入账 ' + mins + ' 分钟',
      )
      if (!abort && onSettled) {
        const subjName =
          t.segments.length > 1
            ? modes[t.mode]
            : names[t.segments[0]?.subject ?? 'math']
        onSettled(subjName, mins)
      }
    } catch (e) {
      persist(pause(t, time))
      fail(e)
    } finally {
      settling.current = false
      lock(false)
    }
  }
  useEffect(() => {
    if (!timer || timer.startedAtMs === null) return
    const id = setInterval(() => tick(Date.now()), 250)
    return () => clearInterval(id)
  }, [timer])
  useEffect(() => {
    if (!timer || !state) {
      document.title = profile.title
      last.current = -1
      return
    }
    document.title =
      format(state.display) + ' · ' + (parts[current]?.name ?? '已结束')
    if (current !== last.current && last.current >= 0 && !mute) chime()
    last.current = current
    if (state.finished && timer.startedAtMs !== null) void finish(timer)
  }, [timer, current, state?.display, profile.title])
  useEffect(() => {
    if (mute) return
    document.addEventListener('pointerdown', unlock, { once: true })
    return () => document.removeEventListener('pointerdown', unlock)
  }, [mute])
  return (
    <>
      {!visible && timer && (
        <button
          className="running"
          onClick={() => document.getElementById('nav2')?.click()}
        >
          {timer.startedAtMs === null ? '已暂停' : '计时中'}　
          {format(state!.display)}
        </button>
      )}
      <div className="clock timer" hidden={!visible}>
        <main>
          <div className="line rule">
            <strong>考场计时</strong>
            <button onClick={() => go(date)}>{date} · 查看作战单</button>
          </div>
          <h2>{modes[active]}</h2>
          {!timer && (
            <div className="tools">
              <select
                aria-label="计时模式"
                value={mode}
                onChange={(e) => {
                  const v = e.target.value as Mode
                  choose(v)
                  if (!isCustom && v === 'kaoyan_180' && s === 'lang')
                    bind('math')
                  say('')
                }}
              >
                {Object.entries(modes)
                  .filter(
                    ([k]) =>
                      !isCustom ||
                      k === 'daily' ||
                      k === 'kaoyan_180' ||
                      (modules.languageExam &&
                        subjects.includes('lang') &&
                        (k === 'ielts_160' ||
                          (modules.cet6 && k === 'cet6_130'))),
                  )
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
              {(mode === 'daily' || mode === 'kaoyan_180') && (
                <select
                  aria-label="计时科目"
                  value={s}
                  onChange={(e) => {
                    bind(e.target.value as Subject)
                    change(null)
                  }}
                >
                  {subjects
                    .filter((k) => isCustom || mode === 'daily' || k !== 'lang')
                    .map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                </select>
              )}
            </div>
          )}
          {!timer && mode === 'daily' && (
            <div className="tools">
              <button aria-pressed={!up} onClick={() => countUp(false)}>
                倒计时
              </button>
              <button aria-pressed={up} onClick={() => countUp(true)}>
                正计时
              </button>
              {!up && (
                <label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    aria-label="倒计时分钟"
                    value={custom ?? remaining}
                    onChange={(e) => change(e.target.value)}
                  />{' '}
                  分钟
                </label>
              )}
              <small>剩余配额 {amount(remaining)} 分钟</small>
            </div>
          )}
          <div className="digits">
            {format(state?.display ?? parts.reduce((a, p) => a + p.ms, 0))}
          </div>
          <p>
            {names[parts[Math.max(0, current)].subject]}　{parts[current]?.name}
            {state && parts.length > 1
              ? ' · 本段剩余 ' + format(state.remaining)
              : ''}
          </p>
          <div className="tools">
            {timer ? (
              <>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    unlock()
                    persist(
                      timer.startedAtMs === null
                        ? { ...timer, startedAtMs: Date.now() }
                        : pause(timer, Date.now()),
                    )
                  }}
                >
                  {timer.startedAtMs === null ? '继续' : '暂停'}
                </button>
                {current >= 0 && current < parts.length - 1 && (
                  <button
                    disabled={busy}
                    onClick={() => persist(advance(timer, Date.now()))}
                  >
                    下一段
                  </button>
                )}
                <button disabled={busy} onClick={() => finish(timer)}>
                  结算
                </button>
                <button disabled={busy} onClick={() => finish(timer, true)}>
                  放弃
                </button>
              </>
            ) : (
              <button
                className="primary"
                disabled={
                  mode === 'daily' &&
                  !up &&
                  !(minutes > 0 && Number.isFinite(minutes * 60000))
                }
                onClick={() => {
                  if (!mute) unlock()
                  say('')
                  persist(startTimer(date, mode, s, minutes, Date.now()))
                }}
              >
                开始
              </button>
            )}
            <label>
              <input
                type="checkbox"
                checked={mute}
                onChange={() => {
                  if (mute) unlock()
                  localStorage.setItem('mute', mute ? '0' : '1')
                  silence(!mute)
                }}
              />
              静音
            </label>
          </div>
          <p role="status">{notice}</p>
          {(overtime || hour >= config.preferences.bedtimeHour) && (
            <p className="warning">留出晚间休息，睡前不补时长。</p>
          )}
        </main>
        <aside>
          <div className="rule line">
            <strong>分段刻度</strong>
            <small>到点自动切段</small>
          </div>
          {parts.map((p, i) => (
            <div
              className={'line exam ' + (i === current ? 'red' : '')}
              key={i}
            >
              <strong>
                {pad(i + 1)}　{p.name}
              </strong>
              <b>{amount(p.ms / 60000)} 分</b>
            </div>
          ))}
          {active === 'ielts_160' && (
            <p>四段作答共 150 分钟，另留 10 分钟机动时间。可提前结算。</p>
          )}
          <p>按实际用时记入开始时选定的日期。切段跳过的时间不计入实学。</p>
          <small>
            刷新后请点击页面以启用提示音。锁屏或后台运行时，浏览器可能延迟播放。
          </small>
        </aside>
      </div>
    </>
  )
}
