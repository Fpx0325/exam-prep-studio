import { useState } from 'react'
import { PlanStudio } from './PlanStudio'
import { validateExamConfig } from './domain/scheduleEngine'
import { checked } from './domain/stallDetector'
import { type Model, fmt, label, usePlan } from './common'
import { db } from './storage/db'
import type { ExamConfig } from './types/schema'

const fields = {
  ieltsDate: '雅思',
  cet6Date: '六级',
  reviewEndDate: '复习收官',
  kaoyanDay1Date: '初试首日',
}
export function Settings({ config, fail }: Pick<Model, 'config' | 'fail'>) {
  const [draft, set] = useState(config)
  const [status, message] = useState('')
  const result = validateExamConfig(draft)
  function change(patch: Partial<ExamConfig>) {
    set({ ...draft, ...patch })
    message('')
  }
  async function save() {
    if (result.status === 'warning') return
    message('保存中')
    try {
      await db.saveSettings({
        ...draft,
        preferences: config.preferences,
        updatedAt: new Date().toISOString(),
      })
      message('已保存并重算')
    } catch (e) {
      message('保存失败')
      fail(e)
    }
  }
  return (
    <aside className="settings">
      <div className="rule line">
        <strong>考期总控</strong>
        <small>{config.reviewEndDate.slice(0, 4)} 年</small>
      </div>
      {Object.entries(fields).map(([key, title]) => (
        <label className="line exam" key={key}>
          {title}
          <input
            type="date"
            aria-label={title}
            disabled={key === 'cet6Date' && draft.cet6Mode === 'skip'}
            value={draft[key as keyof typeof fields]}
            onChange={(e) => change({ [key]: e.target.value })}
          />
        </label>
      ))}
      <label className="line exam">
        六级计划
        <select
          value={draft.cet6Mode}
          onChange={(e) =>
            change({
              cet6Mode: e.target.value as ExamConfig['cet6Mode'],
              cet6Date: draft.cet6Date || config.cet6Date,
            })
          }
        >
          <option value="continue">继续备考六级</option>
          <option value="skip">不再报考六级</option>
        </select>
      </label>
      <p>
        <label>
          <input
            type="checkbox"
            checked={draft.allowOutOfRangeOverride}
            onChange={(e) =>
              change({ allowOutOfRangeOverride: e.target.checked })
            }
          />
          显式自定义考期覆盖
        </label>
      </p>
      {draft.allowOutOfRangeOverride && (
        <p className="red">已放宽月份限制，请按考试公告核对。</p>
      )}
      {result.status === 'warning' && (
        <ul className="red" role="alert">
          {result.issues.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )}
      <div className="line">
        <button
          className="primary"
          disabled={result.status === 'warning' || status === '保存中'}
          onClick={save}
        >
          保存考期
        </button>
        <small role="status">{status}</small>
      </div>
    </aside>
  )
}
export function Planner(model: Model) {
  const { schedule, config, go, logs, reviews } = model
  const { enabled: subjects, names, custom } = usePlan()
  const subjectList = subjects.map((k) => names[k]),
    { weeks, months } = schedule
  const [tab, select] = useState(0),
    [q, search] = useState(''),
    [month, filter] = useState(0)
  const titles = [
    custom ? '周期总览' : '年度总览',
    weeks.length + ' 周路线图',
    custom ? '计划日历' : '全年日历',
  ]
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  const headers = ['月份', ...subjectList, '合计', '学习重点', '月底检查与报考']
  const weekly = weeks.filter((w) =>
    match(
      [
        w.weekNumber,
        w.start,
        w.end,
        ...subjects.map((k) => w.tasks[k]),
        w.summary,
        reviews[w.weekNumber]?.oneChangeForNextWeek,
      ].join(' '),
    ),
  )
  const daily = schedule.days.filter(
    (d) =>
      (!month || d.date.startsWith(months[month - 1]?.monthKey ?? '')) &&
      match(
        [
          label(d, config),
          d.date,
          d.focus,
          d.actionGuide,
          d.englishPart1,
          d.englishPart2,
          checked(logs[d.date]) ? '已打卡' : '未打卡',
          logs[d.date]?.dailyNote,
        ].join(' '),
      ),
  )
  return (
    <>
      <main>
        <div className="line">
          <h2>全景排程</h2>
          <a className="mobile" href="#settings">
            修改考期
          </a>
        </div>
        <div className="tools">
          {titles.map((t, i) => (
            <button
              key={t}
              aria-pressed={tab === i}
              onClick={() => {
                select(i)
                search('')
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <h3>
          {titles[tab]} ·{' '}
          {tab === 0
            ? '小时'
            : tab === 1
              ? weekly.length + ' 周'
              : daily.length + ' 天'}
        </h3>
        {tab !== 0 && (
          <div className="tools">
            {tab === 2 && (
              <select
                aria-label="月份"
                value={month}
                onChange={(e) => filter(+e.target.value)}
              >
                <option value={0}>{custom ? '全周期' : '全年'}</option>
                {months.map((m, i) => (
                  <option key={m.monthKey} value={i + 1}>
                    {custom ? m.monthKey : i + 1} 月
                  </option>
                ))}
              </select>
            )}
            <input
              type="search"
              aria-label="关键词"
              placeholder="搜索关键词"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </div>
        )}
        {tab === 0 && (
          <table>
            <thead>
              <tr>
                {headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...schedule.monthly, schedule.annual].map((row, i) => (
                <tr key={i}>
                  <th>
                    {i === months.length
                      ? custom
                        ? '全周期'
                        : '全年'
                      : custom
                        ? months[i].monthKey
                        : i + 1 + ' 月'}
                  </th>
                  {([...subjects, 'total'] as const).map((s, k) => (
                    <td
                      key={s}
                      data-title={headers[k + 1]}
                      title={row[s] + ' 分钟'}
                    >
                      {fmt(row[s])}
                    </td>
                  ))}
                  <td data-title="重点">{months[i]?.focus}</td>
                  <td data-title="检查">{months[i]?.check}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === 1 &&
          weekly.map((w) => (
            <article key={w.start}>
              <button className="entry" onClick={() => go(w.start)}>
                第 {w.weekNumber} 周　{custom ? w.start : w.start.slice(5)} —{' '}
                {custom ? w.end : w.end.slice(5)}　
                {fmt(schedule.weekly[w.weekNumber - 1].total)} h
              </button>
              <dl>
                {[
                  ...(custom
                    ? [...subjects.map((k) => w.tasks[k]), w.summary]
                    : [
                        w.tasks.math,
                        w.tasks.cs408,
                        w.tasks.lang,
                        w.tasks.politics,
                      ]),
                  reviews[w.weekNumber]?.oneChangeForNextWeek || '未填写',
                ].map((v, i) => (
                  <div key={i}>
                    <dt>
                      {custom
                        ? [...subjectList, '验收', '下周只改一件事'][i]
                        : [
                            '数学一',
                            '408',
                            '英语训练',
                            '政治与验收',
                            '下周只改一件事',
                          ][i]}
                    </dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        {tab === 2 &&
          daily.map((d) => (
            <button
              key={d.date}
              className="entry line"
              onClick={() => go(d.date)}
            >
              <b>{custom ? d.date : d.date.slice(5)}</b>
              <span
                className={
                  /考试日|初试|收官|减量|调整|休整/.test(label(d, config))
                    ? 'red'
                    : ''
                }
              >
                {label(d, config)} · {d.total} 分
              </span>
              <span>{checked(logs[d.date]) ? '已打卡' : '未打卡'}</span>
            </button>
          ))}
        {((tab === 2 && !daily.length) || (tab === 1 && !weekly.length)) && (
          <p>没有匹配的记录，请调整筛选条件。</p>
        )}
      </main>
      <div id="settings">
        {model.dispatchSchedule && model.anchor && (
          <div className="reschedule-card">
            <div className="rule line">
              <strong>动态排程与计划起点</strong>
              <small>双游标防误触</small>
            </div>
            <p className="muted-note">
              {model.adaptive?.summary ?? '按既定计划推进'}（点击「回今日」绝不触发重排）
            </p>
            <label className="line exam">
              计划起点日期
              <input
                type="date"
                aria-label="动态起点日期"
                min={schedule.days[0]?.date}
                max={config.reviewEndDate}
                value={
                  model.adaptive?.effectiveStartDate || schedule.days[0]?.date
                }
                onChange={(e) => {
                  if (e.target.value) {
                    model.dispatchSchedule!(
                      'setPlanStartDate',
                      e.target.value,
                      false,
                    )
                  }
                }}
              />
            </label>
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={model.anchor.autoSyncProgress}
                  onChange={() => model.dispatchSchedule!('toggleAutoSync')}
                />
                按实学进度自动微调未来 7–14 日（冻结历史）
              </label>
            </p>
          </div>
        )}
        {!custom && <Settings {...model} />}
        <PlanStudio config={config} />
      </div>
    </>
  )
}
