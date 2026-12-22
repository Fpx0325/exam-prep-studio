import { useState, type ReactNode } from 'react'
import {
  cache,
  ipv4,
  tcp,
  type Mapping,
  type Event408,
} from './domain/cs408Tools'
function result(render: () => ReactNode) {
  try {
    return render()
  } catch (e) {
    return (
      <p role="alert" className="red">
        {String(e)}
      </p>
    )
  }
}
export function Tools408() {
  const [nums, set] = useState([32, 32, 64, 4, 8, 16]),
    [mode, map] = useState<Mapping>('set'),
    [ip, address] = useState('192.168.1.130/26'),
    [events, play] = useState<Event408[]>([])
  const [bits, kib, block, ways, threshold, max] = nums
  function input(i: number) {
    return (
      <label>
        {
          [
            '地址位数',
            '容量 KiB',
            '块长 B',
            '路数',
            '初始 ssthresh',
            '最大轮次',
          ][i]
        }{' '}
        <input
          type="number"
          min="1"
          value={nums[i] || ''}
          onChange={(e) => {
            set(nums.map((v, j) => (i === j ? Number(e.target.value) : v)))
            if (i >= 4) play([])
          }}
        />
      </label>
    )
  }
  return (
    <div className="lab">
      <h3>01　Cache 地址划分</h3>
      <div className="tools">
        {input(0)}
        {input(1)}
        {input(2)}
        <select
          aria-label="映射方式"
          value={mode}
          onChange={(e) => map(e.target.value as Mapping)}
        >
          <option value="direct">直接映射</option>
          <option value="full">全相联</option>
          <option value="set">组相联</option>
        </select>
        {mode === 'set' && input(3)}
      </div>
      {result(() => {
        const r = cache(bits, kib, block, mode, ways)
        return (
          <>
            <strong>
              Tag / Index / Offset　{r.tagBits} / {r.indexBits} / {r.offsetBits}
            </strong>
            {r.steps.map((s) => (
              <div key={s}>{s}</div>
            ))}
          </>
        )
      })}
      <h3>02　IPv4 子网划分</h3>
      <label>
        CIDR <input value={ip} onChange={(e) => address(e.target.value)} />
      </label>
      {result(() => {
        const r = ipv4(ip)
        return (
          <>
            <p>
              <b>{r.binary}</b>
            </p>
            掩码 {r.mask}　网络号 {r.network}
            <br />
            广播地址 {r.broadcast}　可用主机 {r.count}
            <br />
            {r.first} — {r.last}
            {r.count <= 2 && <p>按点对点或单机计，广播栏仅示地址上界。</p>}
          </>
        )
      })}
      <h3>03　TCP 拥塞控制</h3>
      <div className="tools">
        {input(4)}
        {input(5)}
      </div>
      {result(() => {
        const rows = tcp(threshold, max, events),
          last = rows.at(-1)!,
          peak = rows.reduce((n, r) => Math.max(n, r.cwnd, r.ssthresh), 1)
        return (
          <>
            <div className="tools">
              {(['ack', 'triple_dup_ack', 'timeout'] as const).map(
                (event, i) => (
                  <button
                    key={event}
                    disabled={events.length >= max}
                    onClick={() => play([...events, event])}
                  >
                    {['收到 ACK', '三次重复 ACK', '超时'][i]}
                  </button>
                ),
              )}
              <button onClick={() => play([])}>重置轮次</button>
            </div>
            <strong>
              第 {last.round} 轮 · {last.phase} · cwnd = {last.cwnd} · ssthresh
              = {last.ssthresh}
            </strong>
            <svg
              viewBox="0 0 500 170"
              role="img"
              aria-label="拥塞窗口实线与阈值虚线"
            >
              <path d="M18 5V151H495" fill="none" stroke="currentColor" />
              {(['ssthresh', 'cwnd'] as const).map((k, i) => (
                <polyline
                  key={k}
                  stroke={i ? 'var(--cs408)' : 'var(--politics)'}
                  strokeDasharray={i ? '' : '5 4'}
                  fill="none"
                  strokeWidth="3"
                  points={rows
                    .map((r) =>
                      [
                        18 + (470 * r.round) / Math.max(1, last.round),
                        150 - (r[k] * 135) / peak,
                      ].join(','),
                    )
                    .join(' ')}
                />
              ))}
            </svg>
            <small>
              实线为拥塞窗口，虚线为阈值。横轴为轮次，纵轴单位为 MSS。
            </small>
            <details>
              <summary>逐轮记录</summary>
              {rows.map((r) => (
                <div key={r.round}>
                  {r.round} · {r.phase}　窗口 {r.cwnd}　阈值 {r.ssthresh}
                </div>
              ))}
            </details>
          </>
        )
      })}
    </div>
  )
}
