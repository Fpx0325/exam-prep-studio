import { it, expect } from 'vitest'
import { grade, segments, parsePack, toMarkdown, template } from './packParser'
import { studyPacks } from '@edition'
it('大小写、全角、空序及备选答案', () => {
  expect(grade(' Ａ ； ２ ', ['a;2'])).toBe(true)
  expect(grade('2;a', ['a;2'])).toBe(false)
  expect(grade('A', ['a', 'b'])).toBe(true)
  expect(grade('错误', ['正确'])).toBe(false)
  expect(grade('  ', [''])).toBe(false)
})
it('高亮保持纯文本与未配对标记', () => {
  expect(segments('x==<img>==y==')).toEqual([
    { text: 'x', red: false },
    { text: '<img>', red: true },
    { text: 'y==', red: false },
  ])
})
it('两种空模板、非法结构和重复题号', () => {
  for (const format of ['md', 'json'] as const)
    expect(parsePack(template(format), format).questions).toHaveLength(0)
  expect(() => parsePack('{}', 'json')).toThrow()
  expect(() => parsePack('## 无标题', 'md')).toThrow()
  const p = studyPacks[0]
  expect(() =>
    parsePack(
      JSON.stringify({ ...p, questions: [...p.questions, ...p.questions] }),
      'json',
    ),
  ).toThrow()
})
it('结构化 Markdown 与代码、多行解析可往返', () => {
  for (const p of studyPacks) {
    const copy = parsePack(toMarkdown(p), 'md')
    expect(copy).toMatchObject({
      title: p.title,
      subject: p.subject,
      roadmap: p.roadmap,
      quickRecall: p.quickRecall,
      cheatSheet: p.cheatSheet,
      questions: p.questions,
      isBuiltIn: false,
    })
  }
  expect(
    parsePack('# 手册\n## 分类题库\n- 填空 | 两空 | A;B | ==答案== | P3', 'md')
      .questions[0].scoringPoints,
  ).toEqual(['答案'])
})
it('等式得分点与普通 C 比较表达式', () => {
  expect(segments('==x=2==')).toEqual([{ text: 'x=2', red: true }])
  expect(segments('if (i == 0)')).toEqual([{ text: 'if (i == 0)', red: false }])
})
