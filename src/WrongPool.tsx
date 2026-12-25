import { useEffect, useState } from 'react'
import { db } from './storage/db'
import { saveWrong, deleteWrong } from './storage/pictures'
import { usePlan } from './common'
import { Ink, Options, matchWrong, ratings, type StudyProps } from './StudyText'
import { splitInteractiveChoices } from './domain/paperWorkflow'
import { points } from './domain/packParser'
import { PaperToolsSection } from './PaperWorkflow'
import {
  blankWrong,
  changeWrong,
  dueReviewQueue,
  sundayRetestQueue,
  pinnedNextWeekList,
  recordWrongReview,
  type Wrong,
} from './domain/wrongFlow'
export const tags = {
  concept: '概念不清',
  calculation: '计算失误',
  misread: '审题偏差',
  listening_locate: '漏听定位',
  grammar_collocation: '语法搭配',
  timeout: '时间超时',
}
const queues = [
  '今日 D+2 待复测',
  '周日闭卷回测清单',
  '下周顽固错题',
  '全部错题',
]
export function useMediaURL(id: string) {
  const [src, set] = useState('')
  useEffect(() => {
    let active = true,
      url = ''
    db.records('mediaManifest')
      .get(id)
      .then((m) => m && db.blobs.get(m.sha256))
      .then((blob) => {
        if (active && blob) set((url = URL.createObjectURL(blob)))
      })
      .catch(() => set(''))
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])
  return src
}
export function Picture({
  id,
  alt = '错题附件，点击看大图',
}: {
  id: string
  alt?: string
}) {
  const src = useMediaURL(id)
  return src ? (
    <a href={src} target="_blank" rel="noreferrer">
      <img className="thumb" src={src} alt={alt} />
    </a>
  ) : (
    <small>附件未加载，可从完整备份恢复</small>
  )
}
function Editor({
  row,
  editing,
  done,
}: {
  row: Wrong
  editing: boolean
  done: (saved: boolean) => void
}) {
  const { weekCount } = usePlan()
  const [busy, set] = useState(false),
    [error, warn] = useState('')
  return (
    <form
      className="wrong-form"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget),
          read = (k: string) => String(form.get(k) ?? '').trim()
        if (!read('prompt')) return warn('请填写题干')
        set(true)
        try {
          const answerText = read('answer')
          await saveWrong(
            {
              ...row,
              subject: read('subject') as Wrong['subject'],
              chapter: read('chapter'),
              weekNumber: Number(read('week')),
              promptText: read('prompt'),
              answerText,
              scoringPoints:
                answerText === row.answerText
                  ? row.scoringPoints
                  : points(answerText),
              bookPageRef: read('page'),
              errorTags: form.getAll('tag') as Wrong['errorTags'],
            },
            form
              .getAll('images')
              .filter((f): f is File => f instanceof File && f.size > 0),
            editing,
          )
          done(true)
        } catch (err) {
          warn('未保存。请检查图片或存储空间。' + String(err))
          set(false)
        }
      }}
    >
      <h3>{editing ? '编辑错题' : '录入纸质错题'}</h3>
      <div className="tools">
        <label>
          科目{' '}
          <select name="subject" defaultValue={row.subject}>
            <Options />
          </select>
        </label>
        <label>
          周次{' '}
          <input
            name="week"
            type="number"
            min={1}
            max={weekCount}
            required
            defaultValue={row.weekNumber}
          />
        </label>
      </div>
      <label>
        章节 <input name="chapter" defaultValue={row.chapter} />
      </label>
      <label>
        题干
        <textarea name="prompt" required defaultValue={row.promptText} />
      </label>
      <label>
        答案与解析
        <textarea
          name="answer"
          placeholder="用 ==关键词== 标记得分点"
          defaultValue={row.answerText}
        />
      </label>
      <label>
        页码 <input name="page" defaultValue={row.bookPageRef} />
      </label>
      <div className="tools">
        {Object.entries(tags).map(([k, v]) => (
          <label key={k}>
            <input
              type="checkbox"
              name="tag"
              defaultChecked={row.errorTags.some((x) => x === k)}
              value={k}
            />
            {v}
          </label>
        ))}
      </div>
      <label>
        添加图片
        <input type="file" name="images" accept="image/*" multiple />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="tools">
        <button className="primary" disabled={busy}>
          保存错题
        </button>
        <button type="button" disabled={busy} onClick={() => done(false)}>
          取消
        </button>
      </div>
    </form>
  )
}
function Card({
  row: r,
  date,
  fail,
  edit,
}: Pick<StudyProps, 'date' | 'fail'> & { row: Wrong; edit: () => void }) {
  const [open, toggle] = useState(false)
  const [picked, setPicked] = useState('')
  const { names } = usePlan()
  const split = splitInteractiveChoices(r.promptText)
  return (
    <article className="exercise" id={'wrong-' + r.id} tabIndex={-1}>
      <strong style={{ color: 'var(--' + r.subject + ')' }}>
        {names[r.subject]}　{r.chapter}
      </strong>
      <div>
        <small>
          {r.weekNumber && '第 ' + r.weekNumber + ' 周 · '}
          {r.errorTags.map((k) => tags[k]).join(' / ')}　{ratings[r.mastery]}{' '}
          {r.mastery !== 'mastered' && ' · 下次 ' + r.nextReviewDate}
        </small>
      </div>
      <h4>{split.stem}</h4>
      {split.options.length > 0 && (
        <div className="tools">
          {split.options.map((opt) => (
            <button
              key={opt}
              type="button"
              aria-pressed={picked === opt}
              onClick={() => {
                setPicked(opt)
                toggle(true)
              }}
            >
              {opt}
            </button>
          ))}
        </div>
      )}
      {r.mediaIds.map((id) => (
        <Picture key={id} id={id} />
      ))}
      {open && (
        <div className="solution">
          <Ink text={r.answerText} points={r.scoringPoints} />
          <p>{r.bookPageRef}</p>
        </div>
      )}
      <div className="tools">
        <button onClick={() => toggle(!open)}>
          {open ? '遮住解析' : '查看解析'}
        </button>
        <button
          onClick={() => recordWrongReview(db, r.id, date, true).catch(fail)}
        >
          复测通过
        </button>
        <button
          onClick={() => recordWrongReview(db, r.id, date, false).catch(fail)}
        >
          仍未掌握（D+2 再测）
        </button>
        <button
          aria-pressed={r.pinnedForNextWeek}
          onClick={() =>
            changeWrong(db, r.id, (x) => {
              x.pinnedForNextWeek = !x.pinnedForNextWeek
            }).catch(fail)
          }
        >
          {r.pinnedForNextWeek ? '取消置顶' : '置顶至下周顽固错题'}
        </button>
        <button onClick={edit}>编辑</button>
        <button
          onClick={() => {
            if (confirm('删除此错题与复测记录？')) deleteWrong(r.id).catch(fail)
          }}
        >
          删除
        </button>
      </div>
      {r.reviewHistory.length > 0 && (
        <details>
          <summary>复测记录 · {r.reviewHistory.length}</summary>
          {r.reviewHistory.map((h, i) => (
            <div key={i}>
              {h.date}　{h.passed ? '通过' : '未通过'}
            </div>
          ))}
        </details>
      )}
    </article>
  )
}
export function WrongPool({
  wrong: allWrong,
  date,
  fail,
  initial,
  target,
}: StudyProps & { initial: number; target: string }) {
  const { enabled, names, week } = usePlan(),
    wrong = allWrong.filter((r) => enabled.includes(r.subject))
  const [tab, show] = useState(initial),
    [subject, filter] = useState(''),
    [tag, reason] = useState(''),
    [rating, rate] = useState(''),
    [query, search] = useState(''),
    [draft, edit] = useState<Wrong>()
  const pinned = pinnedNextWeekList(wrong),
    groups = [
      dueReviewQueue(wrong, date),
      sundayRetestQueue(wrong, date),
      pinned,
      wrong,
    ]
  const rows = groups[tab].filter(
    (r) =>
      (!subject || subject === r.subject) &&
      (!rating || r.mastery === rating) &&
      (!tag || r.errorTags.some((x) => x === tag)) &&
      matchWrong(r, query, names),
  )
  useEffect(() => {
    if (target) document.getElementById('wrong-' + target)?.focus()
  }, [target])
  return (
    <>
      <main>
        <div className="imprint">复测日　/　{date}</div>
        <h2>错题与卡点</h2>
        <div className="tools">
          {queues.map((x, i) => (
            <button key={x} aria-pressed={tab === i} onClick={() => show(i)}>
              {x} · {groups[i].length}
            </button>
          ))}
        </div>
        <div className="tools">
          <select
            aria-label="错题科目"
            value={subject}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">全部科目</option>
            <Options />
          </select>
          <select
            aria-label="错因"
            value={tag}
            onChange={(e) => reason(e.target.value)}
          >
            <option value="">全部错因</option>
            <Options items={tags} />
          </select>
          <select
            aria-label="掌握度"
            value={rating}
            onChange={(e) => rate(e.target.value)}
          >
            <option value="">全部掌握度</option>
            <Options items={ratings} />
          </select>
          <input
            type="search"
            aria-label="搜索错题"
            placeholder="搜索错题"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <button
            className="primary"
            onClick={() =>
              edit({
                ...blankWrong(
                  date,
                  (subject as Wrong['subject']) || enabled[0],
                ),
                weekNumber: week,
              })
            }
          >
            新建错题
          </button>
        </div>
        {pinned.length > 2 && (
          <p className="red">
            已置顶 {pinned.length} 题，建议下周先聚焦最关键的 2 题。
          </p>
        )}
        {draft && (
          <Editor
            key={draft.id}
            row={draft}
            editing={wrong.some((r) => r.id === draft.id)}
            done={(saved) => {
              edit(undefined)
              if (saved) {
                filter('')
                reason('')
                rate('')
                search('')
                show(3)
              }
            }}
          />
        )}
        {!rows.length && <p>当前清单暂无匹配题目。</p>}
        {rows.map((r) => (
          <Card
            key={tab + r.id}
            row={r}
            date={date}
            fail={fail}
            edit={() => {
              edit(r)
              window.scrollTo(0, 0)
            }}
          />
        ))}
      </main>
      <aside>
        <h3>闭卷回测</h3>
        <p>
          以今日作战台选定的日期为准。首次收录或复测未过，隔两天再测。未掌握的题通过一次后，隔四天再测，通过后标记已掌握。
        </p>
        <p>
          周日回看本周新增及仍需复习的题。下周置顶持续保留，完成后可手动取消。
        </p>
        <h3>下周置顶 · {pinned.length}</h3>
        {pinned.map((r) => (
          <p key={r.id}>{r.promptText}</p>
        ))}
        <PaperToolsSection date={date} fail={fail} />
      </aside>
    </>
  )
}
