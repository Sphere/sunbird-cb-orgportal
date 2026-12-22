import { Component } from '@angular/core'
import { GeneralGuard } from '../../../../../../../../../src/app/guards/general.guard'
import { FRAC_STUDIO_REPORTS_ROLES, FRAC_STUDIO_ROUTES } from '../../constants/frac-studio.constants'

/** Page frame: title, the tabs (Reports only for FRAC_STUDIO_REPORTS_ROLES), and the routed tab content. */
@Component({
  selector: 'ws-app-frac-studio-shell',
  templateUrl: './frac-studio-shell.component.html',
  styleUrls: ['./frac-studio-shell.component.scss'],
  standalone: false,
})
export class FracStudioShellComponent {
  readonly tabs: { label: string, link: string }[]

  // The guard, not ConfigurationsService: WidgetResolverModule gives everything under /app/home an empty copy of that
  constructor(guard: GeneralGuard) {
    this.tabs = [
      { label: 'Create FRAC', link: FRAC_STUDIO_ROUTES.creator },
      { label: 'Review FRAC', link: FRAC_STUDIO_ROUTES.reviewer },
      { label: 'My FRACs', link: FRAC_STUDIO_ROUTES.myFracs },
      ...(guard.hasRole(FRAC_STUDIO_REPORTS_ROLES) ? [{ label: 'Reports', link: FRAC_STUDIO_ROUTES.reports }] : []),
    ]
  }
}
