// Typed mirror of frac-studio-service's cost report (GET /v1/reports, src/models/usage-report.model.ts).
import { FracSeverity } from './frac-studio.models'

/** AI use summed over some calls; `runs` counts the steps and checks behind them. */
export interface FracUsage {
  runs: number
  calls: number
  failed: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  webSearches: number
  costUsd: number
}

export interface FracUserRef {
  id: string
  /** Null until the user next opens FRAC Studio. */
  name: string | null
}

export interface FracReportRow {
  id: string
  title: string
  cadre: string
  state: string
  createdBy: FracUserRef
  /** A deleted FRAC keeps only its name, owner and cost. */
  deleted: boolean
  step: number | null
  imported: string | null
  counts: { roles: number, activities: number, competencies: number } | null
  worst: FracSeverity | null
  createdAt: string | null
  updatedAt: string | null
  usage: FracUsage
}

export interface FracReviewReportRow {
  id: string
  title: string
  cadre: string
  state: string
  reviewedBy: FracUserRef
  worst: FracSeverity | null
  createdAt: string
  usage: FracUsage
}

export interface FracStepUsage extends FracUsage {
  kind: string
  label: string
}

export interface FracDayUsage extends FracUsage {
  /** "2026-12-17" on the service's report clock (IST). */
  day: string
}

export interface FracUserUsage extends FracUsage, FracUserRef {
  fracsCreated: number
  reviews: number
}

export interface FracModelUsage extends FracUsage {
  provider: string
  model: string
}

export interface FracReportLimits {
  perStepUsd: number
  perUserActiveSteps: number
  perUserDailyUsd: number
  users: (FracUserRef & { usedUsd: number })[]
  month: { limitUsd: number, warnPercent: number, usedUsd: number, state: 'ok' | 'warning' | 'blocked', resetsAt: string }
  today: { warnUsd: number, usedUsd: number }
}

export interface FracUsageReport {
  generatedAt: string
  from: string | null
  to: string | null
  includesEstimates: boolean
  totals: FracUsage & { fracs: number, fracsCreated: number, reviews: number, users: number, avgCostPerFracUsd: number }
  limits: FracReportLimits
  byDay: FracDayUsage[]
  byStep: FracStepUsage[]
  byUser: FracUserUsage[]
  byModel: FracModelUsage[]
  fracs: FracReportRow[]
  reviews: FracReviewReportRow[]
  options: { users: FracUserRef[], states: string[], cadres: string[] }
}

export interface FracReportDetail {
  frac: FracReportRow
  byStep: FracStepUsage[]
  /** `sample` = a mock run: its figures are estimates, not cost. */
  runs: { at: string, label: string, status: string, errorCode: string | null, user: FracUserRef, sample: boolean, usage: FracUsage }[]
  versions: { at: string, reason: string }[]
  feedback: { at: string, label: string, feedback: string, guidance: string, applied: string[] }[]
  documents: { at: string, kind: string, filename: string }[]
}

/** The report's filters; blank means no filter. Days are inclusive. */
export interface FracReportQuery {
  from: string
  to: string
  user: string
  state: string
  cadre: string
  estimates: boolean
}
