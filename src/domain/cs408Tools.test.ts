import { it, expect } from 'vitest'
import { cache, ipv4, tcp } from './cs408Tools'
it('组相联与两种极限映射', () => {
  expect(cache(32, 32, 64, 'set', 4)).toMatchObject({
    tagBits: 19,
    indexBits: 7,
    offsetBits: 6,
    lineCount: 512,
    setCount: 128,
    extraBits: 10752,
  })
  expect(cache(64, 32, 64, 'full')).toMatchObject({ tagBits: 58, indexBits: 0 })
  expect(cache(16, 32, 64, 'direct').indexBits).toBe(9)
})
it('拒绝非法位数、容量、块、路和地址溢出', () => {
  for (const args of [
    [15, 32, 64, 4],
    [65, 32, 64, 4],
    [32, 3, 64, 4],
    [32, 32, 0, 4],
    [32, 32, 64, 3],
    [32, 1, 2048, 1],
    [16, 128, 64, 1],
  ])
    expect(() => cache(args[0], args[1], args[2], 'set', args[3])).toThrow()
})
it('高位地址与非整字节掩码', () => {
  expect(ipv4('192.168.1.130/26')).toMatchObject({
    mask: '255.255.255.192',
    network: '192.168.1.128',
    broadcast: '192.168.1.191',
    first: '192.168.1.129',
    last: '192.168.1.190',
    count: 62,
    binary: '11000000.10101000.00000001.10000010',
  })
})
it('全地址、点对点、单机及错误 CIDR', () => {
  expect(ipv4('0.0.0.0/0').count).toBe(4294967294)
  expect(ipv4('255.255.255.255/31')).toMatchObject({
    count: 2,
    first: '255.255.255.254',
    last: '255.255.255.255',
  })
  expect(ipv4('1.2.3.4/32')).toMatchObject({
    count: 1,
    first: '1.2.3.4',
    last: '1.2.3.4',
  })
  for (const s of ['256.1.1.1/24', '1.1.1/2', '0.0.0.0/33', '1.2.3.4/'])
    expect(() => ipv4(s)).toThrow()
})
it('阈值裁剪、加性增长、快恢复、超时和轮次限制', () => {
  const rows = tcp(5, 7, [
    'ack',
    'ack',
    'ack',
    'ack',
    'ack',
    'triple_dup_ack',
    'timeout',
  ])
  expect(rows.map((r) => r.cwnd)).toEqual([1, 2, 4, 5, 6, 7, 3, 1])
  expect(rows.slice(-2).map((r) => r.ssthresh)).toEqual([3, 2])
  expect(() => tcp(8, 1, ['ack', 'ack'])).toThrow()
  expect(() => tcp(0, 1, [])).toThrow()
})
