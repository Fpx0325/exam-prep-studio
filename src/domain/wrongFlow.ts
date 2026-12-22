import type { StudyDB } from '../storage/db'
import {
  entitySchemas,
  type Entities,
  type StudyPack,
  type StudyQuestion,
} from '../types/schema'
import { weekday, weekIndex, profileFor } from './scheduleEngine'
export type Wrong = Entities['wrongItems']
export type Rating = Wrong['mastery']
export const shift = (date: string, n: number) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
export const dueReviewQueue = (rows: Wrong[], date: string) =>
  rows
    .filter((r) => r.mastery !== 'mastered' && r.nextReviewDate <= date)
    .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate))
export const pinnedNextWeekList = (rows: Wrong[]) =>
  rows.filter((r) => r.pinnedForNextWeek)
export function sundayRetestQueue(rows: Wrong[], date: string) {
  const monday = shift(date, 1 - weekday(date)),
    sunday = shift(monday, 6)
  return rows.filter((r) => {
    const day = r.createdAt.slice(0, 10)
    return day <= sunday && (day >= monday || r.mastery !== 'mastered')
  })
}
export function blankWrong(date: string, subject: Wrong['subject']): Wrong {
  return {
    id: crypto.randomUUID(),
    subject,
    weekNumber: weekIndex(date),
    chapter: '',
    sourceType: 'manual',
    promptText: '',
    answerText: '',
    scoringPoints: [],
    errorTags: [],
    mastery: 'unmastered',
    nextReviewDate: shift(date, 2),
    pinnedForNextWeek: false,
    mediaIds: [],
    reviewHistory: [],
    createdAt: date + 'T00:00:00+08:00',
    updatedAt: new Date().toISOString(),
  }
}
export function upsertWrongFromStudy(
  db: StudyDB,
  pack: StudyPack,
  q: StudyQuestion,
  date: string,
  mastery: Rating,
) {
  const t = db.records('wrongItems')
  return db.transaction('rw', t, db.config, async () => {
    const profile = profileFor(await db.settings())
    const old = await t.filter((r) => r.sourceQuestionId === q.id).first()
    if (!old && mastery === 'mastered') return
    const row = old ?? {
      ...blankWrong(date, pack.subject),
      weekNumber: weekIndex(
        date,
        profile.mode === 'custom' ? profile.startDate : undefined,
      ),
      sourceType: 'study_hub',
      sourceQuestionId: q.id,
      chapter: pack.title,
      promptText: [q.promptText, ...q.options].join('\n'),
      answerText: [
        q.acceptedAnswers.join(' / '),
        q.modelAnswer,
        q.complexityHint,
      ]
        .filter(Boolean)
        .join('\n'),
      scoringPoints: q.scoringPoints,
      bookPageRef: q.pageRef,
    }
    await t.put(
      entitySchemas.wrongItems.parse({
        ...row,
        mastery,
        nextReviewDate: shift(date, 2),
        updatedAt: new Date().toISOString(),
      }),
    )
  })
}
export function changeWrong(db: StudyDB, id: string, edit: (r: Wrong) => void) {
  const t = db.records('wrongItems')
  return db.transaction('rw', t, async () => {
    const r = await t.get(id)
    if (!r) throw Error('错题已删除')
    edit(r)
    r.updatedAt = new Date().toISOString()
    await t.put(entitySchemas.wrongItems.parse(r))
    return r
  })
}
export function recordWrongReview(
  db: StudyDB,
  id: string,
  date: string,
  passed: boolean,
) {
  return changeWrong(db, id, (r) => {
    r.reviewHistory.push({ date, passed })
    r.mastery = !passed
      ? 'unmastered'
      : r.mastery === 'unmastered'
        ? 'reviewing'
        : 'mastered'
    r.nextReviewDate = shift(date, passed ? 4 : 2)
  })
}
type Answer = Partial<
  Pick<
    Entities['studyAttempts'],
    'userAnswer' | 'isCorrect' | 'selfRating' | 'codeRewriteSteps'
  >
>
export function attempt(
  db: StudyDB,
  p: StudyPack,
  q: StudyQuestion,
  date: string,
  answer: Answer,
  step?: number,
) {
  const t = db.records('studyAttempts')
  return db.transaction(
    'rw',
    t,
    db.config,
    db.records('wrongItems'),
    async () => {
      const previous = await t
        .filter((a) => a.packId === p.id && a.questionId === q.id)
        .sortBy('attemptedAt')
      const old = previous.at(-1),
        now = new Date().toISOString()
      const a = entitySchemas.studyAttempts.parse({
        id: crypto.randomUUID(),
        userAnswer: '',
        ...old,
        ...answer,
        packId: p.id,
        questionId: q.id,
        attemptedAt: now,
        updatedAt: now,
      })
      if (step !== undefined) {
        const steps = (a.codeRewriteSteps ??= [false, false, false, false])
        steps[step] = !steps[step]
      }
      await t.put(entitySchemas.studyAttempts.parse(a))
      if (answer.selfRating || answer.isCorrect === false)
        await upsertWrongFromStudy(
          db,
          p,
          q,
          date,
          answer.selfRating ?? 'unmastered',
        )
    },
  )
}
