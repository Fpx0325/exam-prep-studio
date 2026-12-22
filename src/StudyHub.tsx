import { useState, useEffect } from 'react'
import { db } from './storage/db'
import { usePlan } from './common'
import {
  parsePack,
  template,
  toMarkdown,
  type Format,
  kinds,
} from './domain/packParser'
import { entitySchemas, type Entities, type StudyPack } from './types/schema'
import { Question, Solution } from './Questions'
import { Ink, Options, matches, matchWrong, type StudyProps } from './StudyText'
import { Tools408 } from './Tools408'
const tabs = [
  '复习路线',
  '易错对照',
  '分类题库',
  '考前速记',
  '408 交互工具',
  '展开全册视图',
]
function saveFile(name: string, content: string) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(
    new Blob([content], { type: 'text/plain;charset=utf-8' }),
  )
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function Notes({ p, tab }: { p: StudyPack; tab: number }) {
  return (
    <>
      {(tab === 0 || tab === 5) && (
        <section>
          <h3>复习路线</h3>
          {p.roadmap.map((r, i) => (
            <article key={i}>
              <strong>
                {i + 1}　{r.step}
              </strong>
              <p>
                <Ink text={r.detail} />
              </p>
              <small>{r.pageRef}</small>
            </article>
          ))}
        </section>
      )}
      {(tab === 1 || tab === 5) && (
        <section>
          <h3>易错对照</h3>
          {p.cheatSheet.map((r, i) => (
            <article key={i}>
              <strong>{r.title}</strong>
              <p>
                <Ink text={r.markdown} />
              </p>
              {r.traps?.map((x, j) => (
                <p key={j}>
                  易错　
                  <Ink text={x} />
                </p>
              ))}
            </article>
          ))}
        </section>
      )}
    </>
  )
}
function Recall({ p }: { p: StudyPack }) {
  const [pick, draw] = useState<number>(),
    [shown, reveal] = useState(false)
  return (
    <section>
      <h3>考前速记</h3>
      <div className="tools">
        <button
          disabled={!p.quickRecall.length}
          onClick={() => {
            draw(Math.floor(Math.random() * p.quickRecall.length))
            reveal(false)
          }}
        >
          翻书抽查
        </button>
        {pick !== undefined && (
          <>
            <button onClick={() => reveal(true)}>揭晓定位</button>
            <button onClick={() => draw(undefined)}>结束抽查</button>
          </>
        )}
      </div>
      {p.quickRecall.map(
        (r, i) =>
          (pick === undefined || pick === i) && (
            <article key={i}>
              <strong>{r.term}</strong>
              {pick === undefined || shown ? (
                <>
                  <p>
                    <Ink text={r.cue} />
                  </p>
                  <small>{r.pageRef}</small>
                </>
              ) : (
                <p>先口述要点，再翻书定位。</p>
              )}
            </article>
          ),
      )}
    </section>
  )
}
function Paper({ p, answers }: { p: StudyPack; answers: boolean }) {
  return (
    <div className="paper">
      <h2>{p.title}</h2>
      {answers && <Notes p={p} tab={5} />}
      <h3>分类题库</h3>
      {p.questions.map((q, i) => (
        <article key={i}>
          <h4>
            {i + 1} · {kinds[q.type]}　{q.promptText}
          </h4>
          {q.options.join('　　 ')}
          {answers ? <Solution q={q} /> : <div className="writing-space" />}
        </article>
      ))}
      {answers && (
        <>
          <h3>考前速记</h3>
          {p.quickRecall.map((r, i) => (
            <article key={i}>
              {r.term}　<Ink text={r.cue} />　{r.pageRef}
            </article>
          ))}
        </>
      )}
    </div>
  )
}
type Props = StudyProps & {
  packs: StudyPack[]
  attempts: Entities['studyAttempts'][]
  jump: (id: string) => void
}
export function StudyHub({
  packs: allPacks,
  attempts,
  date,
  wrong,
  jump,
  fail,
}: Props) {
  const { names, enabled, modules, custom } = usePlan()
  const packs = allPacks.filter((b) => enabled.includes(b.subject))
  const [id, select] = useState(sessionStorage.getItem('pack')),
    [subject, filter] = useState(''),
    [query, search] = useState(''),
    [tab, show] = useState(0),
    [only, limit] = useState(false),
    [open, mask] = useState<string[]>([]),
    [answers, include] = useState(true),
    [editor, write] = useState<string>(),
    [error, warn] = useState(''),
    [target, focus] = useState(''),
    [reset, key] = useState(0)
  const list = packs.filter((x) => !subject || x.subject === subject),
    p = list.find((x) => x.id === id) ?? list[0]
  const table = db.records('studyPacks'),
    logs = db.records('studyAttempts')
  function choose(value: string, t = 0, anchor = 'book-title') {
    sessionStorage.setItem('pack', value)
    select(value)
    show(t)
    mask([])
    limit(false)
    search('')
    focus(anchor)
    key((n) => n + 1)
  }
  useEffect(() => {
    if (target && p?.id === id) {
      document.getElementById(target)?.focus()
      document.getElementById(target)?.scrollIntoView({ block: 'center' })
      focus('')
    }
  }, [target, p, id])
  async function add(source: string, format: Format) {
    try {
      const data = parsePack(source, format)
      if (!enabled.includes(data.subject))
        throw Error('请先启用对应科目或调整模板中的科目键')
      // Import as a fresh copy so question identities never alias another book's mistakes.
      const copy = entitySchemas.studyPacks.parse({
        ...data,
        id: crypto.randomUUID(),
        updatedAt: new Date().toISOString(),
        questions: data.questions.map((q) => ({
          ...q,
          id: crypto.randomUUID(),
        })),
      })
      await table.add(copy)
      filter('')
      choose(copy.id)
      write(undefined)
      warn('')
    } catch (e) {
      warn('未保存，请核对模板。' + String(e))
    }
  }
  async function clear(remove: boolean) {
    if (
      !p ||
      !confirm(
        remove
          ? '删除自定义包及其作答？错题仍保留。'
          : '清空本包作答与复写勾选？错题仍保留。',
      )
    )
      return
    await db.transaction('rw', table, logs, async () => {
      await logs.filter((a) => a.packId === p.id).delete()
      if (remove && !p.isBuiltIn) await table.delete(p.id)
    })
    choose(
      remove ? (list.find((x) => x.id !== p.id)?.id ?? '') : p.id,
      remove ? 0 : 2,
    )
  }
  const records = new Map(
    attempts
      .filter((a) => a.packId === p?.id)
      .sort((a, b) => a.attemptedAt.localeCompare(b.attemptedAt))
      .map((a) => [a.questionId, a]),
  )
  const answered = [...records.values()].filter(
    (a) => a.isCorrect !== undefined || a.selfRating,
  )
  const missed = new Set(
    answered
      .filter((a) => !(a.isCorrect ?? a.selfRating === 'mastered'))
      .map((a) => a.questionId),
  )
  const hits = query.trim()
    ? packs.flatMap((book) => {
        const buttons = [
          book.title,
          ...book.roadmap.flatMap((r) => [r.step, r.detail, r.pageRef]),
          ...book.cheatSheet.flatMap((r) => [r.title, r.markdown, r.traps]),
          ...book.quickRecall.flatMap((r) => [r.term, r.cue, r.pageRef]),
        ]
        return [
          ...(matches(query, ...buttons, names[book.subject])
            ? [
                <button
                  className="entry"
                  key={book.id}
                  onClick={() => {
                    filter('')
                    choose(book.id, 5)
                  }}
                >
                  {book.title} · 全册
                </button>,
              ]
            : []),
          ...book.questions
            .map((q, i) =>
              matches(
                query,
                q.promptText,
                q.modelAnswer,
                q.options,
                q.acceptedAnswers,
                q.scoringPoints,
                q.pageRef,
                q.complexityHint,
              ) ? (
                <button
                  className="entry"
                  key={book.id + '-' + i}
                  onClick={() => {
                    filter('')
                    choose(book.id, 2, 'exercise-' + i)
                  }}
                >
                  {book.title} · {q.promptText}
                </button>
              ) : null,
            )
            .filter(Boolean),
        ]
      })
    : []
  if (query.trim())
    for (const w of wrong.filter(
      (w) => enabled.includes(w.subject) && matchWrong(w, query, names),
    ))
      hits.push(
        <button
          className="entry"
          key={'wrong' + w.id}
          onClick={() => jump(w.id)}
        >
          错题 · {w.promptText}
        </button>,
      )
  return (
    <>
      <main className="handbook">
        <div className="reader">
          <div className="imprint">复习手册　/　{date}</div>
          <label className="change">
            跨科检索
            <input
              id="global-search"
              type="search"
              placeholder="搜全册、题库与错题　Ctrl + K"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {query.trim() && (
            <div>
              {hits.length} 条结果{hits}
            </div>
          )}
          <div className="tools">
            <select
              aria-label="筛选科目"
              value={subject}
              onChange={(e) => {
                filter(e.target.value)
                choose(
                  packs.find(
                    (x) => !e.target.value || x.subject === e.target.value,
                  )?.id ?? '',
                )
              }}
            >
              <option value="">全部科目</option>
              <Options />
            </select>
            {p && (
              <select
                aria-label="当前复习包"
                value={p.id}
                onChange={(e) => choose(e.target.value)}
              >
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
              </select>
            )}
            <button
              className="mobile"
              onClick={() =>
                document.getElementById('manage')?.scrollIntoView()
              }
            >
              管理复习包
            </button>
          </div>
          {p ? (
            <>
              <h2
                id="book-title"
                tabIndex={-1}
                style={{ color: 'var(--' + p.subject + ')' }}
              >
                {custom && names[p.subject] + ' · '}
                {p.title}
              </h2>
              <div className="tools">
                <strong title="每题 1 分，客观题答对或主观题自评已掌握计分">
                  已答 {answered.length} / {p.questions.length}　得分{' '}
                  {answered.length - missed.size}　错题 {missed.size}
                </strong>
                <button
                  aria-pressed={only}
                  onClick={() => {
                    limit(!only)
                    show(2)
                    mask([])
                  }}
                >
                  {only ? '练习全部' : '仅练错题'}
                </button>
                <button onClick={() => clear(false).catch(fail)}>
                  重置本包作答
                </button>
              </div>
              <div className="tools">
                {tabs.map((x, i) =>
                  i === 4 && !modules.cs408Tools ? null : (
                    <button
                      key={i}
                      aria-pressed={i === tab}
                      onClick={() => show(i)}
                    >
                      {x}
                    </button>
                  ),
                )}
              </div>
              <Notes p={p} tab={tab} />
              {(tab === 2 || tab === 5) && (
                <section key={reset}>
                  <h3>分类题库</h3>
                  <div className="tools">
                    <button onClick={() => mask([])}>遮住全部答案</button>
                    <button onClick={() => mask(p.questions.map((q) => q.id))}>
                      展开全部答案
                    </button>
                  </div>
                  {only && !missed.size && <p>本包暂无错题。</p>}
                  {p.questions.map(
                    (q, i) =>
                      (!only || missed.has(q.id)) && (
                        <Question
                          key={String(only) + q.id}
                          retrying={only}
                          {...{ q, i, p, date, fail }}
                          a={records.get(q.id)}
                          open={open.includes(q.id)}
                          toggle={() =>
                            mask(
                              open.includes(q.id)
                                ? open.filter((x) => x !== q.id)
                                : [...open, q.id],
                            )
                          }
                        />
                      ),
                  )}
                </section>
              )}
              {(tab === 3 || tab === 5) && <Recall key={p.id} p={p} />}
            </>
          ) : (
            <p>本科暂无复习包，可新建或导入。</p>
          )}
          {modules.cs408Tools && (tab === 4 || !p) && <Tools408 />}
        </div>
        {p && <Paper p={p} answers={answers} />}
      </main>
      <aside id="manage">
        <h3>卷册目录</h3>
        {list.map((x) => (
          <button
            className="entry"
            key={x.id}
            style={{ color: 'var(--' + x.subject + ')' }}
            onClick={() => choose(x.id)}
          >
            {x.id === p?.id ? '当前 · ' : ''}
            {x.title}
          </button>
        ))}
        <h3>自建与导入</h3>
        {custom && (
          <p>{enabled.map((k) => k + ' · ' + names[k]).join(' / ')}</p>
        )}
        <div className="tools">
          <button
            onClick={() =>
              write(
                '# 我的复习手册\n科目：' +
                  (subject || enabled[0]) +
                  '\n## 复习路线\n\n## 易错对照\n\n## 分类题库\n\n## 考前速记\n',
              )
            }
          >
            新建自定义包
          </button>
          {(['json', 'md'] as const).map((f) => (
            <button
              key={f}
              onClick={() =>
                saveFile(
                  '复习模板.' + f,
                  template(
                    f,
                    (subject || enabled[0]) as StudyPack['subject'],
                    enabled.map((k) => k + '（' + names[k] + '）').join(' / '),
                  ),
                )
              }
            >
              {f === 'md' ? 'Markdown' : 'JSON'} 空白模板
            </button>
          ))}
        </div>
        {editor !== undefined && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              add(editor, 'md')
            }}
          >
            <small>
              每行一项，用 |
              分列。路线填步骤、说明、页码。对照填考点、串讲、易错点。速记填术语、提示、页码。题库示例「填空
              | 题干 | A;B | ==解析== | P3」。其他题型见模板。
            </small>
            <textarea
              aria-label="手册内容"
              rows={12}
              value={editor}
              onChange={(e) => write(e.target.value)}
            />
            <div className="tools">
              <button>保存手册</button>
              <button type="button" onClick={() => write(undefined)}>
                取消
              </button>
            </div>
          </form>
        )}
        <label>
          导入 JSON / Markdown 复习包
          <input
            type="file"
            accept=".md,.markdown,.json"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f)
                try {
                  await add(
                    await f.text(),
                    /\.json$/i.test(f.name) ? 'json' : 'md',
                  )
                } catch (err) {
                  fail(err)
                }
            }}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {p && (
          <>
            <div className="tools">
              <button
                onClick={() =>
                  saveFile(p.title + '.json', JSON.stringify(p, null, 2))
                }
              >
                导出当前包 JSON
              </button>
              <button onClick={() => saveFile(p.title + '.md', toMarkdown(p))}>
                导出 Markdown
              </button>
              {!p.isBuiltIn && (
                <button onClick={() => clear(true).catch(fail)}>
                  删除自定义包
                </button>
              )}
            </div>
            <h3>A4 打印</h3>
            <label>
              <input
                type="checkbox"
                checked={answers}
                onChange={(e) => include(e.target.checked)}
              />
              打印时包含答案
            </label>
            <div className="tools">
              <button className="primary" onClick={() => window.print()}>
                {answers ? '打印完整讲义' : '仅打印空白练习卷'}
              </button>
            </div>
          </>
        )}
      </aside>
    </>
  )
}
