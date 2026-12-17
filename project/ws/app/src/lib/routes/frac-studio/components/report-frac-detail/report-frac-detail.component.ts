import { Component, Input, OnDestroy, OnInit } from '@angular/core'
import { Subscription } from 'rxjs'
import { FracReportDetail } from '../../models/frac-studio-reports.models'
import { FracStudioApiService } from '../../services/frac-studio-api.service'
import { apiErrorMessage } from '../../utils/frac-studio-download.util'
import { tokensText, usdText } from '../../utils/frac-studio-reports.util'

/** What an uploaded document was used for, by kind. */
const DOCUMENT_KINDS: Record<string, string> = {
  brief: 'Job description', dictionary: 'FRAC dictionary', roles: 'Roles sheet', competencies: 'Competencies sheet', sources: 'Sources sheet',
}

/** One FRAC opened in the report: cost per step, every run, what was updated, feedback and uploads, over its whole life. */
@Component({
  selector: 'ws-app-frac-studio-report-frac-detail',
  templateUrl: './report-frac-detail.component.html',
  styleUrls: ['./report-frac-detail.component.scss'],
  standalone: false,
})
export class ReportFracDetailComponent implements OnInit, OnDestroy {
  @Input() fracId = ''

  detail: FracReportDetail | null = null
  error = ''
  readonly usd = usdText
  readonly tokens = tokensText

  private readonly subs = new Subscription()

  constructor(private readonly api: FracStudioApiService) { }

  ngOnInit(): void {
    this.subs.add(this.api.fracReport(this.fracId).subscribe({
      next: detail => this.detail = detail,
      error: err => this.error = apiErrorMessage(err, 'The details could not be loaded.'),
    }))
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe()
  }

  hasSamples(detail: FracReportDetail): boolean {
    return detail.runs.some(r => r.sample)
  }

  documentKind(kind: string): string {
    return DOCUMENT_KINDS[kind] ?? kind
  }
}
