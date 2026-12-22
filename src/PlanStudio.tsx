import { useState } from 'react'
import {
  presets,
  defaults,
  adminMilestones,
  studyPacks,
  quickLinks,
} from '@edition'
import {
  presets as generic,
  adminMilestones as genericAdmin,
  studyPacks as genericBooks,
} from './editions/opensource'
import { db } from './storage/db'
import { type ExamConfig, type PlanProfile } from './types/schema'
import {
  profileFor,
  subjects,
  validateExamConfig,
} from './domain/scheduleEngine'
import {
  exportPlanPack,
  parsePlanPack,
  weeklyCsvTemplate,
  parseWeeklyCsv,
  buildAiPlanPrompt,
  type PlanPack,
} from './domain/planPack'

function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([text], {
      type: name.endsWith('.csv')
        ? 'text/csv;charset=utf-8'
        : 'application/json',
    }),
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
const modules = {
  studio: '口语写作',
  cs408Tools: '408 工具',
  languageExam: '语言模考',
  cet6: '六级',
  schoolComparison: '院校对比',
}
const numbers = {
  weekdayMinutes: '平日分钟',
  weekendMinutes: '周末分钟',
  taperMinutes: '减量分钟',
  fullScore: '满分',
  targetScore: '目标分',
}
const dates = {
  startDate: '开始日期',
  endDate: '结束日期',
  reviewEndDate: '复习收官日',
  kaoyanDay1Date: '主考日',
}
type Draft = ExamConfig & { planProfile: PlanProfile }
type Preview = ReturnType<typeof parsePlanPack>
function draftFor(c: ExamConfig): Draft {
  const p = profileFor(c)
  return { ...c, planProfile: p }
}
export function PlanStudio({ config }: { config: ExamConfig }) {
  const [draft, set] = useState(() => draftFor(config)),
    [extras, include] = useState(false),
    [status, say] = useState(''),
    [source, write] = useState(''),
    [preview, show] = useState<Preview>(),
    [prompt, display] = useState('')
  const p = draft.planProfile,
    personal = p.mode === 'personal_2027'
  const check = validateExamConfig(draft),
    valid = check.status === 'ok'
  function edit(fn: (d: Draft) => void) {
    const next = structuredClone(draft)
    fn(next)
    set(next)
    say('尚未保存')
    display('')
  }
  function handle(error: unknown) {
    say('操作失败：' + String(error))
  }
  async function save(next: Draft, pack?: PlanPack) {
    try {
      const c = {
        ...next,
        preferences: config.preferences,
        updatedAt: new Date().toISOString(),
      }

      await db.transaction(
        'rw',
        db.config,
        db.records('studyPacks'),
        db.records('adminMilestones'),
        db.records('quickLinks'),
        async () => {
          await db.saveSettings(c)
          if (!extras || !pack) return
          const books = db.records('studyPacks'),
            admin = db.records('adminMilestones'),
            links = db.records('quickLinks')
          for (const b of pack.studyPacks ?? []) {
            if (await books.get(b.id)) continue
            await books.add({
              ...b,
              questions: b.questions.map((q) => ({
                ...q,
                id: crypto.randomUUID(),
              })),
            })
          }
          for (const m of pack.adminMilestones ?? [])
            if (!(await admin.get(m.id))) await admin.add(m)
          for (const l of pack.quickLinks ?? [])
            if (!(await links.get(l.id))) await links.add(l)
        },
      )
      set(draftFor(c))
      show(undefined)
      display('')
      say('已保存并重算 · ' + c.planProfile.title)
    } catch (e) {
      handle(e)
    }
  }
  function choose(x: typeof defaults) {
    const original = x.planProfile.mode === 'personal_2027'
    const next = { ...config, ...x }
    const pack = {
      packSchemaVersion: '1.0.0' as const,
      ...x,
      studyPacks: original ? studyPacks : genericBooks,
      quickLinks: original ? quickLinks : [],
      adminMilestones: (original ? adminMilestones : genericAdmin).map((m) => ({
        ...m,
        status: 'todo' as const,
        notes: '' as const,
      })),
    }
    void save(next, pack)
  }
  function inspect(text: string) {
    write(text)
    show(undefined)
    try {
      show(parsePlanPack(text))
      say('仅预览，尚未写入')
    } catch (e) {
      handle(e)
    }
  }
  async function file(f: File, csv: boolean) {
    try {
      const text = await f.text()
      if (!csv) {
        inspect(text)
        return
      }
      const customWeeks = parseWeeklyCsv(text, p)
      edit((d) => (d.planProfile.customWeeks = customWeeks))
      say('已读取 ' + customWeeks.length + ' 周，保存方案后生效')
    } catch (e) {
      handle(e)
    }
  }
  function apply({ pack }: Preview) {
    const {
      reviewEndDate,
      kaoyanDay1Date,
      ieltsDate,
      cet6Date,
      cet6Mode,
      targets,
    } = pack
    const next = {
      ...config,
      planProfile: profileFor(pack),
      reviewEndDate,
      kaoyanDay1Date,
      ieltsDate,
      cet6Date,
      cet6Mode,
      targets,
      allowOutOfRangeOverride: false,
    }
    void save(next, pack)
  }
  async function copy() {
    const text = buildAiPlanPrompt(p)
    display(text)
    try {
      await navigator.clipboard.writeText(text)
      say('提示词已复制')
    } catch {
      say('请在下方文本框全选复制')
    }
  }
  return (
    <section id="plan-studio">
      <div className="imprint">PLAN　/　方案定制与导入</div>
      <h3>选择起点</h3>
      <p>
        切换立即保存，仅更新排程与科目方案，保留已有打卡和错题。历史记录按原科目槽位归类。
      </p>
      <label>
        <input
          type="checkbox"
          checked={extras}
          onChange={(e) => include(e.target.checked)}
        />{' '}
        同时添加手册、里程碑与入口（同 ID 跳过）
      </label>
      <div className="tools">
        {presets.map((x) => (
          <button
            key={x.planProfile.presetId}
            aria-pressed={x.planProfile.presetId === p.presetId}
            onClick={() => choose(x)}
          >
            {x.planProfile.mode === 'personal_2027'
              ? '切回我的 ' + x.planProfile.title.slice(0, 4) + ' 个人方案'
              : x.planProfile.title}
          </button>
        ))}
      </div>
      {personal ? (
        <p>个人方案使用原排程。选择通用模板后可编辑配额、考期与周计划。</p>
      ) : (
        <>
          <h3>计划区间</h3>
          <div className="fields">
            <label>
              方案标题
              <input
                value={p.title}
                onChange={(e) =>
                  edit((d) => (d.planProfile.title = e.target.value))
                }
              />
            </label>
            <label>
              副标题
              <input
                value={p.subtitle}
                onChange={(e) =>
                  edit((d) => (d.planProfile.subtitle = e.target.value))
                }
              />
            </label>
            {(Object.keys(dates) as (keyof typeof dates)[]).map((k) => (
              <label key={k}>
                {dates[k]}
                <input
                  type="date"
                  value={k === 'startDate' || k === 'endDate' ? p[k] : draft[k]}
                  onChange={(e) =>
                    edit((d) => {
                      if (k === 'startDate' || k === 'endDate') {
                        d.planProfile[k] = e.target.value
                      } else d[k] = e.target.value
                    })
                  }
                />
              </label>
            ))}
            <label>
              考前减量天数
              <input
                type="number"
                min="0"
                max="30"
                value={p.taperDays}
                onChange={(e) =>
                  edit((d) => (d.planProfile.taperDays = +e.target.value))
                }
              />
            </label>
          </div>
          {!!p.customWeeks?.length && (
            <p>
              已配置 {p.customWeeks.length} 周。改期后如日期不匹配，请重新导入。
              <button
                onClick={() => edit((d) => delete d.planProfile.customWeeks)}
              >
                清空草稿周计划
              </button>
            </p>
          )}
          <h3>考试倒计时</h3>
          {p.examMilestones.map((x, i) => (
            <div className="fields" key={i}>
              <label>
                考试名称
                <input
                  value={x.title}
                  onChange={(e) =>
                    edit(
                      (d) =>
                        (d.planProfile.examMilestones[i].title =
                          e.target.value),
                    )
                  }
                />
              </label>
              <label>
                考试日期
                <input
                  type="date"
                  value={x.date}
                  onChange={(e) =>
                    edit(
                      (d) =>
                        (d.planProfile.examMilestones[i].date = e.target.value),
                    )
                  }
                />
              </label>
              <button
                onClick={() =>
                  edit((d) => d.planProfile.examMilestones.splice(i, 1))
                }
              >
                删除考试
              </button>
            </div>
          ))}
          <button
            onClick={() =>
              edit((d) =>
                d.planProfile.examMilestones.push({
                  id: crypto.randomUUID(),
                  title: '新考试',
                  date: d.kaoyanDay1Date,
                }),
              )
            }
          >
            添加考试
          </button>
          <h3>五科配额</h3>
          {subjects.map((k, i) => {
            const s = p.subjects[k]
            return (
              <fieldset key={k}>
                <legend style={{ color: 'var(--' + k + ')' }}>
                  <label>
                    <input
                      type="checkbox"
                      checked={s.enabled}
                      onChange={(e) =>
                        edit(
                          (d) =>
                            (d.planProfile.subjects[k].enabled =
                              e.target.checked),
                        )
                      }
                    />{' '}
                    启用科目 {i + 1} · {s.label}
                  </label>
                </legend>
                <div className="fields">
                  <label>
                    科目名称 {i + 1}
                    <input
                      value={s.label}
                      onChange={(e) =>
                        edit((d) => {
                          const x = d.planProfile.subjects[k]
                          x.label = e.target.value
                          x.shortLabel = x.label.trim().slice(0, 4).trim()
                        })
                      }
                    />
                  </label>
                  {(Object.keys(numbers) as (keyof typeof numbers)[]).map(
                    (key) => (
                      <label key={key}>
                        {numbers[key]}
                        <input
                          type="number"
                          min="0"
                          step={key.endsWith('Score') ? 'any' : 1}
                          value={s[key]}
                          onChange={(e) =>
                            edit(
                              (d) =>
                                (d.planProfile.subjects[k][key] =
                                  +e.target.value),
                            )
                          }
                        />
                      </label>
                    ),
                  )}
                </div>
              </fieldset>
            )
          })}
          <h3>功能模块</h3>
          <div className="tools">
            {(Object.keys(modules) as (keyof typeof modules)[]).map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={p.modules[k]}
                  onChange={(e) =>
                    edit((d) => {
                      d.planProfile.modules[k] = e.target.checked
                      if (k === 'cet6')
                        d.cet6Mode = e.target.checked ? 'continue' : 'skip'
                    })
                  }
                />
                {modules[k]}
              </label>
            ))}
          </div>
          {p.modules.schoolComparison && (
            <>
              {p.targetChoices?.map((x, i) => (
                <fieldset key={i}>
                  <legend>方向 {i + 1}</legend>
                  {(['title', 'note', 'reminder'] as const).map((k, j) => (
                    <label key={k}>
                      {['院校或方向', '说明', '提醒'][j]}
                      <input
                        value={x[k]}
                        onChange={(e) =>
                          edit(
                            (d) =>
                              (d.planProfile.targetChoices![i][k] =
                                e.target.value),
                          )
                        }
                      />
                    </label>
                  ))}
                  <button
                    onClick={() =>
                      edit((d) => d.planProfile.targetChoices!.splice(i, 1))
                    }
                  >
                    删除方向
                  </button>
                </fieldset>
              ))}
              <button
                onClick={() =>
                  edit((d) =>
                    (d.planProfile.targetChoices ??= []).push({
                      title: '新方向',
                      note: '',
                      reminder: '',
                    }),
                  )
                }
              >
                添加方向
              </button>
              <label>
                报考提醒
                <input
                  value={p.targetAlert ?? ''}
                  onChange={(e) =>
                    edit((d) => (d.planProfile.targetAlert = e.target.value))
                  }
                />
              </label>
            </>
          )}
          {check.status === 'warning' && (
            <p className="red" role="alert">
              {check.issues.join('，')}
            </p>
          )}
          <button
            className="primary"
            disabled={!valid}
            onClick={() => save(draft)}
          >
            保存方案
          </button>
        </>
      )}
      <p role="status" className="plan-status">
        {status}
      </p>
      <h3>方案交换</h3>
      <p>
        纯模板排除学习记录、附件和院校卡。分享前请检查标题与周任务等自填内容。
      </p>
      <div className="tools">
        <button
          onClick={() =>
            download(
              '方案模板.json',
              exportPlanPack({ examConfig: { ...config, ...generic[0] } }),
            )
          }
        >
          下载方案 JSON 模板
        </button>
        <button
          onClick={() =>
            download('纯方案.json', exportPlanPack({ examConfig: config }))
          }
        >
          导出当前纯方案模板
        </button>
      </div>
      <label>
        上传方案 JSON
        <input
          type="file"
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void file(f, false)
            e.target.value = ''
          }}
        />
      </label>
      <label>
        粘贴方案 JSON
        <textarea
          rows={3}
          value={source}
          onChange={(e) => {
            write(e.target.value)
            show(undefined)
          }}
        />
      </label>
      <button onClick={() => inspect(source)}>只读预览</button>
      {preview && (
        <article>
          <strong>{preview.preview.title}</strong>
          <p>
            {preview.preview.startDate} 至 {preview.preview.endDate} ·{' '}
            {preview.preview.subjects.join('、')} · 周计划{' '}
            {preview.preview.weekCount} 条 · 手册 {preview.preview.packCount} 套
          </p>
          <button onClick={() => apply(preview)}>应用预览方案</button>
        </article>
      )}
      {!personal && (
        <>
          <h3>周计划 · Excel CSV</h3>
          <button
            disabled={!valid}
            onClick={() => download('周计划.csv', weeklyCsvTemplate(p))}
          >
            下载周计划 CSV 模板
          </button>
          <label>
            上传 CSV 周计划表
            <input
              type="file"
              accept=".csv"
              disabled={!valid}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void file(f, true)
                e.target.value = ''
              }}
            />
          </label>
        </>
      )}
      <h3>AI 辅助编制</h3>
      <button disabled={!valid} onClick={copy}>
        复制 AI 生成方案 Prompt
      </button>
      {prompt && (
        <label>
          提示词（可手动复制）
          <textarea
            rows={8}
            readOnly
            value={prompt}
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
    </section>
  )
}
