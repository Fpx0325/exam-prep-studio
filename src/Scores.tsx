import { dbName, defaultSchoolWorkbench, schoolHeading } from '@edition'
import { useState } from 'react'
import { usePlan, type Model } from './common'
import { entitySchemas, type Entities, type ExamConfig } from './types/schema'
import { db } from './storage/db'
import {
  subjects,
  kaoyanTotal,
  ieltsOverall,
  rawToIeltsBand,
  summarizeRecentMocks,
} from './domain/mockScores'
import {
  ELIGIBILITY_LABELS,
  TIER_LABELS,
  evaluateOverseasIeltsFit,
  evaluateSchoolMatch,
  loadSchoolWorkbench,
  saveSchoolWorkbench,
  type EligibilityStatus,
  type SchoolTarget,
  type SchoolTier,
  type SchoolWorkbenchState,
} from './domain/schoolWorkbench'

const fields = {
  mockKaoyan: {
    paperName: '试卷 / 目标',
    mathScore: '数一 /150',
    cs408Score: '408 /150',
    eng1Score: '英一 /100',
    politicsScore: '政治 /100',
    mainLossPoints: '主要失分点',
    nextAction: '下次怎么改',
  },
  mockIelts: {
    listeningRaw: '听对 /40',
    readingRaw: '读对 /40',
    listeningBand: '听力',
    readingBand: '阅读',
    writingBand: '写作',
    speakingBand: '口语',
    topFixItem: '最需改进项',
  },
  mockCet6: {
    paperCode: '卷号',
    listening: '六级听力',
    reading: '六级阅读',
    writing: '六级写作',
    translation: '六级翻译',
    total: '六级总分',
    errorReason: '错因',
    retestDate: '复练日期',
    retestResult: '复练结果',
  },
}
type Exam = keyof typeof fields
const standardLimits: Record<string, number> = {
  mathScore: 150,
  cs408Score: 150,
  eng1Score: 100,
  politicsScore: 100,
  listeningRaw: 40,
  readingRaw: 40,
  listeningBand: 9,
  readingBand: 9,
  writingBand: 9,
  speakingBand: 9,
  listening: 710,
  reading: 710,
  writing: 710,
  translation: 710,
  total: 710,
}
type Props = { [K in Exam]: Entities[K][] } & {
  config: ExamConfig
  date: string
  fail: Model['fail']
}
type Entry = Entities[Exam]
function total(x: Entry) {
  return 'paperName' in x
    ? x.totalScore
    : 'paperCode' in x
      ? x.total
      : x.overallEstimate
}
function Form({ kind, p }: { kind: Exam; p: Props }) {
  const { custom, enabled, profile, names } = usePlan()
  const general = custom && kind === 'mockKaoyan'
  const limits = { ...standardLimits } as Record<string, number>
  if (general)
    for (const k of enabled) limits[k] = profile.subjects[k].fullScore
  const [data, set] = useState<Record<string, string>>({ date: p.date })
  const [joint, mark] = useState(false)
  const num = (k: string) => (data[k] ? Number(data[k]) : undefined)
  const sum = general
    ? enabled.every((k) => num(k) != null)
      ? enabled.reduce((s, k) => s + num(k)!, 0)
      : null
    : kaoyanTotal(
        num('mathScore'),
        num('cs408Score'),
        num('eng1Score'),
        num('politicsScore'),
      )
  const overall = ieltsOverall(
    num('listeningBand'),
    num('readingBand'),
    num('writingBand'),
    num('speakingBand'),
  )
  const reset = () => {
    set({ date: p.date })
    mark(false)
  }
  const labels = general
    ? {
        date: '日期',
        paperName: '试卷 / 目标',
        ...Object.fromEntries(
          enabled.map((k) => [k, names[k] + ' /' + limits[k]]),
        ),
        mainLossPoints: '主要失分点',
        nextAction: '下次怎么改',
      }
    : { date: '日期', ...fields[kind] }
  function change(k: string, v: string) {
    const next = { ...data, [k]: v }
    if (k === 'listeningRaw' || k === 'readingRaw')
      next[k.replace('Raw', 'Band')] = v
        ? String(
            rawToIeltsBand(
              +v,
              k === 'listeningRaw' ? 'listening' : 'reading',
            ) ?? '',
          )
        : ''
    set(next)
  }
  async function save() {
    const values = Object.fromEntries(
      Object.keys(labels).map((k) => [
        k,
        limits[k]
          ? num(k)
          : k === 'retestDate'
            ? data[k] || undefined
            : (data[k] ?? ''),
      ]),
    )
    const row = entitySchemas[kind].parse({
      ...values,
      id: data.id || crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      isJointMock: joint,
      totalScore: sum,
      subjectScores: general
        ? Object.fromEntries(
            enabled.filter((k) => num(k) != null).map((k) => [k, num(k)]),
          )
        : undefined,
      overallEstimate: overall,
    })
    await db.records(kind).put(row)
    reset()
  }
  return (
    <section id={kind}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save().catch(p.fail)
        }}
      >
        <div className="fields">
          {Object.entries(labels).map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                aria-label={label}
                type={
                  limits[k]
                    ? 'number'
                    : k === 'date' || k === 'retestDate'
                      ? 'date'
                      : 'text'
                }
                required={k === 'date'}
                min={limits[k] ? 0 : undefined}
                max={limits[k]}
                step={k.endsWith('Band') ? 0.5 : k.endsWith('Raw') ? 1 : 'any'}
                value={data[k] ?? ''}
                onChange={(e) => change(k, e.target.value)}
              />
            </label>
          ))}
        </div>
        <div className="tools">
          {kind === 'mockKaoyan' && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={joint}
                  onChange={(e) => mark(e.target.checked)}
                />
                联考
              </label>
              <output>
                合计 {sum ?? '—'} /{' '}
                {general ? enabled.reduce((s, k) => s + limits[k], 0) : 500}
              </output>
            </>
          )}
          {kind === 'mockIelts' && <output>总分估计 {overall ?? '—'}</output>}
          <button className="primary">
            {data.id ? '保存修改' : '记录成绩'}
          </button>
          {data.id && (
            <button type="button" onClick={reset}>
              取消
            </button>
          )}
        </div>
      </form>
      {p[kind]
        .filter((x) => !('paperName' in x) || !!x.subjectScores === general)
        .slice()
        .sort(byDate)
        .map((x) => (
          <article key={x.id}>
            <div className="line">
              <b>
                {x.date}　
                {'paperName' in x
                  ? (x.isJointMock ? '联考 · ' : '') + x.paperName
                  : 'paperCode' in x
                    ? x.paperCode
                    : 'A 类'}
                　{total(x) ?? '—'}
              </b>
              <div className="tools">
                <button
                  onClick={() => {
                    set(
                      Object.fromEntries(
                        Object.entries({
                          ...x,
                          ...('subjectScores' in x ? x.subjectScores : {}),
                        }).map(([k, v]) => [k, String(v ?? '')]),
                      ),
                    )
                    mark('isJointMock' in x && x.isJointMock)
                    document.getElementById(kind)?.scrollIntoView()
                  }}
                >
                  编辑
                </button>
                <button
                  onClick={() =>
                    confirm('删除该次成绩？') &&
                    db
                      .records(kind)
                      .delete(x.id)
                      .then(() => {
                        if (data.id === x.id) reset()
                      })
                      .catch(p.fail)
                  }
                >
                  删除
                </button>
              </div>
            </div>
            <small>
              {Object.entries(fields[kind])
                .flatMap(([k, v]) => {
                  const n = Reflect.get(x, k)
                  return n == null || n === '' ? [] : [v + ' ' + n]
                })
                .join('　')}
            </small>
          </article>
        ))}
    </section>
  )
}
const byDate = (a: Entry, b: Entry) =>
  b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt)
