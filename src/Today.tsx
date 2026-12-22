import {
  dueReviewQueue,
  pinnedNextWeekList,
  type Wrong,
} from './domain/wrongFlow'
import { entitySchemas, type Entities } from './types/schema'
import { useState } from 'react'
import { ChevronLeft, ChevronRight, Timer } from 'lucide-react'
import {
  routines as genericRoutines,
  rules as genericRules,
} from './editions/opensource'
import { legacy, routines, rules as personalRules } from '@edition'
import { summarize, diffDays, type DayPlan } from './domain/scheduleEngine'
import { detectStall, type Log } from './domain/stallDetector'
import type { Subject } from './domain/timerEngine'
import { blank, editLog } from './storage/ledger'
import { db } from './storage/db'
import {
  amount,
  home,
  localDay,
  label,
  usePlan,
  quota,
  type Model,
} from './common'

function MinuteInput({
  minutes,
  subject,
  update,
}: {
  minutes: number
  subject: Subject
  update: (n: number) => void
}) {
  const { names } = usePlan()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="number"
      aria-label={names[subject] + '实学分钟'}
      min="0"
      step="any"
      value={draft ?? amount(minutes)}
      onChange={(e) => {
        const input = e.currentTarget
        setDraft(input.value)
        if (input.validity.valid && input.value !== '')
          update(input.valueAsNumber)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

function routine(d: DayPlan, config: Model['config']) {
  if (!legacy) return routines[d.weekday > 5 ? 1 : 0]
  const i = diffDays(d.date, config.ieltsDate),
    c = diffDays(d.date, config.cet6Date)
  if (
    (i >= -7 && i <= 1) ||
    (config.cet6Mode === 'continue' && c >= -5 && c <= 1)
  )
    return routines[6]
  return routines[legacy.routineIndex(d.date, d.month, d.weekday, d.phase)]
}
function Guide({ r }: { r: (typeof routines)[number] }) {
  return (
    <article>
      <strong>{r.stage}</strong>
      <dl>
        {[r.morning, r.afternoon, r.evening, r.notes].map((s, i) => (
          <div key={i}>
            <dt>{['上午', '下午', '晚上', '取舍原则'][i]}</dt>
            <dd>{s}</dd>
          </div>
        ))}
      </dl>
    </article>
  )
}
function review(weekNumber: number, value: string, first: boolean) {
  const table = db.records('weeklyReviews')
  return db.transaction('rw', table, async () => {
    const row = (await table.get(weekNumber)) ?? {
      weekNumber,
      oneChangeForNextWeek: '',
      notes: '',
      topErrorTags: [],
    }
    return table.put(
      entitySchemas.weeklyReviews.parse({
        ...row,
        [first ? 'notes' : 'oneChangeForNextWeek']: value,
        updatedAt: new Date().toISOString(),
      }),
    )
  })
}
type Props = Model & {
  adminMilestones: Entities['adminMilestones'][]
  wrong: Wrong[]
  pool: (n: number) => void
  d: DayPlan
  start: (s: Subject) => void
  hour: number
}
export function Today({
  wrong,
  pool,
  config,
  schedule,
  logs,
  reviews,
  adminMilestones,
  d,
  go,
  start,
  fail,
  hour,
}: Props) {
  const { names, enabled: subjects, profile, custom } = usePlan()
  const activeRoutines = custom
    ? profile.customRoutines?.length
      ? profile.customRoutines
      : genericRoutines
    : routines
  const rules = custom
    ? profile.customRules?.length
      ? profile.customRules
      : genericRules
    : personalRules
  const { date, weekNumber: n } = d,
    w = schedule.weeks[n - 1],
    month = schedule.months.find((m) => date.startsWith(m.monthKey))!,
    index = schedule.days.indexOf(d)
  const log = logs[date] ?? blank(date),
    q = quota(d, log),
    total = summarize([q]).total,
    actual = subjects.reduce((sum, k) => sum + log.actualMinutes[k], 0)
  const save = (edit: (l: Log) => void) => editLog(db, date, edit).catch(fail)
  const skip = config.cet6Mode === 'skip'
  const events = custom
    ? [
        ...profile.examMilestones.map((e) => [e.title, e.date]),
        ['收官', config.reviewEndDate],
        ['主考日', config.kaoyanDay1Date],
      ]
    : [
        ['雅思', config.ieltsDate],
        ...(skip ? [] : [['六级', config.cet6Date]]),
        ['收官', config.reviewEndDate],
        ['初试', config.kaoyanDay1Date],
      ]
  const stall = detectStall(
    schedule.days,
    logs,
    date,
    config.preferences.fallbackThreshold,
  )
  const hideKey = 'stall:' + date
  const [hidden, hide] = useState(() => sessionStorage.getItem(hideKey))
  const previous =
    n === 1 ? reviews[1]?.notes : reviews[n - 1]?.oneChangeForNextWeek
  return (
    <>
      <main>
        <div className="tools">
          <button onClick={() => pool(0)}>
            今日 D+2 待复测 {dueReviewQueue(wrong, date).length} 题
          </button>
          <button onClick={() => pool(2)}>
            下周置顶顽固错题 {pinnedNextWeekList(wrong).length} 题
          </button>
        </div>
        <div className="line date">
          <span>
            第 {n} 周　周{'一二三四五六日'[d.weekday - 1]} · {index + 1} /{' '}
            {schedule.days.length}
          </span>
          <div className="controls">
            <button
              aria-label="前一天"
              disabled={!index}
              onClick={() => go(schedule.days[index - 1].date)}
            >
              <ChevronLeft />
            </button>
            <input
              type="date"
              aria-label="计划日期"
              min={schedule.days[0].date}
              max={schedule.days.at(-1)!.date}
              value={date}
              onChange={(e) => go(e.target.value)}
            />
            <button
              aria-label="后一天"
              disabled={index === schedule.days.length - 1}
              onClick={() => go(schedule.days[index + 1].date)}
            >
              <ChevronRight />
            </button>
          </div>
          <button onClick={() => go(home(profile))}>
            {home(profile) === localDay() ? '今天' : '示范备考日'}
          </button>
        </div>
        <h2>
          {d.month} 月 {Number(date.slice(-2))} 日作战单
        </h2>
        <div className="tools countdown">
          {events.map(([name, day], i) => {
            const diff = diffDays(day, date)
            return (
              <span key={i}>
                {diff > 0 ? '距' : ''}
                {name}{' '}
                <b>{diff === 0 ? '今日' : diff > 0 ? diff + ' 天' : '已过'}</b>
              </span>
            )
          })}
        </div>
        <label className="change">
          本周只改一件事
          <input
            defaultValue={previous}
            placeholder="写下一项具体行动"
            onChange={(e) =>
              review(Math.max(1, n - 1), e.target.value, n === 1).catch(fail)
            }
          />
        </label>
        <p className="lead">
          <strong>{label(d, config)}</strong>　{d.actionGuide}
        </p>
        {stall.warn && !hidden && (
          <p className="warning">
            近两周完成 {Math.floor((stall.actual / stall.planned) * 100)}
            %。暂停加新题，各选 5 道典型错题闭卷重做。{' '}
            <button
              onClick={() => {
                sessionStorage.setItem(hideKey, '1')
                hide('1')
              }}
            >
              当日收起
            </button>
          </p>
        )}
        {(hour >= config.preferences.bedtimeHour || actual > total) && (
          <p className="warning">留出晚间休息，睡前不补时长。</p>
        )}
        <div className="line rule">
          <strong>分科配额</strong>
          <span>
            实学 <b>{amount(actual)}</b> / <b>{total}</b> 分钟
          </span>
        </div>
        <label className="fallback">
          <input
            disabled={!d.total}
            checked={log.isFallbackMode}
            type="checkbox"
            onChange={(e) => {
              const value = e.target.checked
              save((l) => (l.isFallbackMode = value))
            }}
          />
          期末 / 忙日保底模式（60m）
        </label>
        {!total && <p>今日无必修配额。</p>}
        {subjects
          .filter((s) => q[s] > 0 || log.actualMinutes[s] > 0)
          .map((s) => {
            const minutes = log.actualMinutes[s]
            return (
              <div
                className="subject"
                key={s}
                style={{ color: 'var(--' + s + ')' }}
              >
                <div className="line">
                  <label>
                    <input
                      type="checkbox"
                      checked={log.completedSubjects[s]}
                      onChange={() =>
                        save(
                          (l) =>
                            (l.completedSubjects[s] = !l.completedSubjects[s]),
                        )
                      }
                    />
                    <strong>{names[s]}</strong>
                  </label>
                  <div className="track">
                    <div
                      style={{
                        width:
                          Math.min(100, (minutes / (q[s] || 1)) * 100) + '%',
                      }}
                    />
                  </div>
                  <b>{q[s]} 分</b>
                </div>
                <div className="tools">
                  <label>
                    实学{' '}
                    <MinuteInput
                      minutes={minutes}
                      subject={s}
                      update={(value) =>
                        save((l) => (l.actualMinutes[s] = value))
                      }
                    />{' '}
                    分
                  </label>
                  {[15, 30].map((v) => (
                    <button
                      key={v}
                      onClick={() => save((l) => (l.actualMinutes[s] += v))}
                    >
                      +{v}m
                    </button>
                  ))}
                  <button onClick={() => start(s)}>
                    <Timer /> 去计时
                  </button>
                </div>
              </div>
            )
          })}
        <section>
          <label>
            当日学习笔记
            <textarea
              rows={3}
              defaultValue={log.dailyNote}
              onChange={(e) => {
                const note = e.target.value
                save((l) => (l.dailyNote = note))
              }}
            />
          </label>
        </section>
        <section>
          <div className="rule line">
            <strong>{custom ? '本周任务与验收' : '本周章节与今日英语'}</strong>
            <small>
              {w.start.slice(5)} — {w.end.slice(5)}
            </small>
          </div>
          <dl>
            {custom ? (
              <>
                {subjects.map((k) => (
                  <div key={k}>
                    <dt>{names[k]}</dt>
                    <dd>{w.tasks[k] || '按日配额练习'}</dd>
                  </div>
                ))}
                <p>{w.summary}</p>
              </>
            ) : (
              [w.tasks.math, w.tasks.cs408, d.englishPart1, d.englishPart2].map(
                (v, i) =>
                  v && (
                    <div key={i}>
                      <dt>
                        {['数学一', '408', '英语任务一', '英语任务二'][i]}
                      </dt>
                      <dd>{v}</dd>
                    </div>
                  ),
              )
            )}
          </dl>
          <label className="change">
            下周只改一件事
            <input
              defaultValue={reviews[n]?.oneChangeForNextWeek}
              onChange={(e) => review(n, e.target.value, false).catch(fail)}
            />
          </label>
        </section>
      </main>
      <aside>
        <div className="line rule">
          <strong>{d.month} 月考务旁注</strong>
          <small>月底检查</small>
        </div>
        <p>
          {!custom && skip
            ? month.check
                .replace('按学校通知办理六级报名。', '六级已停报。')
                .replace('雅思后转六级。若不再报考，', '雅思后')
            : month.check}
        </p>
        {adminMilestones
          .filter(
            (m) =>
              m.status !== 'done' &&
              (custom && m.dueDate
                ? m.dueDate.slice(0, 7) === date.slice(0, 7)
                : m.targetMonth === d.month) &&
              !(skip && m.detail.includes('六级')),
          )
          .map((m) => (
            <p key={m.id} className="red">
              {m.dueDate} {m.title}　{m.detail}
            </p>
          ))}
        <details>
          <summary>
            {activeRoutines.length} 阶段作息与 {rules.length} 条硬规则
          </summary>
          {activeRoutines.map((r) => (
            <Guide key={r.stage} r={r} />
          ))}
          {rules.map((r) => (
            <article key={r.title}>
              <strong>{r.title}</strong>
              <p>{r.detail}</p>
            </article>
          ))}
        </details>
        <section>
          <div className="line rule">
            <strong>今日作息</strong>
            <small>以当日配额为准</small>
          </div>
          {!total ||
          d.phase === '收官封箱' ||
          d.phase === '考前减量保温' ||
          log.isFallbackMode ? (
            <p>
              {log.isFallbackMode && total ? rules[0].detail : d.actionGuide}
            </p>
          ) : (
            <Guide
              r={
                custom
                  ? (activeRoutines[d.weekday > 5 ? 1 : 0] ?? activeRoutines[0])
                  : routine(d, config)
              }
            />
          )}
        </section>
        <section>
          <div className="rule line">
            <strong>考期坐标</strong>
            <small>计划日期</small>
          </div>
          {events.map(([title, day], i) => (
            <div className="line exam" key={i}>
              {title}
              <b>{day}</b>
            </div>
          ))}
        </section>
      </aside>
    </>
  )
}
