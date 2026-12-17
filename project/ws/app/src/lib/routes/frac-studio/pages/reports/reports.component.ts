import { Component, OnDestroy, OnInit } from '@angular/core'
import { of, Subject, Subscription } from 'rxjs'
import { catchError, map, switchMap } from 'rxjs/operators'
import { FRAC_STUDIO_REPORT_ROWS, FRAC_STUDIO_SEVERITY_LABELS } from '../../constants/frac-studio.constants'
import { FracReportQuery, FracReportRow, FracReviewReportRow, FracUsageReport, FracUserRef } from '../../models/frac-studio-reports.models'
import { FracSeverity } from '../../models/frac-studio.models'
import { FracStudioApiService } from '../../services/frac-studio-api.service'
import { apiErrorMessage, saveBlob } from '../../utils/frac-studio-download.util'
import { CostColumn, costColumns, percentOf, periodRange, ReportPeriod, tokensText, usdText } from '../../utils/frac-studio-reports.util'
import { SortedRow, SortValue, TableSort } from '../../utils/frac-studio-sort.util'

const SEVERITY_RANK: Record<FracSeverity, number> = { m: 1, M: 2, B: 3 }

/** The value a FRAC or review row sorts by: its own field, its user's name, or an AI figure. */
function rowValue(row: FracReportRow | FracReviewReportRow, key: string): SortValue {
  switch (key) {
    case 'user': {
      const user = 'createdBy' in row ? row.createdBy : row.reviewedBy
      return user.name ?? user.id
    }
    case 'activities': return 'counts' in row ? row.counts?.activities : null
    case 'worst': return row.worst ? SEVERITY_RANK[row.worst] : 0
    case 'runs': return row.usage.runs
    case 'tokens': return row.usage.inputTokens + row.usage.outputTokens
    case 'cost': return row.usage.costUsd
    default: return (row as unknown as Record<string, SortValue>)[key]
  }
}

/** Reports: every user's FRACs and reviews, what the AI used and cost, and how close the limits are. */
@Component({
  selector: 'ws-app-frac-studio-reports',
  templateUrl: './reports.component.html',
  styleUrls: ['./reports.component.scss'],
  standalone: false,
})
export class ReportsComponent implements OnInit, OnDestroy {
  readonly periods: readonly { value: ReportPeriod, label: string }[] = [
    { value: 'month', label: 'This month' },
    { value: '30', label: 'Last 30 days' },
    { value: '90', label: 'Last 90 days' },
    { value: 'all', label: 'All time' },
    { value: 'custom', label: 'Choose dates' },
  ]
  period: ReportPeriod = '90'
  query: FracReportQuery = { ...periodRange('90'), user: '', state: '', cadre: '', estimates: false }

  report: FracUsageReport | null = null
  columns: CostColumn[] = []
  /** The top of the cost chart. */
  highestCost = 0
  deletedCount = 0
  loading = true
  error = ''
  exporting = false
  exportError = ''
  /** The FRAC whose details are open under its row. */
  openFracId: string | null = null
  showAll = false

  readonly pageRows = FRAC_STUDIO_REPORT_ROWS
  readonly fracSort = new TableSort<FracReportRow>(rowValue)
  readonly reviewSort = new TableSort<FracReviewReportRow>(rowValue)
  readonly usd = usdText
  readonly tokens = tokensText
  readonly percent = percentOf

  private readonly reload$ = new Subject<void>()
  private readonly subs = new Subscription()

  constructor(private readonly api: FracStudioApiService) { }

  ngOnInit(): void {
    this.subs.add(
      this.reload$.pipe(
        // A newer filter replaces the request still running
        switchMap(() => this.api.usageReport(this.query).pipe(
          map(report => ({ report, error: '' })),
          catchError(err => of({ report: null, error: apiErrorMessage(err, 'The report could not be loaded.') })),
        )),
      ).subscribe(({ report, error }) => {
        this.loading = false
        this.error = error
        if (report) {
          this.report = report
          this.columns = costColumns(report.byDay)
          this.highestCost = Math.max(0, ...this.columns.map(c => c.costUsd))
          this.deletedCount = report.fracs.filter(f => f.deleted).length
          this.openFracId = null
          this.showAll = false
        }
      }),
    )
    this.load()
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe()
  }

  load(): void {
    this.loading = true
    this.reload$.next()
  }

  /** "Choose dates" keeps the dates on screen as the starting point. */
  onPeriodChange(): void {
    if (this.period !== 'custom') {
      Object.assign(this.query, periodRange(this.period))
      this.load()
    }
  }

  exportExcel(): void {
    this.exporting = true
    this.exportError = ''
    this.subs.add(this.api.exportUsageReport(this.query).subscribe({
      next: file => {
        saveBlob(file.blob, file.filename)
        this.exporting = false
      },
      error: err => {
        this.exportError = apiErrorMessage(err, 'The Excel file could not be created.')
        this.exporting = false
      },
    }))
  }

  toggleFrac(id: string): void {
    this.openFracId = this.openFracId === id ? null : id
  }

  visibleFracs(fracs: FracReportRow[]): SortedRow<FracReportRow>[] {
    const rows = this.fracSort.rows(fracs)
    return this.showAll ? rows : rows.slice(0, this.pageRows)
  }

  severityLabel(sev: FracSeverity | null): string {
    return sev ? FRAC_STUDIO_SEVERITY_LABELS[sev] : 'No findings'
  }

  userLabel(user: FracUserRef): string {
    return user.name ? `${user.name} (${user.id})` : user.id
  }

  /** The dearest step sets the full width of the step bars. */
  maxStepCost(report: FracUsageReport): number {
    return Math.max(...report.byStep.map(s => s.costUsd))
  }

  trackByRowId(_index: number, row: SortedRow<{ id: string }>): string {
    return row.item.id
  }
}