function Radar({ rows }: { rows: Entities['mockIelts'][] }) {
  const latest = rows
    .slice()
    .sort(byDate)
    .find((x) => x.overallEstimate != null)
  const lines = [
    [7.5, 7.5, 6.5, 6.5],
    [8, 8, 7, 7],
  ]
  if (latest)
    lines.push([
      latest.listeningBand!,
      latest.readingBand!,
      latest.writingBand!,
      latest.speakingBand!,
    ])
  return (
    <>
      <svg
        className="plot"
        viewBox="-130 -115 260 230"
        aria-label="雅思四项雷达图"
      >
        <path
          d="M-90 0H90 M0 -90V90 M0 -90L90 0 0 90 -90 0Z"
          stroke="var(--line)"
          fill="none"
        />
        {lines.map(([l, r, w, s], i) => (
          <polygon
            key={i}
            points={`0,${-l * 10} ${r * 10},0 0,${w * 10} ${-s * 10},0`}
            stroke={['var(--cs408)', 'var(--lang)', 'var(--math)'][i]}
            strokeWidth="2"
            strokeDasharray={['5 3', '2 2', 'none'][i]}
            fill={i === 2 ? 'var(--math)' : 'none'}
            fillOpacity=".1"
          />
        ))}
        <g fill="currentColor" textAnchor="middle">
          <text y="-96">听力</text>
          <text x="110" y="5">
            阅读
          </text>
          <text y="108">写作</text>
          <text x="-110" y="5">
            口语
          </text>
        </g>
      </svg>
      <div style={{ color: 'var(--cs408)' }}>
        主攻 7.0　7.5 / 7.5 / 6.5 / 6.5
      </div>
      <div style={{ color: 'var(--lang)' }}>冲刺 7.5　8 / 8 / 7 / 7</div>
      <div style={{ color: 'var(--math)' }}>
        {latest
          ? latest.date + ' 实测　' + lines[2].join(' / ')
          : '录入四项后显示实测'}
      </div>
    </>
  )
}
function Decision({ p }: { p: Props }) {
  const { names, enabled, profile, custom } = usePlan()
  if (custom) {
    const recent = p.mockKaoyan
      .filter((x) => enabled.every((k) => x.subjectScores?.[k] != null))
      .sort(byDate)
      .slice(0, 3)
    return (
      <>
        {enabled.map((k) => {
          const s = profile.subjects[k],
            mean = recent.length
              ? recent.reduce((v, x) => v + x.subjectScores![k]!, 0) /
                recent.length
              : undefined
          return (
            <div className="line" key={k}>
              <strong>{names[k]}</strong>
              <span>
                近期均分 {mean?.toFixed(1) ?? '—'}　目标 {s.targetScore} /{' '}
                {s.fullScore}
              </span>
            </div>
          )
        })}
      </>
    )
  }
  const targets = p.config.targets.kaoyan,
    rows = p.mockKaoyan.filter((x) => !x.subjectScores).sort(byDate),
    s = summarizeRecentMocks(rows, targets)
  const all = rows.filter((x) => x.totalScore != null).reverse()
  const points = all.map((r, i) => [
    all.length === 1 ? 260 : 20 + (480 * i) / (all.length - 1),
    160 - r.totalScore! * 0.28,
  ])
  return (
    <>
      <svg className="plot" aria-label="考研总分趋势" viewBox="0 0 560 190">
        <path d="M20 20V160H500" fill="none" stroke="var(--line)" />
        <path d="M20 62H500" stroke="var(--politics)" strokeDasharray="5 4" />
        <text x="510" y="67" fill="var(--politics)">
          350
        </text>
        <polyline
          points={points.join(' ')}
          stroke="var(--math)"
          fill="none"
          strokeWidth="2"
        />
        {points.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="4" fill="var(--math)">
            <title>
              {all[i].date} · {all[i].totalScore}
            </title>
          </circle>
        ))}
        <g fill="currentColor">
          <text x="20" y="185">
            {all[0]?.date}
          </text>
          <text x="500" textAnchor="end" y="185">
            {all.at(-1)?.date}
          </text>
        </g>
      </svg>
      <h3>近期模考</h3>
      {s ? (
        <p>
          近 {s.count} 次完整模考（联考 {s.joint} 次）　均分{' '}
          <b>{s.total.toFixed(1)}</b>　{s.gap > 0 ? '还差' : '超出目标 '}
          {Math.abs(s.gap).toFixed(1)} 分<br />
          优先补强　{s.weak.map((k) => names[k]).join('、')}
        </p>
      ) : (
        <p>待录入完整四科成绩。优先取最近三次联考，不足时以完整模考补齐。</p>
      )}
      {subjects.map((k, i) => {
        const max = i < 2 ? 150 : 100
        return (
          <div className="benchmark" key={k}>
            <span>{names[k]}</span>
            <div>
              <i
                style={{
                  width: ((s?.means[k] ?? 0) / max) * 100 + '%',
                  background: 'var(--' + k + ')',
                }}
              />
              <em style={{ left: (targets[k] / max) * 100 + '%' }} />
            </div>
            <b>
              {s?.means[k].toFixed(1) ?? '—'} / {targets[k]}
            </b>
          </div>
        )
      })}
    </>
  )
}
const schoolStorageKey = dbName + '.schools.v2'

