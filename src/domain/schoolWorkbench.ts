export type SchoolTier = 'reach' | 'match' | 'safety'
export type EligibilityStatus =
  | 'unverified'
  | 'waitReply'
  | 'verifiedOk'
  | 'restricted'
export type MatchLight = 'pending' | 'green' | 'yellow' | 'red'

export interface SchoolTarget {
  id: string
  schoolName: string
  collegeName: string
  majorCode: string
  majorName: string
  tier: SchoolTier
  examSubjects: string
  eligibility: EligibilityStatus
  eligibilityNote: string
  location: string
  cutoff3Yr: number
  median3Yr: number
  unifiedQuota: string
  retestRatio: string
  isFirstChoice: boolean
  notes: string
}

export interface OverseasBackup {
  region: string
  targetSchools: string
  programDirection: string
  ieltsOverallReq: number
  ieltsSubMin: number
  gpaNote: string
  deadlineBatch: string
  checklist: string[]
  notes: string
}

export interface SchoolWorkbenchState {
  schools: SchoolTarget[]
  overseas: OverseasBackup
}

export const TIER_LABELS: Record<SchoolTier, string> = {
  reach: '冲刺',
  match: '稳妥',
  safety: '保底',
}

export const ELIGIBILITY_LABELS: Record<EligibilityStatus, string> = {
  unverified: '待核实',
  waitReply: '已咨询待复',
  verifiedOk: '已核实可报',
  restricted: '存在限制需避让',
}

export function loadSchoolWorkbench(
  storageKey: string,
  fallback: SchoolWorkbenchState,
): SchoolWorkbenchState {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return fallback
    const j = JSON.parse(raw) as Partial<SchoolWorkbenchState>
    return {
      schools: Array.isArray(j.schools) ? j.schools : fallback.schools,
      overseas: j.overseas ? { ...fallback.overseas, ...j.overseas } : fallback.overseas,
    }
  } catch {
    return fallback
  }
}

export function saveSchoolWorkbench(
  storageKey: string,
  state: SchoolWorkbenchState,
) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch {
    // ignore storage errors
  }
}

export function evaluateSchoolMatch(
  school: Pick<SchoolTarget, 'cutoff3Yr' | 'median3Yr'>,
  recentAvg: number | null | undefined,
): {
  light: MatchLight
  badge: string
  label: string
  message: string
} {
  if (recentAvg == null || !Number.isFinite(recentAvg)) {
    return {
      light: 'pending',
      badge: '○',
      label: '待模考',
      message: '录入完整四科模考后自动生成匹配灯',
    }
  }
  const dMed = recentAvg - school.median3Yr
  const dCut = recentAvg - school.cutoff3Yr
  if (recentAvg >= school.median3Yr) {
    return {
      light: 'green',
      badge: '🟢',
      label: '稳握',
      message: `高于近三年中位数 +${dMed.toFixed(1)} 分，节奏很稳`,
    }
  }
  if (recentAvg >= school.cutoff3Yr) {
    return {
      light: 'yellow',
      badge: '🟡',
      label: '冲刺区',
      message: `已过复试线（+${dCut.toFixed(1)}），距中位数还差 ${(-dMed).toFixed(1)} 分`,
    }
  }
  return {
    light: 'red',
    badge: '🔴',
    label: '需发力',
    message: `距参考复试线还差 ${(-dCut).toFixed(1)} 分，补齐最弱两科即可稳步跨线`,
  }
}

export function evaluateOverseasIeltsFit(
  backup: OverseasBackup,
  latest?: {
    overallEstimate?: number | null
    listeningBand?: number
    readingBand?: number
    writingBand?: number
    speakingBand?: number
  },
): string {
  if (!latest || latest.overallEstimate == null) {
    return `待录入雅思四项成绩（要求总分 ${backup.ieltsOverallReq} / 单科 ≥ ${backup.ieltsSubMin}）`
  }
  const subs = [
    latest.listeningBand,
    latest.readingBand,
    latest.writingBand,
    latest.speakingBand,
  ].filter((x): x is number => typeof x === 'number')
  const minSub = subs.length ? Math.min(...subs) : 0
  if (
    latest.overallEstimate >= backup.ieltsOverallReq &&
    minSub >= backup.ieltsSubMin
  ) {
    return `🟢 雅思已达留底门槛（实测 ${latest.overallEstimate} / 最低单科 ${minSub}）`
  }
  return `🟡 实测总分 ${latest.overallEstimate}（最低单科 ${minSub}），目标总分 ${backup.ieltsOverallReq} / 单科 ≥ ${backup.ieltsSubMin}`
}
