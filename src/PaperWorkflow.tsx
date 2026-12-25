import { useState } from 'react'
import { db } from './storage/db'
import { saveWrong } from './storage/pictures'
import { usePlan } from './common'
import { Ink, Options } from './StudyText'
import { blankWrong, type Wrong } from './domain/wrongFlow'
import type { Log } from './domain/stallDetector'
import {
  BYOK_HOST_PRESETS,
  buildStudyHeatmap,
  buildZeroKeyVisionPrompt,
  isValidIsbn,
  isbn10To13,
  loadBookshelf,
  loadByokConfig,
  normalizeIsbn,
  parseInteractiveCardJson,
  parseTocLines,
  resolveRuntimeEndpoint,
  saveBookshelf,
  saveByokConfig,
  type BookEntry,
  type ByokVisionConfig,
  type InteractiveQuestionCard,
  type Subject,
} from './domain/paperWorkflow'

export function HeatmapCard({
  logs,
  date,
}: {
  logs: Record<string, Log>
  date: string
}) {
  const hm = buildStudyHeatmap(logs, date, 84)
  return (
    <section className="heatmap-card">
      <div className="line rule">
        <strong>近 12 周热力图</strong>
        <small>
          活跃 {hm.activeDays} 天 · {hm.totalHours}h
        </small>
      </div>
      <div className="heatmap-grid" aria-label="近 12 周打卡热力图">
        {hm.cells.map((c) => (
          <span
            key={c.date}
            className={'hm-cell hm-' + c.level}
            title={`${c.date} · ${Math.round(c.minutes)} 分钟`}
          />
        ))}
      </div>
      <div className="heatmap-legend">
        <small>少</small>
        {[0, 1, 2, 3, 4].map((lvl) => (
          <span key={lvl} className={'hm-cell hm-' + lvl} />
        ))}
        <small>多</small>
      </div>
    </section>
  )
}