function SchoolWorkbenchPanel({
  p,
  recentAvg,
}: {
  p: Props
  recentAvg: number | null
}) {
  const [wb, setWb] = useState<SchoolWorkbenchState>(() =>
    loadSchoolWorkbench(schoolStorageKey, defaultSchoolWorkbench),
  )
  const [compare, setCompare] = useState(false)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({
    schoolName: '',
    collegeName: '',
    majorCode: '',
    majorName: '',
    tier: 'match' as SchoolTier,
    eligibility: 'unverified' as EligibilityStatus,
    eligibilityNote: '',
    location: '',
    cutoff3Yr: '325',
    median3Yr: '350',
    retestRatio: '约 1.2:1',
  })

  function persist(next: SchoolWorkbenchState) {
    setWb(next)
    saveSchoolWorkbench(schoolStorageKey, next)
  }

  function addSchool() {
    if (!draft.schoolName.trim()) return
    const item: SchoolTarget = {
      id: crypto.randomUUID(),
      schoolName: draft.schoolName.trim(),
      collegeName: draft.collegeName.trim() || '待核对学院',
      majorCode: draft.majorCode.trim(),
      majorName: draft.majorName.trim(),
      tier: draft.tier,
      examSubjects: '按目标专业目录核对',
      eligibility: draft.eligibility,
      eligibilityNote: draft.eligibilityNote.trim(),
      location: draft.location.trim() || '待填写',
      cutoff3Yr: Number(draft.cutoff3Yr) || 320,
      median3Yr: Number(draft.median3Yr) || 350,
      unifiedQuota: '待核对扣除推免后名额',
      retestRatio: draft.retestRatio.trim() || '约 1.2:1',
      isFirstChoice: false,
      notes: '',
    }
    persist({ ...wb, schools: [...wb.schools, item] })
    setAdding(false)
    setDraft({ ...draft, schoolName: '', collegeName: '' })
  }

  async function lockFirst(target: SchoolTarget) {
    persist({
      ...wb,
      schools: wb.schools.map((s) => ({
        ...s,
        isFirstChoice: s.id === target.id,
      })),
    })
    try {
      await db.records('adminMilestones').put(
        entitySchemas.adminMilestones.parse({
          id: 'first-choice-lock',
          targetMonth: 9,
          title: `一志愿锁定核查 · ${target.schoolName} ${target.majorCode}`,
          detail: `已锁定 ${target.schoolName} ${target.collegeName} ${target.majorCode} ${target.majorName}（${TIER_LABELS[target.tier]}），请按 9 月简章最终核实。`,
          contactOrUrl: target.eligibilityNote,
          status: target.eligibility === 'verifiedOk' ? 'in_progress' : 'todo',
          dueDate: `${p.config.reviewEndDate.slice(0, 4)}-09-25`,
          evidenceMediaIds: [],
          notes: `锁定日期 ${p.date} · 参考复试线 ${target.cutoff3Yr} / 中位数 ${target.median3Yr}`,
          updatedAt: new Date().toISOString(),
        }),
      )
    } catch (e) {
      p.fail(e)
    }
  }

  const latestIelts = p.mockIelts
    .slice()
    .sort(byDate)
    .find((x) => x.overallEstimate != null)

  return (
    <div className="reschedule-card">
      <div className="tools" style={{ marginTop: 0 }}>
        <button type="button" onClick={() => setAdding((v) => !v)}>
          {adding ? '收起表单' : '+ 新增冲/稳/保目标院校'}
        </button>
        {wb.schools.length >= 2 && (
          <button type="button" onClick={() => setCompare((v) => !v)}>
            {compare ? '收起并排对比' : '展开 2–4 校并排对比'}
          </button>
        )}
      </div>
      {adding && (
        <div className="fields" style={{ marginBottom: 12 }}>
          <label>
            目标院校
            <input
              value={draft.schoolName}
              onChange={(e) =>
                setDraft({ ...draft, schoolName: e.target.value })
              }
            />
          </label>
          <label>
            专业代码
            <input
              value={draft.majorCode}
              onChange={(e) =>
                setDraft({ ...draft, majorCode: e.target.value })
              }
            />
          </label>
          <label>
            专业名称
            <input
              value={draft.majorName}
              onChange={(e) =>
                setDraft({ ...draft, majorName: e.target.value })
              }
            />
          </label>
          <label>
            梯度
            <select
              value={draft.tier}
              onChange={(e) =>
                setDraft({ ...draft, tier: e.target.value as SchoolTier })
              }
            >
              <option value="reach">冲刺</option>
              <option value="match">稳妥</option>
              <option value="safety">保底</option>
            </select>
          </label>
          <label>
            近三年复试线
            <input
              type="number"
              value={draft.cutoff3Yr}
              onChange={(e) =>
                setDraft({ ...draft, cutoff3Yr: e.target.value })
              }
            />
          </label>
          <label>
            近三年中位数
            <input
              type="number"
              value={draft.median3Yr}
              onChange={(e) =>
                setDraft({ ...draft, median3Yr: e.target.value })
              }
            />
          </label>
          <div className="tools">
            <button type="button" className="primary" onClick={addSchool}>
              保存目标院校
            </button>
          </div>
        </div>
      )}
      {compare && wb.schools.length >= 2 && (
        <table>
          <thead>
            <tr>
              <th>维度</th>
              {wb.schools.slice(0, 4).map((s) => (
                <th key={s.id}>
                  {s.schoolName} {s.majorCode}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>梯度</th>
              {wb.schools.slice(0, 4).map((s) => (
                <td key={s.id}>
                  {TIER_LABELS[s.tier]}
                  {s.isFirstChoice ? '（一志愿）' : ''}
                </td>
              ))}
            </tr>
            <tr>
              <th>匹配灯</th>
              {wb.schools.slice(0, 4).map((s) => {
                const m = evaluateSchoolMatch(s, recentAvg)
                return (
                  <td key={s.id}>
                    {m.badge} {m.label}
                  </td>
                )
              })}
            </tr>
            <tr>
              <th>线 / 中位</th>
              {wb.schools.slice(0, 4).map((s) => (
                <td key={s.id}>
                  {s.cutoff3Yr} / {s.median3Yr}
                </td>
              ))}
            </tr>
            <tr>
              <th>资格状态</th>
              {wb.schools.slice(0, 4).map((s) => (
                <td key={s.id}>{ELIGIBILITY_LABELS[s.eligibility]}</td>
              ))}
            </tr>
          </tbody>
        </table>
      )}
      <div className="pairs">
        {wb.schools.map((s) => {
          const match = evaluateSchoolMatch(s, recentAvg)
          return (
            <article key={s.id}>
              <div className="overview-badges">
                <span className="badge-pill">
                  {TIER_LABELS[s.tier]} · {match.badge} {match.label}
                </span>
                {s.isFirstChoice && <span className="badge-pill">已锁一志愿</span>}
              </div>
              <strong>
                {s.schoolName} · {s.majorCode} {s.majorName}
              </strong>
              <p>
                {s.collegeName} · {s.location} · 复试线 {s.cutoff3Yr} / 中位数{' '}
                {s.median3Yr}
              </p>
              <small>
                {match.message}
                {s.eligibilityNote ? ' ｜ 核查：' + s.eligibilityNote : ''}
              </small>
              <div className="tools">
                {!s.isFirstChoice && (
                  <button type="button" onClick={() => void lockFirst(s)}>
                    锁为一志愿
                  </button>
                )}
                {wb.schools.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      persist({
                        ...wb,
                        schools: wb.schools.filter((x) => x.id !== s.id),
                      })
                    }
                  >
                    移除
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>
      <div className="calm-note" style={{ marginBottom: 0 }}>
        <strong>🌏 {wb.overseas.region}</strong>：{wb.overseas.targetSchools}（
        {wb.overseas.programDirection}）
        <br />
        {evaluateOverseasIeltsFit(wb.overseas, latestIelts)}
      </div>
    </div>
  )
}

export function Scores(p: Props) {
  const { modules, profile, custom } = usePlan()
  const recentAvg = custom
    ? null
    : (summarizeRecentMocks(
        p.mockKaoyan.filter((x) => !x.subjectScores).sort(byDate),
        p.config.targets.kaoyan,
      )?.total ?? null)
  return (
    <>
      <main className="folio">
        <div className="imprint">07　/　MOCK EXAMS</div>
        <h2>{custom ? '分科模考' : '考研四科'}</h2>
        <Decision p={p} />
        {modules.schoolComparison && (
          <>
            <h3>{custom ? '目标院校与方向' : schoolHeading}</h3>
            <div className="pairs">
              {profile.targetChoices?.map((x, i) => (
                <article key={i}>
                  <strong>{x.title}</strong>
                  <p>{x.note}</p>
                  <small>{x.reminder}</small>
                </article>
              ))}
            </div>
            <p className="red">{profile.targetAlert}</p>
            <SchoolWorkbenchPanel p={p} recentAvg={recentAvg} />
          </>
        )}
        <h3>成绩录入与历史</h3>
        <Form kind="mockKaoyan" p={p} />
      </main>
      {modules.languageExam && (
        <aside className="folio">
          <div className="imprint">07　/　ACADEMIC</div>
          <h2>雅思 A 类</h2>
          <Radar rows={p.mockIelts} />
          <p>答对数换算仅供估分，可按试卷手动调整。</p>
          <Form kind="mockIelts" p={p} />
          {modules.cet6 && (
            <details open={p.config.cet6Mode !== 'skip'}>
              <summary>
                大学英语六级　{p.config.cet6Mode === 'skip' ? '已归档' : '成绩'}{' '}
                · {p.mockCet6.length}
              </summary>
              <Form kind="mockCet6" p={p} />
            </details>
          )}
        </aside>
      )}
    </>
  )
}
