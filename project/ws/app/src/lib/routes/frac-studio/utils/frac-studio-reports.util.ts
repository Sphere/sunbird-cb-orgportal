import { FracDayUsage } from '../models/frac-studio-reports.models'

/** One column of the cost chart: a day, or a month when the period is too long for days. */
export interface CostColumn {
  key: string
  label: string
  costUsd: number
  calls: number
  /** Height as a share of the highest column, 0–100. */
  percent: number
}

export type ReportPeriod = 'month' | '30' | '90' | 'all' | 'custom'

const DAY_MS = 24 * 60 * 60 * 1000
/** More days than this are added up by month, so each column stays wide enough to point at. */
export const MAX_DAY_COLUMNS = 92
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const pad = (n: number) => String(n).padStart(2, '0')
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const dayLabel = (day: string) => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`
const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`

/** First and last day of a period ending today; blank = no bound. 'custom' is the caller's own dates. */
export function periodRange(period: Exclude<ReportPeriod, 'custom'>, now = new Date()): { from: string, to: string } {
  if (period === 'all') {
    return { from: '', to: '' }
  }
  const from = period === 'month'
    ? new Date(now.getFullYear(), now.getMonth(), 1)
    : new Date(now.getFullYear(), now.getMonth(), now.getDate() - Number(period) + 1)
  return { from: localDay(from), to: localDay(now) }
}

/** Every day from the first to the last with spend, gaps shown as 0 so time is true to scale; by month when long. */
export function costColumns(days: FracDayUsage[]): CostColumn[] {
  if (!days.length) {
    return []
  }
  const sums = new Map<string, { costUsd: number, calls: number }>()
  const first = Date.parse(days[0].day)
  const last = Date.parse(days[days.length - 1].day)
  const byMonth = (last - first) / DAY_MS + 1 > MAX_DAY_COLUMNS
  const keyOf = (day: string) => (byMonth ? day.slice(0, 7) : day)
  for (let at = first; at <= last; at += DAY_MS) {
    sums.set(keyOf(new Date(at).toISOString().slice(0, 10)), { costUsd: 0, calls: 0 })
  }
  days.forEach(d => {
    const sum = sums.get(keyOf(d.day))
    if (sum) {
      sum.costUsd += d.costUsd
      sum.calls += d.calls
    }
  })
  const max = Math.max(...[...sums.values()].map(s => s.costUsd))
  return [...sums].map(([key, sum]) => ({
    key, ...sum, label: byMonth ? monthLabel(key) : dayLabel(key), percent: percentOf(sum.costUsd, max),
  }))
}

/** `value` as a share of `max`, 0–100; 0 when there is no max. */
export function percentOf(value: number, max: number): number {
  return max > 0 ? Math.min(100, (value / max) * 100) : 0
}

/** Dollars for people: cents from $0.10 up, four decimals below so small AI costs do not read as $0.00. */
export function usdText(value: number): string {
  return `$${value.toFixed(value !== 0 && Math.abs(value) < 0.1 ? 4 : 2)}`
}

/** 1,234 → "1.2K", 3,302,254 → "3.3M". */
export function tokensText(value: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}