export function PaperToolsSection({
  date,
  fail,
}: {
  date: string
  fail: (err: unknown) => void
}) {
  const { enabled, names, week } = usePlan()
  const shelfKey = db.name + '.bookshelf.v2'
  const byokKey = db.name + '.byok.v2'

  const [books, setBooks] = useState<BookEntry[]>(() => loadBookshelf(shelfKey))
  const [bookSub, setBookSub] = useState<Subject>(enabled[0] ?? 'math')
  const [isbn, setIsbn] = useState('')
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [publisher, setPublisher] = useState('')
  const [tocRaw, setTocRaw] = useState('')
  const [localPdfRef, setLocalPdfRef] = useState('')
  const [bookMsg, setBookMsg] = useState('')

  const [byok, setByok] = useState<ByokVisionConfig>(() =>
    loadByokConfig(byokKey),
  )
  const [visionSub, setVisionSub] = useState<Subject>(enabled[0] ?? 'math')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [jsonText, setJsonText] = useState('')
  const [preview, setPreview] = useState<InteractiveQuestionCard | null>(null)
  const [pickedOpt, setPickedOpt] = useState('')
  const [visionStatus, setVisionStatus] = useState('')
  const [busy, setBusy] = useState(false)

  const addBook = () => {
    const cleanTitle = title.trim()
    const cleanIsbn = isbn.trim()
    if (!cleanTitle) return setBookMsg('请填写教材/教辅书名')
    if (cleanIsbn && !isValidIsbn(cleanIsbn))
      return setBookMsg('ISBN 校验位未通过，请核对 10/13 位数字或留空')
    const entry: BookEntry = {
      id: 'book-' + Date.now(),
      isbn: cleanIsbn ? (isbn10To13(cleanIsbn) ?? normalizeIsbn(cleanIsbn)) : '',
      title: cleanTitle,
      author: author.trim(),
      publisher: publisher.trim(),
      subject: bookSub,
      pageCount: 0,
      tocChapters: parseTocLines(tocRaw),
      errataUrl: '',
      localPdfRef,
      notes: '',
      updatedAt: new Date().toISOString(),
    }
    const next = [entry, ...books]
    setBooks(next)
    saveBookshelf(shelfKey, next)
    setIsbn('')
    setTitle('')
    setAuthor('')
    setPublisher('')
    setTocRaw('')
    setLocalPdfRef('')
    setBookMsg('已保存到本机实体书架')
  }

  const removeBook = (id: string) => {
    const next = books.filter((b) => b.id !== id)
    setBooks(next)
    saveBookshelf(shelfKey, next)
  }

  const runByokVision = async () => {
    if (!photoFile) return setVisionStatus('请先选择一张纸质题目图片')
    if (!byok.endpointHost.trim() || !byok.model.trim() || !byok.apiKey.trim())
      return setVisionStatus('请先填写视觉接口地址、模型名与 API Key')
    saveByokConfig(byokKey, byok)
    setBusy(true)
    setVisionStatus('正在调用视觉模型识题...')
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? ''))
        reader.onerror = () => reject(new Error('读取图片失败'))
        reader.readAsDataURL(photoFile)
      })
      const endpoint = resolveRuntimeEndpoint(byok.endpointHost)
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + byok.apiKey.trim(),
        },
        body: JSON.stringify({
          model: byok.model.trim(),
          temperature: 0.1,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: buildZeroKeyVisionPrompt(names[visionSub]),
                },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
      })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const payload = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>
      }
      const content = payload.choices?.[0]?.message?.content ?? ''
      setPreview(parseInteractiveCardJson(content, visionSub))
      setPickedOpt('')
      setVisionStatus('已解析为原生交互题卡，确认后可一键收入错题池')
    } catch (err) {
      setVisionStatus('视觉调用未成功（可改用下方零 Key 粘贴回流）：' + String(err))
    } finally {
      setBusy(false)
    }
  }

  const savePreviewToPool = async () => {
    if (!preview) return
    try {
      const base = blankWrong(date, preview.subject)
      const promptLines = [
        preview.promptText,
        ...(preview.options.length ? preview.options : []),
      ]
      const answerLines = [
        ...(preview.correctOption
          ? [`参考选项：==${preview.correctOption}==`]
          : []),
        preview.modelAnswer,
        ...(preview.formulaHints
          ? [`核心公式/提示：${preview.formulaHints}`]
          : []),
      ]
      const row: Wrong = {
        ...base,
        weekNumber: week,
        subject: preview.subject,
        chapter: preview.chapter,
        promptText: promptLines.join('\n'),
        answerText: answerLines.join('\n'),
        scoringPoints: preview.scoringPoints,
        bookPageRef: preview.bookPageRef,
        errorTags: preview.errorTags,
      }
      await saveWrong(row, photoFile ? [photoFile] : [], false)
      setPreview(null)
      setJsonText('')
      setPhotoFile(null)
      setVisionStatus('已收入错题池（支持原题交互点选与 D+2 复测）')
    } catch (err) {
      fail(err)
    }
  }

  return (
    <div className="paper-tools">
      <details>
        <summary>📚 ISBN 实体书架（{books.length}）</summary>
        <p className="muted-note">
          合规登记自有纸质教材的 ISBN 校验码、章节目录骨架与本机合法 PDF
          名称，绝不提供盗版链接。
        </p>
        <label>
          科目{' '}
          <select
            value={bookSub}
            onChange={(e) => setBookSub(e.target.value as Subject)}
          >
            <Options />
          </select>
        </label>
        <label>
          ISBN-10/13
          <input
            value={isbn}
            onChange={(e) => setIsbn(e.target.value)}
            placeholder="978-..."
          />
        </label>
        {isbn.trim() && (
          <p className="muted-note">
            {isValidIsbn(isbn)
              ? '✅ ISBN 校验通过：' + (isbn10To13(isbn) ?? normalizeIsbn(isbn))
              : '⚠️ 校验位暂不通过'}
          </p>
        )}
        <label>
          书名
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="填写纸质书名称"
          />
        </label>
        <label>
          作者 / 出版社
          <input
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="作者（选填）"
          />
        </label>
        <label>
          出版社
          <input
            value={publisher}
            onChange={(e) => setPublisher(e.target.value)}
            placeholder="出版社（选填）"
          />
        </label>
        <label>
          章节目录骨架（每行一章）
          <textarea
            rows={3}
            value={tocRaw}
            onChange={(e) => setTocRaw(e.target.value)}
            placeholder={'第1章 核心概念\n第2章 专题训练'}
          />
        </label>
        <label>
          绑定本机合法自购 PDF（仅记文件名）
          <input
            type="file"
            accept="application/pdf"
            onChange={(e) => setLocalPdfRef(e.target.files?.[0]?.name ?? '')}
          />
        </label>
        {localPdfRef && <p className="muted-note">已选 PDF：{localPdfRef}</p>}
        <div className="tools">
          <button type="button" className="primary" onClick={addBook}>
            保存到书架
          </button>
        </div>
        {bookMsg && <p className="muted-note">{bookMsg}</p>}
        {books.map((b) => (
          <article key={b.id} className="paper-book-item">
            <div className="line">
              <strong>
                {names[b.subject]} · {b.title}
              </strong>
              <button type="button" onClick={() => removeBook(b.id)}>
                移除
              </button>
            </div>
            <small>
              {[b.isbn && 'ISBN ' + b.isbn, b.author, b.publisher]
                .filter(Boolean)
                .join(' · ')}
            </small>
            {b.localPdfRef && (
              <div className="muted-note">📄 {b.localPdfRef}</div>
            )}
            {b.tocChapters.length > 0 && (
              <div className="muted-note">
                目录：{b.tocChapters.slice(0, 6).join(' / ')}
                {b.tocChapters.length > 6 ? ' …' : ''}
              </div>
            )}
          </article>
        ))}
      </details>

      <details>
        <summary>📷 拍照/粘贴转原生交互题卡</summary>
        <p className="muted-note">
          把纸质错题转为可点选交互题卡。轨 A 密钥仅存本机浏览器，绝不写入
          BACKUP_SCHEMA_v1 导出包；零密钥可用轨 B 直接粘贴 JSON。
        </p>
        <label>
          默认科目{' '}
          <select
            value={visionSub}
            onChange={(e) => setVisionSub(e.target.value as Subject)}
          >
            <Options />
          </select>
        </label>
        <label>
          原题图片（可选，存为错题附件）
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <details>
          <summary>轨 A · 国内免 VPN 视觉 API（可选 BYOK）</summary>
          <div className="tools">
            {BYOK_HOST_PRESETS.map((p) => (
              <button
                key={p.model}
                type="button"
                onClick={() => {
                  const next = {
                    ...byok,
                    providerName: p.name,
                    endpointHost: p.host,
                    model: p.model,
                  }
                  setByok(next)
                  saveByokConfig(byokKey, next)
                }}
              >
                {p.name.split('（')[0]}
              </button>
            ))}
          </div>
          <label>
            接口主机路径
            <input
              value={byok.endpointHost}
              onChange={(e) =>
                setByok({ ...byok, endpointHost: e.target.value })
              }
            />
          </label>
          <label>
            模型名
            <input
              value={byok.model}
              onChange={(e) => setByok({ ...byok, model: e.target.value })}
            />
          </label>
          <label>
            API Key（仅存本机）
            <input
              type="password"
              value={byok.apiKey}
              onChange={(e) => setByok({ ...byok, apiKey: e.target.value })}
            />
          </label>
          <div className="tools">
            <button
              type="button"
              onClick={() => {
                saveByokConfig(byokKey, byok)
                setVisionStatus('已保存本机视觉配置')
              }}
            >
              保存配置
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={runByokVision}
            >
              {busy ? '识题中...' : 'AI 自动转卡'}
            </button>
          </div>
        </details>

        <div className="tools">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard
                ?.writeText(buildZeroKeyVisionPrompt(names[visionSub]))
                .then(() => setVisionStatus('已复制零 Key 结构化识题提示词'))
                .catch(() => setVisionStatus('请手动复制识题 JSON 格式'))
            }}
          >
            复制零 Key 识题提示词
          </button>
        </div>
        <label>
          粘贴 AI 返回的 JSON
          <textarea
            rows={4}
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            placeholder='{"chapter":"极限","promptText":"...","options":["A. ...","B. ..."],"correctOption":"A","modelAnswer":"..."}'
          />
        </label>
        <div className="tools">
          <button
            type="button"
            onClick={() => {
              try {
                setPreview(parseInteractiveCardJson(jsonText, visionSub))
                setPickedOpt('')
                setVisionStatus('解析成功，可先试做交互选项再收入错题池')
              } catch (err) {
                setVisionStatus(String(err))
              }
            }}
          >
            解析预览交互题卡
          </button>
        </div>
        {visionStatus && <p className="muted-note">{visionStatus}</p>}
        {preview && (
          <div className="reschedule-card">
            <strong>
              {names[preview.subject]} · {preview.chapter}
            </strong>
            <p>{preview.promptText}</p>
            {preview.options.length > 0 && (
              <div className="tools">
                {preview.options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={pickedOpt === opt}
                    onClick={() => setPickedOpt(opt)}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
            {pickedOpt && preview.correctOption && (
              <p className="muted-note">
                {pickedOpt
                  .toUpperCase()
                  .startsWith(preview.correctOption.toUpperCase())
                  ? `🟢 已选对（参考 ${preview.correctOption}）`
                  : `💡 参考答案 ${preview.correctOption}`}
              </p>
            )}
            <Ink text={preview.modelAnswer} points={preview.scoringPoints} />
            <div className="tools">
              <button
                type="button"
                className="primary"
                onClick={savePreviewToPool}
              >
                收入错题池
              </button>
            </div>
          </div>
        )}
      </details>
    </div>
  )
}
