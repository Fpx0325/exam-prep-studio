const word = /[a-z0-9]+(?:[-'’‑][a-z0-9]+)*/gi
export const countWords = (text: string) => text.match(word)?.length ?? 0
export const threshold = (type: string) =>
  type === 'ielts_task1' ? 150 : type === 'ielts_task2' ? 250 : 0
const tokens = (text: string) =>
  text.match(new RegExp(word.source + '|\\s+|.', 'giu')) ?? []
type Edit = { kind: 'equal' | 'del' | 'ins'; text: string }
export function diffWords(original: string, revised: string): Edit[] {
  const a = tokens(original),
    b = tokens(revised),
    out: Edit[] = []
  function emit(kind: Edit['kind'], text: string) {
    const last = out.at(-1)
    if (last?.kind === kind) last.text += text
    else out.push({ kind, text })
  }
  // Hirschberg LCS reconstruction keeps only two score rows even for long drafts.
  function lengths(x: string[], y: string[]) {
    let prev = new Uint32Array(y.length + 1),
      next = prev.slice()
    for (const token of x) {
      for (let j = 0; j < y.length; j++)
        next[j + 1] =
          token === y[j] ? prev[j] + 1 : Math.max(next[j], prev[j + 1])
      ;[prev, next] = [next, prev]
    }
    return prev
  }
  function split(x: string[], y: string[]) {
    if (!x.length) {
      y.forEach((t) => emit('ins', t))
      return
    }
    if (!y.length) {
      x.forEach((t) => emit('del', t))
      return
    }
    if (x.length === 1) {
      const i = y.indexOf(x[0])
      if (i < 0) emit('del', x[0])
      y.forEach((t, j) => emit(i === j ? 'equal' : 'ins', t))
      return
    }
    const mid = x.length >> 1,
      left = lengths(x.slice(0, mid), y),
      right = lengths(x.slice(mid).reverse(), y.slice().reverse())
    let best = -1,
      k = 0
    for (let i = 0; i <= y.length; i++) {
      const score = left[i] + right[y.length - i]
      if (score > best) {
        best = score
        k = i
      }
    }
    split(x.slice(0, mid), y.slice(0, k))
    split(x.slice(mid), y.slice(k))
  }
  split(a, b)
  return out
}
