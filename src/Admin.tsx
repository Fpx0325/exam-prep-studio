import { useState } from 'react'
import { db } from './storage/db'
import { compress, reclaim } from './storage/pictures'
import { Picture, tags } from './WrongPool'
import { entitySchemas as schemas, type Entities } from './types/schema'
import { checked } from './domain/stallDetector'
import { summarize } from './domain/scheduleEngine'
import { fmt, type Model } from './common'
import { adminMilestones } from '@edition'
import { Backup } from './Backup'
type Item = Entities['adminMilestones']
type Props = Model & {
  adminMilestones: Item[]
  quickLinks: Entities['quickLinks'][]
  wrong: Entities['wrongItems'][]
  week: number
  cached: string
}
const milestones = db.records('adminMilestones'),
  links = db.records('quickLinks')
const now = () => new Date().toISOString()
async function update(
  id: string,
  patch: Partial<Item>,
  file?: File,
  remove?: string,
) {
  const picture = file ? await compress(file) : undefined
  await db.transaction('rw', db.tables, async () => {
    const old = await milestones.get(id)
    if (!old) throw Error('里程碑不存在')
    const ids = old.evidenceMediaIds.filter((k) => k !== remove)
    if (picture) {
      await db.saveMedia({ ...picture.media, kind: 'evidence' }, picture.blob)
      ids.push(picture.media.mediaId)
    }
    await milestones.put(
      schemas.adminMilestones.parse({
        ...old,
        ...patch,
        updatedAt: now(),
        evidenceMediaIds: ids,
      }),
    )
    if (remove) await reclaim([remove])
  })
}
function Milestone({ x, fail }: { x: Item; fail: Model['fail'] }) {
  return (
    <article className="milestone">
      <div className="line">
        <strong>{x.title}</strong>
        <select
          aria-label="状态"
          value={x.status}
          onChange={(e) =>
            update(x.id, { status: e.target.value as Item['status'] }).catch(
              fail,
            )
          }
        >
          <option value="todo">待办</option>
          <option value="in_progress">进行中</option>
          <option value="done">已完成</option>
        </select>
      </div>
      <p>{x.detail}</p>
      <div className="fields">
        <label>
          截止日
          <input
            type="date"
            value={x.dueDate ?? ''}
            onChange={(e) =>
              update(x.id, {
                dueDate: e.target.value || undefined,
                targetMonth:
                  Number(e.target.value.slice(5, 7)) || x.targetMonth,
              }).catch(fail)
            }
          />
        </label>
        <label>
          备注
          <input
            key={x.notes}
            defaultValue={x.notes}
            onBlur={(e) => {
              if (e.target.value !== x.notes)
                update(x.id, { notes: e.target.value }).catch(fail)
            }}
          />
        </label>
      </div>
      <div className="tools">
        <label>
          上传凭证{' '}
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) update(x.id, {}, f).catch(fail)
            }}
          />
        </label>
        {!adminMilestones.some((a) => a.id === x.id) && (
          <button
            onClick={() =>
              confirm('删除里程碑及凭证？') &&
              db
                .transaction('rw', db.tables, async () => {
                  const row = await milestones.get(x.id)
                  await milestones.delete(x.id)
                  await reclaim(row?.evidenceMediaIds ?? [])
                })
                .catch(fail)
            }
          >
            删除里程碑
          </button>
        )}
      </div>
      {x.evidenceMediaIds.map((id) => (
        <div key={id}>
          <Picture id={id} alt="凭证预览" />
          <button
            onClick={() =>
              confirm('删除凭证？') &&
              update(x.id, {}, undefined, id).catch(fail)
            }
          >
            删除凭证
          </button>
        </div>
      ))}
    </article>
  )
}
function Review(p: Props) {
  const [n, choose] = useState(p.week),
    [saved, say] = useState('')
  const logs = p.schedule.days
    .filter((d) => d.weekNumber === n)
    .flatMap((d) => (p.logs[d.date] ? [p.logs[d.date]] : []))
  const counts = new Map<keyof typeof tags, number>()
  for (const x of p.wrong)
    if (x.weekNumber === n)
      for (const tag of x.errorTags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3)
  const row = p.reviews[n]
  return (
    <section>
      <div className="imprint">08　/　SUNDAY</div>
      <h2>只改一件事</h2>
      <div className="tools">
        <select
          aria-label="复盘周"
          value={n}
          onChange={(e) => {
            choose(+e.target.value)
            say('')
          }}
        >
          {p.schedule.weeks.map((w) => (
            <option key={w.weekNumber} value={w.weekNumber}>
              第 {w.weekNumber} 周　{w.start.slice(5)} — {w.end.slice(5)}
            </option>
          ))}
        </select>
      </div>
      <p>
        计划 <b>{fmt(p.schedule.weekly[n - 1].total)} h</b>　实学{' '}
        <b>{fmt(summarize(logs.map((l) => l.actualMinutes)).total)} h</b>　打卡{' '}
        {logs.filter(checked).length} 天
      </p>
      <p>
        错因 Top 3　
        {top.map(([k, v]) => tags[k] + ' × ' + v).join('、') || '暂无标注'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const oneChangeForNextWeek = new FormData(e.currentTarget).get(
            'change',
          )
          db.records('weeklyReviews')
            .put(
              schemas.weeklyReviews.parse({
                weekNumber: n,
                oneChangeForNextWeek,
                notes: row?.notes ?? '',
                topErrorTags: top.map(([k]) => k),
                updatedAt: now(),
              }),
            )
            .then(() => say('复盘已保存'))
            .catch(p.fail)
        }}
      >
        <label>
          下周只改一件事
          <input
            key={n + ':' + (row?.updatedAt ?? '')}
            name="change"
            defaultValue={row?.oneChangeForNextWeek}
            onChange={() => say('')}
          />
        </label>
        <div className="tools">
          <button className="primary">保存复盘</button>
          <small role="status">{saved}</small>
        </div>
      </form>
    </section>
  )
}
export function Admin(p: Props) {
  const [error, warn] = useState('')
  return (
    <>
      <main className="folio">
        <div className="imprint">08　/　DEADLINES</div>
        <h2>报考死线与凭证</h2>
        <p>
          已完成 {p.adminMilestones.filter((x) => x.status === 'done').length} /{' '}
          {p.adminMilestones.length}　·　以当年官方公告为准
        </p>
        <form
          className="tools"
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget,
              f = new FormData(form),
              dueDate = String(f.get('due'))
            milestones
              .add(
                schemas.adminMilestones.parse({
                  id: crypto.randomUUID(),
                  title: f.get('title'),
                  detail: f.get('detail'),
                  targetMonth: +dueDate.slice(5, 7),
                  dueDate,
                  status: 'todo',
                  notes: '',
                  evidenceMediaIds: [],
                  updatedAt: now(),
                }),
              )
              .then(() => form.reset())
              .catch(p.fail)
          }}
        >
          <input
            required
            name="title"
            aria-label="里程碑名称"
            placeholder="里程碑名称"
          />
          <input name="detail" aria-label="事项说明" placeholder="事项说明" />
          <input required type="date" name="due" aria-label="新增截止日" />
          <button>新增里程碑</button>
        </form>
        {p.adminMilestones
          .slice()
          .sort((a, b) => a.targetMonth - b.targetMonth)
          .map((x) => (
            <Milestone key={x.id} x={x} fail={p.fail} />
          ))}
      </main>
      <aside className="folio">
        <Review key={p.schedule.days[0].date + p.schedule.days.length} {...p} />
        <Backup cached={p.cached} />
        <section className="external-links">
          <h3>官方入口与收藏</h3>
          {p.quickLinks.map((x) => (
            <div className="line" key={x.id}>
              <a href={x.url} target="_blank" rel="noreferrer">
                {x.title} ↗
              </a>
              <button
                onClick={() =>
                  confirm('删除入口？') && links.delete(x.id).catch(p.fail)
                }
              >
                删除入口
              </button>
            </div>
          ))}
          <form
            className="tools"
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget,
                f = new FormData(form)
              const result = schemas.quickLinks.safeParse({
                id: crypto.randomUUID(),
                title: f.get('title'),
                url: f.get('url'),
                category: '个人',
                isBuiltIn: false,
                updatedAt: now(),
              })
              if (!result.success) {
                warn('请输入有效的 HTTP 或 HTTPS 地址')
                return
              }
              warn('')
              links
                .add(result.data)
                .then(() => form.reset())
                .catch(p.fail)
            }}
          >
            <input
              required
              name="title"
              placeholder="入口名称"
              aria-label="入口名称"
            />
            <input
              required
              name="url"
              type="url"
              placeholder="网址"
              aria-label="网址"
            />
            <button>新增入口</button>
          </form>
          {error && <small>{error}</small>}
        </section>
      </aside>
    </>
  )
}
