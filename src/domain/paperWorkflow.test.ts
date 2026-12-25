import { describe, expect, it } from 'vitest'
import {
  buildStudyHeatmap,
  buildZeroKeyVisionPrompt,
  isValidIsbn10,
  isValidIsbn13,
  isbn10To13,
  parseInteractiveCardJson,
  parseTocLines,
  resolveRuntimeEndpoint,
  splitInteractiveChoices,
} from './paperWorkflow'
import { emptyMinutes } from './rescheduleEngine'
import type { Log } from './stallDetector'

describe('V2-Batch 4 paperWorkflow (ISBN, photo-to-interactive card, heatmap)', () => {
  it('validates ISBN-10/13 checksums and converts ISBN-10 to ISBN-13', () => {
    expect(isValidIsbn13('978-7-111-40701-0')).toBe(true)
    expect(isValidIsbn13('978-7-111-40701-9')).toBe(false)
    expect(isValidIsbn10('0-306-40615-2')).toBe(true)
    expect(isbn10To13('0-306-40615-2')).toBe('9780306406157')
    expect(parseTocLines('- 第一章 极限\n- 第二章 导数\n- 第一章 极限')).toEqual([
      '第一章 极限',
      '第二章 导数',
    ])
  })

  it('parses fenced AI Vision JSON into interactive card and splits clickable options', () => {
    const raw = [
      '```json',
      JSON.stringify({
        subject: 'cs408',
        chapter: 'Cache 映射',
        questionType: 'single_choice',
        promptText: '某直接映射 Cache 块长为 64B，则块内偏移占几位？',
        options: ['A. 4', 'B. 5', 'C. 6', 'D. 7'],
        correctOption: 'C',
        modelAnswer: '因为 $64 = 2^6$，所以块内地址占 ==6 位==。',
        formulaHints: 'offset = log2(blockSize)',
        bookPageRef: 'P88',
      }),
      '```',
    ].join('\n')
    const card = parseInteractiveCardJson(raw)
    expect(card.subject).toBe('cs408')
    expect(card.options.length).toBe(4)
    expect(card.scoringPoints).toEqual(['6 位'])
    expect(buildZeroKeyVisionPrompt('计算机 408')).toContain('JSON')
    const split = splitInteractiveChoices(
      [card.promptText, ...card.options].join('\n'),
    )
    expect(split.options.length).toBe(4)
    expect(resolveRuntimeEndpoint('open.bigmodel.cn/v1')).toBe(
      ['https', 'open.bigmodel.cn/v1'].join('://'),
    )
  })

  it('builds 84-day check-in heatmap with accurate intensity levels', () => {
    const mk = (date: string, mins: number): Log => ({
      date,
      isFallbackMode: false,
      actualMinutes: emptyMinutes(mins, 0, 0, 0, 0),
      completedSubjects: {
        math: mins > 0,
        cs408: false,
        lang: false,
        eng1: false,
        politics: false,
      },
      dailyNote: '',
      updatedAt: `${date}T00:00:00.000Z`,
    })
    const hm = buildStudyHeatmap(
      {
        '2027-03-11': mk('2027-03-11', 30),
        '2027-03-12': mk('2027-03-12', 180),
        '2027-03-13': mk('2027-03-13', 300),
      },
      '2027-03-13',
      84,
    )
    expect(hm.cells.length).toBe(84)
    expect(hm.activeDays).toBe(3)
    expect(hm.totalHours).toBe(8.5)
    expect(hm.cells[81].level).toBe(1)
    expect(hm.cells[82].level).toBe(3)
    expect(hm.cells[83].level).toBe(4)
  })
})
