import { NgModule } from '@angular/core'
import { RouterModule, Routes } from '@angular/router'
import { FracStudioShellComponent } from './components/frac-studio-shell/frac-studio-shell.component'
import { CreatorBriefComponent } from './pages/creator-brief/creator-brief.component'
import { CreatorDetailComponent } from './pages/creator-detail/creator-detail.component'
import { MyFracsComponent } from './pages/my-fracs/my-fracs.component'
import { GeneralGuard } from '../../../../../../../src/app/guards/general.guard'
import { FRAC_STUDIO_REPORTS_ROLES } from './constants/frac-studio.constants'
import { ReportsComponent } from './pages/reports/reports.component'
import { ReviewerComponent } from './pages/reviewer/reviewer.component'

const routes: Routes = [
  {
    path: '',
    component: FracStudioShellComponent,
    children: [
      { path: '', redirectTo: 'creator', pathMatch: 'full' },
      { path: 'reviewer', component: ReviewerComponent },
      { path: 'creator', component: CreatorBriefComponent },
      { path: 'creator/:id', component: CreatorDetailComponent },
      { path: 'my-fracs', component: MyFracsComponent },
      { path: 'reports', component: ReportsComponent, canActivate: [GeneralGuard], data: { requiredRoles: FRAC_STUDIO_REPORTS_ROLES } },
    ],
  },
]

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class FracStudioRoutingModule { }
