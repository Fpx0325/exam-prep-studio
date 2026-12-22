import { segments } from './domain/packParser'
import type { Wrong } from './domain/wrongFlow'
import { usePlan } from './common'
export const ratings = {
  unmastered: '未掌握',
  reviewing: '需巩固',
  mastered: '已掌握',
}
export function Ink({
  text,
  points = [],
}: {
  text: string
  points?: string[]
}) {
  return (
    <span className="ink">
      {segments(text).map(({ red, text }, i) =>
        red ? (
          <strong className="red" key={i}>
            {text}
          </strong>
        ) : (
          text
        ),
      )}
      {points
        .filter((x) => !text.includes('==' + x + '=='))
        .map((x, i) => (
          <strong className="red" key={'point' + i}>
            　{x}
          </strong>
        ))}
    </span>
  )
}
export function Options({ items }: { items?: Record<string, string> }) {
  const { names, enabled } = usePlan(),
    choices = Object.fromEntries(enabled.map((k) => [k, names[k]]))
  return (
    <>
      {Object.entries(items ?? choices).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </>
  )
}
export function matches(query: string, ...fields: unknown[]) {
  return fields
    .flat(Infinity)
    .join(' ')
    .normalize('NFKC')
    .toLowerCase()
    .includes(query.trim().normalize('NFKC').toLowerCase())
}
export const matchWrong = (
  w: Wrong,
  s: string,
  names: Record<Wrong['subject'], string>,
) =>
  matches(
    s,
    w.chapter,
    w.promptText,
    w.answerText,
    w.bookPageRef,
    w.scoringPoints,
    names[w.subject],
  )
export type StudyProps = {
  date: string
  wrong: Wrong[]
  fail: (e: unknown) => void
}
