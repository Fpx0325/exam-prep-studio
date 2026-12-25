import { describe, expect, it } from 'vitest'
import {
  evaluateOverseasIeltsFit,
  evaluateSchoolMatch,
  type OverseasBackup,
} from './schoolWorkbench'

describe('V2 schoolWorkbench (red/yellow/green match & overseas IELTS fit)', () => {
  it('classifies pending / red / yellow / green against cutoff and median', () => {
    const s = { cutoff3Yr: 325, median3Yr: 350 }
    expect(evaluateSchoolMatch(s, null).light).toBe('pending')
    expect(evaluateSchoolMatch(s, 315).light).toBe('red')
    expect(evaluateSchoolMatch(s, 335).light).toBe('yellow')
    expect(evaluateSchoolMatch(s, 355).light).toBe('green')
  })

  it('evaluates overseas backup IELTS overall and minimum sub-band', () => {
    const backup: OverseasBackup = {
      region: '留底方案',
      targetSchools: '目标项目',
      programDirection: 'CS',
      ieltsOverallReq: 6.5,
      ieltsSubMin: 6.0,
      gpaNote: '',
      deadlineBatch: '',
      checklist: [],
      notes: '',
    }
    expect(evaluateOverseasIeltsFit(backup, undefined)).toContain('待录入')
    expect(
      evaluateOverseasIeltsFit(backup, {
        overallEstimate: 7.0,
        listeningBand: 7.5,
        readingBand: 7.5,
        writingBand: 6.5,
        speakingBand: 6.5,
      }),
    ).toContain('🟢')
    expect(
      evaluateOverseasIeltsFit(backup, {
        overallEstimate: 6.5,
        listeningBand: 7.5,
        readingBand: 7.0,
        writingBand: 5.5,
        speakingBand: 6.0,
      }),
    ).toContain('🟡')
  })
})
