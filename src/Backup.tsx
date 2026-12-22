import { isOpen } from '@edition'
import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { db, lists } from './storage/db'
import {
  restoreSnapshot,
  serialize,
  exportCSV,
  exportJSON,
  exportZIP,
  importBackup,
  inspectBackup,
  zipSnapshot,
  type BackupInput,
} from './storage/backup'
import type { Payload } from './types/schema'
const labels = {
  examConfig: '考期配置',
  dailyLogs: '每日打卡',
  timerSessions: '计时记录',
  weeklyReviews: '周复盘',
  mockKaoyan: '分科模考',
  mockIelts: '雅思',
  mockCet6: '六级',
  wrongItems: '错题',
  studyPacks: '手册',
  studyAttempts: '作答',
  speakingRecordings: '口语',
  writingDrafts: '作文',
  adminMilestones: '考务',
  quickLinks: '入口',
  mediaManifest: '媒体清单',
}
function Counts({ data }: { data: Payload }) {
  const files = data.mediaManifest
  return (
    <>
      <p>
        附件 {files.length} 件　
        {files.reduce((s, m) => s + m.byteLength, 0).toLocaleString()}{' '}
        字节（清单）
      </p>
      <div className="counts">
        {(['examConfig', ...lists] as const).map((k) => (
          <div className="line" key={k}>
            {labels[k]} <b>{k === 'examConfig' ? 1 : data[k].length}</b>
          </div>
        ))}
      </div>
    </>
  )
}
function download(name: string, data: string | Uint8Array) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(
    new Blob([typeof data === 'string' ? data : data.slice()], {
      type: name.endsWith('zip')
        ? 'application/zip'
        : name.endsWith('csv')
          ? 'text/csv;charset=utf-8'
          : 'application/json',
    }),
  )
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
function csv(p: Payload, daily: boolean) {
  const rows = daily
    ? p.dailyLogs.map(({ actualMinutes, completedSubjects, ...x }) => ({
        ...x,
        ...actualMinutes,
        ...Object.fromEntries(
          Object.entries(completedSubjects).map(([k, v]) => [k + 'Done', v]),
        ),
      }))
    : (['mockKaoyan', 'mockIelts', 'mockCet6'] as const).flatMap((k) =>
        p[k].map((x) => {
          if ('subjectScores' in x && x.subjectScores) {
            const { subjectScores, ...rest } = x
            return { 考试: labels[k], ...rest, ...subjectScores }
          }
          return { 考试: k === 'mockKaoyan' ? '考研' : labels[k], ...x }
        }),
      )
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  if (!keys.length)
    keys.push(...(daily ? ['date', 'dailyNote'] : ['考试', 'date']))
  download(
    daily ? '每日打卡.csv' : '模考记录.csv',
    exportCSV([
      keys,
      ...rows.map((r) =>
        keys.map((k) => {
          const value = Reflect.get(r, k)
          return typeof value === 'string' && /^\s*[=+@-]/.test(value)
            ? "'" + value
            : value
        }),
      ),
    ]),
  )
}
type Preview = {
  input: BackupInput
  info: Awaited<ReturnType<typeof inspectBackup>>
}
let rollback: Awaited<ReturnType<typeof db.snapshot>> | undefined
export function Backup({ cached }: { cached: string }) {
  const [data, set] = useState<Payload>(),
    [preview, view] = useState<Preview>(),
    [error, warn] = useState(''),
    [status, say] = useState(''),
    [busy, lock] = useState(false)
  useEffect(() => {
    const sub = liveQuery(() => db.snapshot()).subscribe({
      next: (x) => set(x.payload),
      error: (e) => warn(String(e)),
    })
    return () => sub.unsubscribe()
  }, [])
  async function perform(fn: () => Promise<void>) {
    lock(true)
    warn('')
    say('')
    try {
      await fn()
    } catch (e) {
      warn(String(e).slice(0, 300))
    } finally {
      lock(false)
    }
  }
  async function load(f: File) {
    view(undefined)
    if (!/\.(zip|json)$/i.test(f.name)) throw Error('请选择 JSON 或 ZIP')
    const input = /\.zip$/i.test(f.name)
      ? new Uint8Array(await f.arrayBuffer())
      : await f.text()
    view({ input, info: await inspectBackup(input) })
  }
  async function restore(mode: 'merge' | 'replace') {
    if (
      !preview ||
      (mode === 'replace' &&
        !confirm('全量覆盖当前数据？覆盖前快照仅保留到刷新或下次覆盖。'))
    )
      return
    const snapshot = await importBackup(db, preview.input, mode)
    if (snapshot) rollback = snapshot
    view(undefined)
    say(mode === 'replace' ? '已全量覆盖' : '已按更新时间合并')
  }
  return (
    <section id="backup">
      <div className="imprint">09　/　ARCHIVE</div>
      <h2>备份与恢复</h2>
      <small>{cached}　·　当前设备</small>
      {data && <Counts data={data} />}
      <fieldset disabled={busy}>
        <div className="tools">
          <button
            onClick={() =>
              perform(async () =>
                download(
                  isOpen ? '备考工作台.json' : '备考.json',
                  await exportJSON(db),
                ),
              )
            }
          >
            轻量 JSON 备份
          </button>
          <button
            className="primary"
            onClick={() =>
              perform(async () =>
                download(
                  isOpen ? '备考工作台.zip' : '备考.zip',
                  await exportZIP(db),
                ),
              )
            }
          >
            完整 ZIP 备份
          </button>
          {data && (
            <>
              <button onClick={() => csv(data, true)}>每日打卡 CSV</button>
              <button onClick={() => csv(data, false)}>模考记录 CSV</button>
            </>
          )}
        </div>
        <p>JSON 仅含记录与清单。换机请用 ZIP，一并保存录音、错题图和凭证。</p>
        <label>
          选择备份预览
          <input
            type="file"
            accept=".json,.zip"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) perform(() => load(f))
            }}
          />
        </label>
        {preview && (
          <article>
            <h3>只读预览</h3>Schema {preview.info.schemaVersion} ·{' '}
            {preview.info.sourcePlatform} · {preview.info.exportedAt}
            {typeof preview.input === 'string' && (
              <p className="red">JSON 不含附件，缺失的文件需从完整包恢复。</p>
            )}
            <Counts data={preview.info.payload} />
            <div className="tools">
              <button onClick={() => perform(() => restore('merge'))}>
                按更新时间合并
              </button>
              <button
                className="red"
                onClick={() => perform(() => restore('replace'))}
              >
                全量覆盖
              </button>
            </div>
          </article>
        )}
        {rollback && (
          <>
            <p>快照只保留到刷新或下次覆盖。撤销会丢弃覆盖后的更改。</p>
            <div className="tools">
              <button
                onClick={() =>
                  perform(async () => {
                    const snapshot = rollback!
                    if (
                      snapshot.payload.mediaManifest.some(
                        (m) => !snapshot.blobs.has(m.sha256),
                      )
                    ) {
                      if (
                        confirm(
                          '覆盖前已有附件缺失，仅下载 JSON 记录？可撤销覆盖来恢复当时保有的附件。',
                        )
                      )
                        download(
                          '覆盖前.json',
                          await serialize(snapshot.payload),
                        )
                    } else download('覆盖前.zip', await zipSnapshot(snapshot))
                  })
                }
              >
                下载覆盖前备份
              </button>
              <button
                onClick={() =>
                  confirm('恢复覆盖前的全部数据？') &&
                  perform(async () => {
                    await restoreSnapshot(db, rollback!)
                    rollback = undefined
                    view(undefined)
                    say('已回滚至覆盖前')
                  })
                }
              >
                撤销本次覆盖
              </button>
            </div>
          </>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      <p role="status">{busy ? '正在处理…' : status}</p>
    </section>
  )
}
