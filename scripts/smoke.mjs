import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
const executablePath = [
  process.env.BROWSER_PATH,
  'C:/Program Files/Citro Labs/ego lite/Application/ego.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && existsSync(p))
const server = await preview({
  build: { outDir: 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
})
let browser
try {
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
    ],
  })
  const origin = server.resolvedUrls.local[0]
  for (const [width, height] of [
    [1440, 900],
    [375, 812],
  ]) {
    const context = await browser.newContext({ viewport: { width, height } })
    const problems = []
    context.on('requestfailed', (r) => console.log(r.url(), r.failure()))
    context.on('request', (r) => {
      if (new URL(r.url()).origin !== new URL(origin).origin)
        problems.push(r.url())
    })
    const page = await context.newPage()
    page.setDefaultTimeout(7000)
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') problems.push(msg.text())
    })
    await page.goto(origin)
    await page.getByText('离线缓存就绪').waitFor()
    await page.getByText(/本地存储正常/).waitFor()
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const field = (name) => page.getByLabel(name, { exact: true })
    const click = async (name) => btn(name).click()
    const audit = async () => {
      const minimum = await page.evaluate(() => {
        const ctx = document.createElement('canvas').getContext('2d')
        const luminance = (color) => {
          ctx.fillStyle = color
          ctx.fillRect(0, 0, 1, 1)
          const [r, g, b] = Array.from(
            ctx.getImageData(0, 0, 1, 1).data,
            (v) => v / 255,
          ).map((v) =>
            v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
          )
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        return Math.min(
          ...[...document.body.querySelectorAll('*')]
            .filter(
              (el) =>
                el.getClientRects().length &&
                (el.matches('input,textarea,select') ||
                  [...el.childNodes].some(
                    (n) => n.nodeType === 3 && n.textContent.trim(),
                  )),
            )
            .map((el) => {
              let bg = el
              while (
                bg.parentElement &&
                getComputedStyle(bg).backgroundColor === 'rgba(0, 0, 0, 0)'
              )
                bg = bg.parentElement
              const x = luminance(getComputedStyle(el).color),
                y = luminance(getComputedStyle(bg).backgroundColor)
              return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
            }),
        )
      })

      assert.ok(minimum >= 4.5, String(minimum))
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      )
      return minimum
    }

    assert.equal(await page.title(), '通用考研 + 语言双线')
    await click('立即定制我的方案 / 导入 CSV·JSON·AI 方案')
    await click('收起')
    const heading = page.locator('h1')
    for (const title of [
      '纯考研 / 统考四科',
      '纯语言冲刺（雅思/托福）',
      '空白自由定制',
      '通用考研 + 语言双线',
    ]) {
      await click(title)
      await page
        .getByRole('heading', { level: 1, name: title, exact: true })
        .waitFor()
    }
    for (const [theme, label] of [
      ['light', '亮色'],
      ['eye', '护眼'],
      ['dark', '深色'],
    ]) {
      await click(label)
      await page.locator('html[data-theme=' + theme + ']').waitFor()
      console.log(
        width,
        theme,
        '方案中心最低对比度',
        (await audit()).toFixed(2),
      )
    }
    await field('方案标题').fill('跨年测试')
    await field('开始日期').fill('2030-12-28')
    await field('结束日期').fill('2031-01-15')
    await field('复习收官日').fill('2031-01-12')
    await field('主考日').fill('2031-01-14')
    await field('科目名称 1').fill('统计学')
    await click('添加考试')
    await field('考试名称').fill('笔试')
    await field('考试日期').fill('2031-01-04')
    await field('院校或方向').first().fill('测试方向')
    for (const key of ['口语写作', '408 工具', '语言模考', '六级'])
      await field(key).uncheck()
    await click('保存方案')
    await page.getByText('已保存并重算 · 跨年测试').waitFor()
    await page.reload()
    await heading.waitFor()
    assert.equal(await heading.innerText(), '跨年测试')
    assert.equal(await btn('口语写作').count(), 0)
    assert.equal(await page.locator('.bars button').count(), 2)
    async function download(label) {
      const event = page.waitForEvent('download')
      await click(label)
      return readFileSync(await (await event).path(), 'utf8')
    }
    const csv = await download('下载周计划 CSV 模板')
    assert.ok(csv.startsWith('\ufeff周次,开始日期,结束日期,统计学任务'))
    await field('上传 CSV 周计划表').setInputFiles({
      name: 'test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv.replace('2031-01-03,', '2031-01-03,闭卷抽测')),
    })
    await page.getByText(/已读取 3 周/).waitFor()
    await click('保存方案')
    await page.getByText('已保存并重算 · 跨年测试').waitFor()
    await click('3 周路线图')
    await page.getByText('闭卷抽测', { exact: true }).waitFor()
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await click('复制 AI 生成方案 Prompt')
    await page.getByText('提示词已复制').waitFor()
    assert.match(
      await page.evaluate(() => navigator.clipboard.readText()),
      /packSchemaVersion/,
    )
    const json = JSON.parse(await download('导出当前纯方案模板'))
    assert.ok(!json.dailyLogs && !json.planProfile.targetChoices)
    await click('复习刷题')
    assert.equal(await btn('408 交互工具').count(), 0)
    await click('模考择校')
    await page.getByText('测试方向', { exact: true }).waitFor()
    assert.equal(await page.locator('#mockIelts').count(), 0)
    await click('今日作战台')
    assert.equal(await field('计划日期').getAttribute('min'), '2030-12-28')
    await page
      .getByText(/距笔试/)
      .first()
      .waitFor()
    await page.locator('.bars button').last().click()
    assert.equal(await field('计划日期').inputValue(), '2031-01-01')
    await click('全景排程')
    json.planProfile.title = '导入校验'
    json.planProfile.modules.studio = true
    json.planProfile.modules.schoolComparison = false
    await field('上传方案 JSON').setInputFiles({
      name: 'plan.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(json)),
    })
    await btn('应用预览方案').waitFor()
    assert.equal(await heading.innerText(), '跨年测试')
    await click('应用预览方案')
    await page.getByRole('heading', { level: 1, name: '导入校验' }).waitFor()
    await context.setOffline(true)
    await page.reload()
    await btn('口语写作').waitFor()
    assert.equal(await heading.innerText(), '导入校验')
    await click('模考择校')
    assert.equal(await page.getByText('目标院校与方向').count(), 0)
    for (const name of [
      '今日作战台',
      '考场计时',
      '复习刷题',
      '错题池',
      '口语写作',
      '模考择校',
      '考务备份',
    ]) {
      await click(name)
      await audit()
    }
    const backup = JSON.parse(await download('轻量 JSON 备份'))
    assert.equal(backup.appId, 'exam-prep-studio')
    assert.equal(backup.schemaVersion, '1.0.0')
    assert.equal(
      backup.payload.examConfig.planProfile.subjects.math.label,
      '统计学',
    )
    assert.equal(backup.payload.studyPacks.length, 2)
    assert.equal(backup.payload.adminMilestones.length, 4)
    assert.equal(backup.payload.quickLinks.length, 0)
    assert.equal(
      backup.payload.examConfig.planProfile.customWeeks[0].tasks.math,
      '闭卷抽测',
    )
    assert.deepEqual(problems, [])
    console.log(
      width,
      '四预设、跨年改名、倒计时、模块、方向、CSV、JSON 预览应用、剪贴板、离线刷新与八页通过',
    )
    await context.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
