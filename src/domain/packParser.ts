import {
  entitySchemas,
  type StudyPack,
  type StudyQuestion,
} from '../types/schema'
export type Format = 'json' | 'md'
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .split(';')
    .map((x) => x.trim())
    .join(';')
export function grade(value: string, answers: string[]) {
  const v = normalize(value)
  return v.split(';').every(Boolean) && answers.some((a) => normalize(a) === v)
}
export function segments(s: string) {
  return s
    .split(/==(.+?)==/g)
    .map((text, i) => ({ text, red: i % 2 === 1 }))
    .filter((x) => x.text)
}
export const points = (s: string) =>
  segments(s)
    .filter((x) => x.red)
    .map((x) => x.text)
export const kinds = {
  single_choice: '单选',
  true_false: '判断',
  fill_blank: '填空',
  subjective: '主观',
  code_rewrite: '代码',
}
const sections = ['复习路线', '易错对照', '分类题库', '考前速记']
const fields = ['roadmap', 'cheatSheet', 'questions', 'quickRecall'] as const
export function emptyPack(): StudyPack {
  return {
    id: crypto.randomUUID(),
    title: '我的复习手册',
    subject: 'math',
    version: '1.0.0',
    updatedAt: new Date().toISOString(),
    isBuiltIn: false,
    roadmap: [],
    cheatSheet: [],
    questions: [],
    quickRecall: [],
  }
}
export function toMarkdown(p: StudyPack) {
  return [
    '# ' + p.title,
    '科目：' + p.subject,
    ...fields.flatMap((k, i) => [
      '',
      '## ' + sections[i],
      ...p[k].map((x) => '- ' + JSON.stringify(x)),
    ]),
  ].join('\n')
}
export function template(
  format: Format,
  subject: StudyPack['subject'] = 'math',
  choices = 'math / cs408 / lang / eng1 / politics',
) {
  const pack = { ...emptyPack(), subject }
  return format === 'json'
    ? JSON.stringify(pack, null, 2)
    : toMarkdown(pack) +
        '\n' +
        [
          '科目可选 ' + choices + '。按小节逐行录入，去掉示例外的注释符。',
          '- 步骤 | 说明 | 页码',
          '- 考点 | 串讲 | 易错点',
          '- 填空 | 题干 | A;B | ==解析== | 页码',
          '- 单选 | 题干 | 甲 | 解析 | 页码 | 甲;乙',
          '- 判断 | 题干 | 正确 | 解析 | 页码',
          '- 主观 | 题干 | | ==要点== | 页码',
          '- 代码 | 题干 | | 答案 | 页码 | | 复杂度',
          '- 术语 | 提示 | 页码',
        ]
          .map((s) => '<!-- ' + s + ' -->')
          .join('\n')
}
function markdown(source: string) {
  const p = emptyPack()
  let section = -1,
    title = false
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^<!--.*-->$/.test(line)) continue
    if (line.startsWith('# ')) {
      p.title = line.slice(2).trim()
      title = true
      continue
    }
    if (/^科目[:：]/.test(line)) {
      p.subject = line.slice(3).trim() as StudyPack['subject']
      continue
    }
    if (line.startsWith('## ')) {
      section = sections.indexOf(line.slice(3).trim())
      if (section < 0) throw Error('未知小节 ' + line)
      continue
    }
    if (section < 0) throw Error('请按模板添加二级标题')
    const body = line.replace(/^[-*]\s+/, '')
    if (body.startsWith('{')) {
      p[fields[section]].push(JSON.parse(body))
      continue
    }
    const [a, b = '', c = '', d = '', e = '', f = '', g = ''] = body
      .split('|')
      .map((x) => x.trim())
    if (section === 0) p.roadmap.push({ step: a, detail: b, pageRef: c })
    if (section === 1)
      p.cheatSheet.push({ title: a, markdown: b, traps: c ? [c] : [] })
    if (section === 3) p.quickRecall.push({ term: a, cue: b, pageRef: c })
    if (section === 2) {
      const type = (Object.keys(kinds) as StudyQuestion['type'][]).find(
        (k) => kinds[k] === a || k === a,
      )
      if (!type) throw Error('未知题型 ' + a)
      p.questions.push({
        id: crypto.randomUUID(),
        type,
        promptText: b,
        acceptedAnswers: c ? [c] : [],
        modelAnswer: d,
        scoringPoints: points(d),
        pageRef: e,
        options:
          type === 'true_false'
            ? ['正确', '错误']
            : f
              ? f.split(/[;；]/).map((x) => x.trim())
              : [],
        complexityHint: g,
      })
    }
  }
  if (!title || section < 0) throw Error('缺少标题或小节')
  return p
}
export function parsePack(source: string, format: Format) {
  const p = entitySchemas.studyPacks.parse(
    format === 'json' ? JSON.parse(source.trim()) : markdown(source),
  )
  if (
    !p.title.trim() ||
    new Set(p.questions.map((q) => q.id)).size !== p.questions.length
  )
    throw Error('标题不能为空，题号不能重复')
  for (const q of p.questions) {
    if (!q.promptText.trim()) throw Error('题干不能为空')
    if (q.type === 'true_false' && !q.options.length)
      q.options = ['正确', '错误']
    if (q.type !== 'subjective' && q.type !== 'code_rewrite') {
      if (
        !q.acceptedAnswers.some((x) => x.trim()) ||
        (q.type !== 'fill_blank' && q.options.length < 2)
      )
        throw Error('请补齐客观题答案与选项')
    }
  }
  return { ...p, isBuiltIn: false }
}
