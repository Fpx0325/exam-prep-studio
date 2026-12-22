import { it, expect } from 'vitest'
import { countWords, threshold, diffWords } from './writingDiff'
it('counts compounds, contractions and numbers', () => {
  expect(countWords("  Don't, well-known… it’s 42! ")).toBe(4)
  expect(countWords(" - … ' ")).toBe(0)
})
it('checks both thresholds', () => {
  expect(threshold('ielts_task1')).toBe(150)
  expect(threshold('ielts_task2')).toBe(250)
  expect(threshold('cet6')).toBe(0)
})
it('preserves whitespace, repeated words and literal markup', () => {
  const a = 'A A\n<script>!',
    b = 'A B\n<script>!'
  const d = diffWords(a, b)
  expect(
    d
      .filter((x) => x.kind !== 'ins')
      .map((x) => x.text)
      .join(''),
  ).toBe(a)
  expect(
    d
      .filter((x) => x.kind !== 'del')
      .map((x) => x.text)
      .join(''),
  ).toBe(b)
  expect(d.filter((x) => x.kind !== 'equal').map((x) => x.text)).toEqual([
    'A',
    'B',
  ])
  expect(diffWords('', '')).toEqual([])
})
