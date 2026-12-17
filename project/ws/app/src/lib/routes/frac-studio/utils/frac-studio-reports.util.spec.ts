import { FracDayUsage } from '../models/frac-studio-reports.models'
import { costColumns, percentOf, periodRange, tokensText, usdText } from './frac-studio-reports.util'

const day = (d: string, costUsd: number): FracDayUsage => ({
  costUsd, day: d, runs: 1, calls: 2, failed: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, webSearches: 0,
})

describe('frac-studio-reports.util', () => {
  it('gives each period its first and last day, on the local calendar', () => {
    const now = new Date(2026, 11, 17, 0, 30)
    expect(periodRange('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-17' })
    expect(periodRange('30', now)).toEqual({ from: '2026-11-18', to: '2026-12-17' })
    expect(periodRange('all', now)).toEqual({ from: '', to: '' })
  })

  it('shows days without spend as empty columns', () => {
    const columns = costColumns([day('2026-11-30', 1), day('2026-12-02', 2)])
    expect(columns.map(c => [c.label, c.costUsd, c.percent])).toEqual([['30 Nov', 1, 50], ['1 Dec', 0, 0], ['2 Dec', 2, 100]])
    expect(costColumns([])).toEqual([])
  })

  it('adds days up by month when the period is long', () => {
    const columns = costColumns([day('2026-01-31', 1), day('2026-06-01', 1), day('2026-06-30', 2)])
    expect(columns.map(c => c.label)).toEqual(['Jan 2026', 'Feb 2026', 'Mar 2026', 'Apr 2026', 'May 2026', 'Jun 2026'])
    expect(columns[5]).toMatchObject({ costUsd: 3, calls: 4, percent: 100 })
  })

  it('formats money, tokens and shares', () => {
    expect([0, 0.0375, 0.8005, 18.602].map(usdText)).toEqual(['$0.00', '$0.0375', '$0.80', '$18.60'])
    expect(tokensText(3302254)).toBe('3.3M')
    expect([percentOf(5, 0), percentOf(12, 10)]).toEqual([0, 100])
  })
})
