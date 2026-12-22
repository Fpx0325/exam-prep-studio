import { useState } from 'react'
import { attempt, type Rating } from './domain/wrongFlow'
import { grade, kinds } from './domain/packParser'
import { db } from './storage/db'
import { Ink, ratings, type StudyProps } from './StudyText'
import type { Entities, StudyQuestion, StudyPack } from './types/schema'
type Answer = Entities['studyAttempts']
export function Solution({ q }: { q: StudyQuestion }) {
  return (
    <div className="solution" data-kind={q.type}>
      {q.acceptedAnswers.length > 0 && (
        <div>答案　{q.acceptedAnswers.join(' / ')}</div>
      )}
      <Ink text={q.modelAnswer} points={q.scoringPoints} />
      {q.complexityHint && <p>{q.complexityHint}</p>}
      <div>
        <small>{q.pageRef}</small>
      </div>
    </div>
  )
}
export function Question({
  p,
  q,
  a: previous,
  date,
  fail,
  i,
  open,
  toggle,
  retrying,
}: Pick<StudyProps, 'date' | 'fail'> & {
  p: StudyPack
  q: StudyQuestion
  a?: Answer
  i: number
  open: boolean
  retrying: boolean
  toggle: () => void
}) {
  const [draft, edit] = useState<string>()
  const [started, start] = useState(!retrying)
  const a = started ? previous : undefined
  const subjective = q.type === 'subjective' || q.type === 'code_rewrite'
  function submit(value: string) {
    if (!value.trim()) return
    start(true)
    attempt(db, p, q, date, {
      userAnswer: value,
      isCorrect: grade(value, q.acceptedAnswers),
    }).catch(fail)
  }
  return (
    <article id={'exercise-' + i} className="exercise" tabIndex={-1}>
      <small>
        第 {i + 1} 题　/　{kinds[q.type]}
      </small>
      <h4>{q.promptText}</h4>
      {!subjective &&
        (q.type === 'fill_blank' ? (
          <form
            className="tools"
            onSubmit={(e) => {
              e.preventDefault()
              submit(draft ?? a?.userAnswer ?? '')
            }}
          >
            <input
              aria-label={'第 ' + (i + 1) + ' 题填空'}
              placeholder="多空以分号分隔"
              value={draft ?? a?.userAnswer ?? ''}
              onChange={(e) => edit(e.target.value)}
            />
            <button>提交</button>
          </form>
        ) : (
          <div className="tools">
            {q.options.map((x, j) => (
              <button
                key={j}
                aria-pressed={a?.userAnswer === x}
                onClick={() => submit(x)}
              >
                {x}
              </button>
            ))}
          </div>
        ))}
      {a?.isCorrect !== undefined && (
        <p role="status" className={a.isCorrect ? '' : 'red'}>
          {a.isCorrect ? '回答正确' : '回答有误，已收入错题池'} · {a.userAnswer}
        </p>
      )}
      {q.type === 'code_rewrite' && (
        <div className="tools">
          {['独立手写', '手推边界', '次日关提示复写', '口述复杂度'].map(
            (x, j) => (
              <label key={x}>
                <input
                  type="checkbox"
                  checked={previous?.codeRewriteSteps?.[j] ?? false}
                  onChange={() => attempt(db, p, q, date, {}, j).catch(fail)}
                />
                {x}
              </label>
            ),
          )}
        </div>
      )}
      <div className="tools">
        <button aria-expanded={open} onClick={toggle}>
          {open ? '遮住答案' : '查看答案'}
        </button>
        {subjective &&
          (Object.keys(ratings) as Rating[]).map((r) => (
            <button
              key={r}
              aria-pressed={a?.selfRating === r}
              onClick={() => {
                start(true)
                attempt(db, p, q, date, { selfRating: r }).catch(fail)
              }}
            >
              {ratings[r]}
            </button>
          ))}
      </div>
      {open && <Solution q={q} />}
    </article>
  )
}
