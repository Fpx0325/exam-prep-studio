export type Mapping = 'direct' | 'full' | 'set'
const power = (n: number) =>
  Number.isSafeInteger(n) && n > 0 && 2 ** Math.floor(Math.log2(n)) === n
export function cache(
  bits: number,
  kib: number,
  block: number,
  mode: Mapping,
  ways = 1,
) {
  if (!Number.isInteger(bits) || bits < 16 || bits > 64)
    throw Error('地址位数须为 16–64 的整数')
  const bytes = kib * 1024,
    lineCount = bytes / block
  if (
    !power(kib) ||
    !power(bytes) ||
    !power(block) ||
    !power(lineCount) ||
    bytes > 2 ** bits
  )
    throw Error(
      '容量与块长须为 2 的幂，块长 ≤ 容量 ≤ 地址空间，且字节数须为安全整数',
    )
  const width = mode === 'direct' ? 1 : mode === 'full' ? lineCount : ways
  if (!power(width) || width > lineCount)
    throw Error('路数须为不超过行数的 2 的幂')
  const setCount = lineCount / width,
    indexBits = Math.log2(setCount),
    offsetBits = Math.log2(block),
    tagBits = bits - indexBits - offsetBits
  const extraBits = lineCount * (tagBits + 2)
  return {
    tagBits,
    indexBits,
    offsetBits,
    setCount,
    lineCount,
    extraBits,
    steps: [
      kib +
        ' × 1024 ÷ ' +
        block +
        ' = ' +
        lineCount +
        ' 行，÷ ' +
        width +
        ' 路 = ' +
        setCount +
        ' 组',
      '块内位 log₂(' +
        block +
        ') = ' +
        offsetBits +
        '，组号位 log₂(' +
        setCount +
        ') = ' +
        indexBits,
      '标记位 ' +
        bits +
        ' − ' +
        indexBits +
        ' − ' +
        offsetBits +
        ' = ' +
        tagBits,
      '有效位、脏位各 1 位，附加位共 ' +
        lineCount +
        ' × (' +
        tagBits +
        ' + 2) = ' +
        extraBits +
        ' bit',
    ],
  }
}
const dotted = (n: number) =>
  [24, 16, 8, 0].map((i) => (n >>> i) & 255).join('.')
export function ipv4(cidr: string) {
  const [address, prefix] = cidr.trim().split('/'),
    octets = address.split('.')
  if (
    !/^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/.test(cidr.trim()) ||
    octets.some((x) => +x > 255) ||
    +prefix > 32
  )
    throw Error('请输入 IPv4 地址与 0–32 位前缀，如 192.168.1.130/26')
  const ip = octets.reduce((n, x) => 256 * n + Number(x), 0),
    size = 2 ** (32 - Number(prefix)),
    start = Math.floor(ip / size) * size,
    end = start + size - 1,
    skip = size > 2 ? 1 : 0
  return {
    mask: dotted(2 ** 32 - size),
    network: dotted(start),
    broadcast: dotted(end),
    first: dotted(start + skip),
    last: dotted(end - skip),
    count: size - 2 * skip,
    binary: octets.map((x) => Number(x).toString(2).padStart(8, '0')).join('.'),
  }
}
export type Event408 = 'ack' | 'triple_dup_ack' | 'timeout'
export function tcp(ssthresh: number, max: number, events: Event408[]) {
  if (
    !Number.isSafeInteger(ssthresh) ||
    ssthresh < 2 ||
    !Number.isSafeInteger(max) ||
    max < 1 ||
    events.length > max
  )
    throw Error('阈值至少为 2，最大轮次须为正整数且不能小于已执行轮数')
  let cwnd = 1
  const rows = [{ round: 0, cwnd, ssthresh, phase: '初始' }]
  for (const event of events) {
    let phase: string
    if (event === 'ack') {
      phase = cwnd < ssthresh ? '慢开始' : '拥塞避免'
      cwnd = cwnd < ssthresh ? Math.min(cwnd * 2, ssthresh) : cwnd + 1
    } else {
      ssthresh = Math.max(2, Math.floor(cwnd / 2))
      cwnd = event === 'timeout' ? 1 : ssthresh
      phase = event === 'timeout' ? '超时' : '快重传 / 快恢复'
    }
    rows.push({ round: rows.length, cwnd, ssthresh, phase })
  }
  return rows
}
