import { usePlan } from './common'
import { useEffect, useRef, useState } from 'react'
import { db, sha256 } from './storage/db'
import { reclaim } from './storage/pictures'
import { useMediaURL } from './WrongPool'
import { entitySchemas as schemas, type Entities } from './types/schema'
import { countWords, diffWords, threshold } from './domain/writingDiff'
import { pad, type Model } from './common'
type Take = Entities['speakingRecordings']
type Draft = Entities['writingDrafts']
type Fail = Model['fail']
const takes = db.records('speakingRecordings'),
  drafts = db.records('writingDrafts')
const clock = (n: number) =>
  pad(Math.floor(n / 60)) + ':' + pad(Math.floor(n % 60))
const now = () => new Date().toISOString()
async function saveTake(
  blob: Blob,
  topicTitle: string,
  part: Take['part'],
  durationSec: number,
) {
  if (!blob.size || !topicTitle.trim()) throw Error('请填写话题并提供有效录音')
  const mediaId = crypto.randomUUID(),
    hash = await sha256(await blob.arrayBuffer())
  const ext = blob.type.split(/[;/]/)[1]?.replace(/\W/g, '') || 'webm'
  await db.transaction(
    'rw',
    takes,
    db.records('mediaManifest'),
    db.blobs,
    async () => {
      const group = await takes
        .filter((x) => x.topicTitle === topicTitle && x.part === part)
        .toArray()
      const takeNumber = 1 + Math.max(0, ...group.map((x) => x.takeNumber))
      await db.saveMedia(
        {
          mediaId,
          kind: 'audio',
          mimeType: blob.type || 'audio/webm',
          sha256: hash,
          byteLength: blob.size,
          relativePath: 'media/' + mediaId + '.' + ext,
          updatedAt: now(),
        },
        blob,
      )
      await takes.add(
        schemas.speakingRecordings.parse({
          id: crypto.randomUUID(),
          topicTitle,
          part,
          takeNumber,
          mediaId,
          durationSec,
          timestampNotes: [],
          createdAt: now(),
          updatedAt: now(),
        }),
      )
    },
  )
}
async function upload(file: File, title: string, part: Take['part']) {
  const url = URL.createObjectURL(file)
  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const player = new Audio()
      player.onloadedmetadata = () =>
        resolve(Number.isFinite(player.duration) ? player.duration : 0)
      player.onerror = () => reject(Error('无法解码，请选择可播放的音频'))
      player.src = url
    })
    await saveTake(file, title, part, duration)
  } finally {
    URL.revokeObjectURL(url)
  }
}
function Player({ row, fail }: { row: Take; fail: Fail }) {
  const src = useMediaURL(row.mediaId),
    ref = useRef<HTMLAudioElement>(null)
  const [speed, set] = useState(1)
  const [sec, mark] = useState(0),
    [note, write] = useState('')
  function notes(fn: (list: Take['timestampNotes']) => Take['timestampNotes']) {
    return db.transaction('rw', takes, async () => {
      const current = await takes.get(row.id)
      if (current)
        await takes.put(
          schemas.speakingRecordings.parse({
            ...current,
            timestampNotes: fn(current.timestampNotes),
            updatedAt: now(),
          }),
        )
    })
  }
  return (
    <article>
      <div className="line">
        <strong>
          v{row.takeNumber}　{clock(row.durationSec)}
        </strong>
        <button
          onClick={() =>
            confirm('删除这版录音及笔记？') &&
            db
              .transaction('rw', db.tables, async () => {
                await takes.delete(row.id)
                await reclaim([row.mediaId])
              })
              .catch(fail)
          }
        >
          删除录音
        </button>
      </div>
      {src ? (
        <audio controls ref={ref} src={src} />
      ) : (
        <small>未载入音频，可恢复完整 ZIP</small>
      )}
      <div className="tools">
        {[0.75, 1, 1.25].map((v) => (
          <button
            key={v}
            aria-pressed={speed === v}
            onClick={() => {
              if (ref.current) ref.current.playbackRate = v
              set(v)
            }}
          >
            {v === 1 ? '1.0' : v}x
          </button>
        ))}
      </div>
      <form
        className="tools"
        onSubmit={(e) => {
          e.preventDefault()
          notes((list) => [...list, { sec, note }])
            .then(() => write(''))
            .catch(fail)
        }}
      >
        <button
          type="button"
          onClick={() => mark(Math.floor(ref.current?.currentTime ?? 0))}
        >
          取当前秒数
        </button>
        <input
          aria-label="卡顿秒数"
          required
          type="number"
          min="0"
          value={sec}
          onChange={(e) => mark(+e.target.value)}
        />
        <input
          required
          aria-label="卡顿备注"
          placeholder="卡顿原因"
          value={note}
          onChange={(e) => write(e.target.value)}
        />
        <button>添加笔记</button>
      </form>
      {row.timestampNotes.map((x, i) => (
        <div key={i}>
          <button
            className="red"
            onClick={() => {
              if (ref.current) ref.current.currentTime = x.sec
            }}
          >
            {clock(x.sec)}
          </button>
          {x.note}{' '}
          <button
            onClick={() =>
              notes((list) => list.filter((_, j) => i !== j)).catch(fail)
            }
          >
            删除笔记
          </button>
        </div>
      ))}
    </article>
  )
}
function Speaking({ rows, fail }: { rows: Take[]; fail: Fail }) {
  const [title, name] = useState(rows[0]?.topicTitle ?? ''),
    [part, choose] = useState<Take['part']>(rows[0]?.part ?? 'part2')
  const [ready, enable] = useState(false)
  const [active, record] = useState(false),
    [error, warn] = useState('')
  const mic = useRef<MediaRecorder | null>(null),
    mounted = useRef(true)
  useEffect(
    () => () => {
      mounted.current = false
      mic.current?.stream.getTracks().forEach((t) => t.stop())
    },
    [],
  )
  const [start, run] = useState(0),
    [elapsed, tick] = useState(0)
  useEffect(() => {
    if (!start) return
    const id = setInterval(() => {
      const n = Math.floor((Date.now() - start) / 1000)
      tick(n)
      if (n >= 180) run(0)
    }, 250)
    return () => clearInterval(id)
  }, [start])
  async function capture() {
    warn('')
    mic.current = null
    record(true)
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mounted.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const mimeType = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
      ].find((t) => MediaRecorder.isTypeSupported(t))
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      )
      mic.current = recorder
      const chunks: Blob[] = [],
        began = Date.now()
      recorder.ondataavailable = (e) => chunks.push(e.data)
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((t) => t.stop())
        enable(false)
        record(false)
        saveTake(
          new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type }),
          title.trim(),
          part,
          Math.round((Date.now() - began) / 1000),
        ).catch(fail)
      }
      recorder.start()
      enable(true)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      enable(false)
      record(false)
      warn('麦克风不可用，请检查权限或上传本地录音。')
    }
  }
  const groups = [
    ...new Map(
      rows.map((x) => [JSON.stringify([x.part, x.topicTitle]), x]),
    ).values(),
  ]
  return (
    <main className="folio">
      <div className="imprint">06　/　IELTS SPEAKING</div>
      <h2>口语双录对比</h2>
      <div className="tools">
        <select
          disabled={active}
          aria-label="口语部分"
          value={part}
          onChange={(e) => choose(e.target.value as Take['part'])}
        >
          {[1, 2, 3].map((n) => (
            <option key={n} value={'part' + n}>
              Part {n}
            </option>
          ))}
        </select>
        <input
          disabled={active}
          aria-label="话题"
          placeholder="输入话题，开始第一版"
          value={title}
          onChange={(e) => name(e.target.value)}
        />
        <button
          className="primary"
          disabled={!title.trim() || (active && !ready)}
          onClick={() => (active ? mic.current?.stop() : capture())}
        >
          {active ? (ready ? '停止并保存' : '等待麦克风') : '开始录音'}
        </button>
      </div>
      <label>
        上传本地音频{' '}
        <input
          disabled={!title.trim() || active}
          type="file"
          accept="audio/*"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f)
              upload(f, title.trim(), part).catch((err) => warn(String(err)))
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {part === 'part2' && (
        <div className="tools">
          <button
            onClick={() => {
              tick(0)
              run(start ? 0 : Date.now())
            }}
          >
            {start ? '重置节奏' : 'Part 2 计时'}
          </button>
          <b>
            {elapsed >= 180
              ? '口述结束'
              : elapsed < 60
                ? '准备 ' + clock(60 - elapsed)
                : '口述 ' + clock(180 - elapsed)}
          </b>
          <small>准备 1 分钟，口述 2 分钟</small>
        </div>
      )}
      <h3>话题索引　/　{groups.length}</h3>
      <div className="tools">
        {groups.map((x) => (
          <button
            disabled={active}
            key={x.id}
            aria-pressed={part === x.part && title.trim() === x.topicTitle}
            onClick={() => {
              name(x.topicTitle)
              choose(x.part)
            }}
          >
            {x.part} · {x.topicTitle}
          </button>
        ))}
      </div>
      {!rows.length && (
        <p>同一话题可多次录制。回听时取当前秒数，记下停顿或需要替换的表达。</p>
      )}
      <div className="pairs">
        {rows
          .filter((x) => x.part === part && x.topicTitle === title.trim())
          .sort((a, b) => a.takeNumber - b.takeNumber)
          .map((x) => (
            <Player row={x} key={x.id} fail={fail} />
          ))}
      </div>
    </main>
  )
}
const writingTypes = {
  ielts_task1: '雅思 Task 1',
  ielts_task2: '雅思 Task 2',
  cet6: '六级',
  eng1_small: '英语一小作文',
  eng1_big: '英语一大作文',
}
const blank = (): Draft => ({
  id: crypto.randomUUID(),
  taskType: 'ielts_task2',
  promptTitle: '',
  originalText: '',
  revisedText: '',
  timeSpentSec: 0,
  wordCountOriginal: 0,
  wordCountRevised: 0,
  rubricChecklist: {},
  feedbackNote: '',
  updatedAt: now(),
})
function Writing({ rows, fail }: { rows: Draft[]; fail: Fail }) {
  const { modules, names, custom } = usePlan()
  const types = {
    ...writingTypes,
    ...(custom
      ? { eng1_small: names.eng1 + '短文', eng1_big: names.eng1 + '长文' }
      : {}),
  }
  const [d, set] = useState<Draft>(() => rows[0] ?? blank()),
    [diff, show] = useState(false),
    [status, say] = useState('')
  const [timer, start] = useState({ end: 0, limit: 0 })
  useEffect(() => {
    if (!timer.end) return
    let counted = 0
    const id = setInterval(() => {
      const elapsed =
        timer.limit - Math.max(0, Math.ceil((timer.end - Date.now()) / 1000))
      const delta = elapsed - counted
      counted = elapsed
      if (delta) set((x) => ({ ...x, timeSpentSec: x.timeSpentSec + delta }))
      if (elapsed === timer.limit) start({ end: 0, limit: 0 })
    }, 250)
    return () => clearInterval(id)
  }, [timer])
  function load(x: Draft) {
    set(x)
    start({ end: 0, limit: 0 })
    show(false)
    say('')
  }
  function edit(p: Partial<Draft>) {
    set({ ...d, ...p })
    say('')
  }
  const min = threshold(d.taskType)
  return (
    <aside className="folio">
      <div className="imprint">06　/　WRITING</div>
      <h2>写作机考</h2>
      <div className="tools">
        <button onClick={() => load(blank())}>新建草稿</button>
        <select
          aria-label="已存草稿"
          value={d.id}
          onChange={(e) =>
            load(rows.find((x) => x.id === e.target.value) ?? blank())
          }
        >
          <option value="">选择已存草稿</option>
          {rows.map((x) => (
            <option key={x.id} value={x.id}>
              {types[x.taskType]} · {x.promptTitle}
            </option>
          ))}
        </select>
      </div>
      <div className="tools">
        <select
          aria-label="题型"
          value={d.taskType}
          onChange={(e) =>
            edit({ taskType: e.target.value as Draft['taskType'] })
          }
        >
          {Object.entries(types)
            .filter(([k]) => k !== 'cet6' || modules.cet6)
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>
        <input
          aria-label="作文题目"
          placeholder="作文题目"
          value={d.promptTitle}
          onChange={(e) => edit({ promptTitle: e.target.value })}
        />
      </div>
      <div className="tools">
        {[20, 40, 30].map((n) => (
          <button
            key={n}
            onClick={() =>
              start({ end: Date.now() + n * 60000, limit: n * 60 })
            }
          >
            {n}m
          </button>
        ))}
        {timer.end > 0 && (
          <button onClick={() => start({ end: 0, limit: 0 })}>
            停止{' '}
            {clock(Math.max(0, Math.ceil((timer.end - Date.now()) / 1000)))}
          </button>
        )}
        <b>累计 {clock(d.timeSpentSec)}</b>
      </div>
      {(['originalText', 'revisedText'] as const).map((k, i) => {
        const n = countWords(d[k]),
          label = i ? '精改稿' : '原稿'
        return (
          <label key={k}>
            {label}　<b>{n} 词</b>{' '}
            {min > 0 && (
              <small>
                {n >= min ? '达标' : '未达标'} / {min}
              </small>
            )}
            <textarea
              aria-label={label}
              rows={7}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              value={d[k]}
              onChange={(e) => edit({ [k]: e.target.value })}
            />
          </label>
        )
      })}
      <div className="tools">
        <button aria-pressed={diff} onClick={() => show(!diff)}>
          词级 Diff 对照
        </button>
      </div>
      {diff && (
        <p className="diff">
          {diffWords(d.originalText, d.revisedText).map(({ kind, text }, i) =>
            kind === 'ins' ? (
              <ins key={i}>{text}</ins>
            ) : kind === 'del' ? (
              <del key={i}>{text}</del>
            ) : (
              text
            ),
          )}
        </p>
      )}
      <div className="tools">
        {['TR/TA', 'CC', 'LR', 'GRA'].map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={!!d.rubricChecklist[k]}
              onChange={(e) =>
                edit({
                  rubricChecklist: {
                    ...d.rubricChecklist,
                    [k]: e.target.checked,
                  },
                })
              }
            />
            {k}
          </label>
        ))}
      </div>
      <label>
        外部反馈
        <textarea
          value={d.feedbackNote}
          onChange={(e) => edit({ feedbackNote: e.target.value })}
        />
      </label>
      <div className="tools">
        <button
          className="primary"
          onClick={() => {
            start({ end: 0, limit: 0 })
            drafts
              .put(
                schemas.writingDrafts.parse({
                  ...d,
                  promptTitle: d.promptTitle.trim() || '未命名',
                  wordCountOriginal: countWords(d.originalText),
                  wordCountRevised: countWords(d.revisedText),
                  updatedAt: now(),
                }),
              )
              .then(() => say('草稿已保存'))
              .catch(fail)
          }}
        >
          保存草稿
        </button>
        {rows.some((x) => x.id === d.id) && (
          <button
            onClick={() =>
              confirm('删除草稿？') &&
              drafts
                .delete(d.id)
                .then(() => load(blank()))
                .catch(fail)
            }
          >
            删除草稿
          </button>
        )}
        <small role="status">{status}</small>
      </div>
    </aside>
  )
}
export function Studio(p: {
  speakingRecordings: Take[]
  writingDrafts: Draft[]
  fail: Fail
}) {
  const {
    modules: { cet6 },
  } = usePlan()
  return (
    <>
      <Speaking rows={p.speakingRecordings} fail={p.fail} />
      <Writing
        rows={p.writingDrafts.filter((x) => cet6 || x.taskType !== 'cet6')}
        fail={p.fail}
      />
    </>
  )
}
