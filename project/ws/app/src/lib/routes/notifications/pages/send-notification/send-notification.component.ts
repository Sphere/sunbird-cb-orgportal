import { Component, ElementRef, HostListener, OnDestroy, OnInit } from '@angular/core'
import { AbstractControl, FormControl, FormGroup, ValidationErrors, Validators } from '@angular/forms'
import { ActivatedRoute, Router } from '@angular/router'
import { MatSnackBar } from '@angular/material/snack-bar'
import { EMPTY, Observable, Subject, merge } from 'rxjs'
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  exhaustMap,
  finalize,
  map,
  switchMap,
  takeUntil,
  tap,
} from 'rxjs/operators'
import {
  NOTIFICATION_KIND_CONFIG,
  NOTIFICATION_LIMITS,
  NOTIFICATION_ROUTES,
  NotificationKind,
  NotificationKindConfig,
  NotificationPageKind,
  TOKEN_NOTIFICATION_TYPES,
  TOKEN_PAGE_TEXT,
  USER_ID_CSV_HEADERS,
  USER_ID_SOURCES,
  UserIdSource,
} from '../../constants/notifications.constants'
import {
  NotificationApiService,
  NotificationItem,
  NotificationOrg,
  PartialList,
  TopicSendResult,
} from '../../services/notification-api.service'

type SearchableDropdown = 'org' | 'item' | 'position'

const SEARCH_INPUT_IDS: Record<SearchableDropdown, string> = {
  org: 'notificationOrgSearch',
  item: 'notificationItemSearch',
  position: 'notificationPositionSearch',
}

/**
 * User IDs typed into the token page: a JSON-style list (`["123", "456"]`) or ids separated by commas, spaces or
 * new lines. Brackets and quotes are ignored; blanks and repeats are dropped.
 */
export function parseUserIds(text: string): string[] {
  return Array.from(new Set((text || '').split(/[\s,[\]"']+/).filter(id => !!id)))
}

/** At least one user ID must be entered. */
function userIdsRequired(control: AbstractControl): ValidationErrors | null {
  return parseUserIds(control.value).length ? null : { required: true }
}

/** An uploaded file must have given at least one user ID. */
function fileUserIdsRequired(control: AbstractControl): ValidationErrors | null {
  return (control.value || []).length ? null : { required: true }
}

/** Splits one CSV line into cells, honouring quoted cells ("a, b") and escaped quotes (""). */
function splitCsvLine(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted && ch === '"' && line[i + 1] === '"') {
      cell += '"'
      i++
    } else if (ch === '"') {
      quoted = !quoted
    } else if (ch === ',' && !quoted) {
      cells.push(cell.trim())
      cell = ''
    } else {
      cell += ch
    }
  }
  cells.push(cell.trim())
  return cells
}

/**
 * User IDs from an uploaded CSV: the values of its UserID column (header UserID / userId / user_id / id, any case).
 * Other columns are ignored. Blank and NULL cells and repeats are dropped. Returns null when there is no such column.
 */
export function parseCsvUserIds(csv: string): string[] | null {
  const lines = (csv || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim())
  if (!lines.length) {
    return null
  }
  const headers = splitCsvLine(lines[0]).map(cell => cell.toLowerCase().replace(/[^a-z0-9]/g, ''))
  const column = headers.findIndex(header => USER_ID_CSV_HEADERS.includes(header))
  if (column < 0) {
    return null
  }
  const ids = lines.slice(1)
    .map(line => splitCsvLine(line)[column] || '')
    .filter(id => id && id.toUpperCase() !== 'NULL')
  return Array.from(new Set(ids))
}

/**
 * Send-notification screen shared by the Course, Competency, Program and Users (token) cards.
 * The route's `data.kind` picks the page: Course/Competency/Program go to topics (organisation, optionally per
 * position); the token page sends to typed user IDs, and its Type field picks the item list, labels and payload.
 */
@Component({
  selector: 'ws-app-send-notification',
  templateUrl: './send-notification.component.html',
  styleUrls: ['./send-notification.component.scss'],
  standalone: false,
})
export class SendNotificationComponent implements OnInit, OnDestroy {
  readonly form = new FormGroup({
    // Validators for orgId, itemId and userIdsText depend on the page and type — see applyValidators().
    orgId: new FormControl('', { nonNullable: true }),
    itemId: new FormControl('', { nonNullable: true }),
    // Optional multi-select: no position means the notification goes to the whole organisation.
    positions: new FormControl<string[]>([], { nonNullable: true }),
    // Token page only: what the notification is about, and the users to notify — typed ids or a CSV file's ids.
    tokenType: new FormControl<NotificationKind>('course', { nonNullable: true }),
    userIdSource: new FormControl<UserIdSource>('manual', { nonNullable: true }),
    userIdsText: new FormControl('', { nonNullable: true }),
    fileUserIds: new FormControl<string[]>([], { nonNullable: true }),
    // Message fields — prefilled with the kind's defaults in ngOnInit, editable by the admin.
    title: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] }),
    body: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] }),
    // Notification picture: prefilled with the selected item's logo, editable, optional.
    imageUrl: new FormControl('', { nonNullable: true, validators: Validators.pattern(/^\s*https?:\/\/\S+\s*$/) }),
  })

  kind: NotificationPageKind = 'course'
  config: NotificationKindConfig = NOTIFICATION_KIND_CONFIG.course
  readonly tokenTypes = TOKEN_NOTIFICATION_TYPES
  readonly userIdSources = USER_ID_SOURCES
  /** Name of the uploaded CSV, and the error from reading it (no UserID column, no ids, unreadable). */
  csvFileName = ''
  csvError = ''

  organisations: NotificationOrg[] = []
  items: NotificationItem[] = []
  filteredOrganisations: NotificationOrg[] = []
  filteredItems: NotificationItem[] = []

  /** Which searchable dropdown is open, if any. */
  openDropdown: SearchableDropdown | null = null
  orgSearch = ''
  itemSearch = ''
  positionSearch = ''
  /** Positions of the selected organisation — reloaded whenever the organisation changes. */
  positions: string[] = []
  filteredPositions: string[] = []
  /** The first OPTION_RENDER_LIMIT of the filtered list — what the panel actually draws. */
  visiblePositions: string[] = []
  loadingOrganisations = false
  loadingItems = false
  loadingPositions = false
  sending = false
  imageFailed = false

  /** Load failures, shown with a "Try again" link instead of a misleading "none found". */
  itemsError = false
  positionsError = false
  /** How much of each list was loaded. `*Total` is the server's count: matching courses, or the organisation's users. */
  itemsTotal = 0
  itemsTruncated = false
  /** Course list paging: the next page is loading, or loading it failed. */
  loadingMoreItems = false
  loadMoreItemsError = false
  orgUsersTotal = 0
  positionsTruncated = false

  /** Selections as a Set — the panel checks every row on each change, so lookups must be constant time. */
  selectedPositions = new Set<string>()

  readonly renderLimit = NOTIFICATION_LIMITS.OPTION_RENDER_LIMIT
  readonly positionsScanLimit = NOTIFICATION_LIMITS.POSITION_SCAN_MAX_USERS

  /** The chosen item, kept so it stays selected when a new course search replaces the list. */
  private pickedItem?: NotificationItem
  private readonly courseSearch$ = new Subject<string>()
  private readonly loadMoreCourses$ = new Subject<void>()
  private readonly retryItems$ = new Subject<void>()
  private readonly retryPositions$ = new Subject<void>()
  /** Stops the current item-list streams, so the token page can switch to another type's list. */
  private readonly itemsReset$ = new Subject<void>()
  private readonly destroy$ = new Subject<void>()

  constructor(
    private readonly notificationApi: NotificationApiService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly snackBar: MatSnackBar,
    private readonly elRef: ElementRef<HTMLElement>,
  ) { }

  /** Closes the open dropdown when the user clicks anywhere outside it. */
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.openDropdown) {
      return
    }
    const wrapper = this.elRef.nativeElement.querySelector(`[data-dropdown="${this.openDropdown}"]`)
    // composedPath() is captured when the click happens, so it still includes a button that the click itself
    // removed (e.g. "Clear" hides itself) — event.target would already be detached and look like an outside click.
    if (wrapper && !event.composedPath().includes(wrapper)) {
      this.closeDropdown()
    }
  }

  ngOnInit(): void {
    const kind = this.route.snapshot.data['kind'] as NotificationPageKind
    if (kind === 'token' || (kind && kind in NOTIFICATION_KIND_CONFIG)) {
      this.kind = kind
    }
    this.applyConfig()
    this.applyValidators()
    this.form.controls.positions.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(values => {
      this.selectedPositions = new Set(values)
    })
    this.resetForm()
    this.loadOrganisations()
    this.startItemLoading()
    // Token notifications go to typed user IDs; topic notifications can be narrowed to positions.
    if (this.isToken) {
      this.form.controls.tokenType.valueChanges.pipe(distinctUntilChanged(), takeUntil(this.destroy$))
        .subscribe(() => this.onTokenTypeChange())
      this.form.controls.userIdSource.valueChanges.pipe(distinctUntilChanged(), takeUntil(this.destroy$))
        .subscribe(() => this.applyValidators())
    } else {
      this.watchOrgForPositions()
    }
    this.form.controls.itemId.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.imageFailed = false
      this.form.controls.imageUrl.setValue(this.pictureUrlOf(this.selectedItem))
    })
    // A new Image URL gets a fresh load attempt in the preview, even if the previous one failed.
    this.form.controls.imageUrl.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.imageFailed = false
    })
  }

  ngOnDestroy(): void {
    this.destroy$.next()
    this.destroy$.complete()
  }

  get selectedItem(): NotificationItem | undefined {
    const id = this.form.controls.itemId.value
    if (!id) {
      return undefined
    }
    return this.items.find(i => i.identifier === id) || (this.pickedItem?.identifier === id ? this.pickedItem : undefined)
  }

  /** Picture in the preview card: the Image URL field when it holds a valid URL, else the selected item's own image. */
  get previewImage(): string {
    const control = this.form.controls.imageUrl
    const url = control.value.trim()
    return url && control.valid ? url : (this.selectedItem?.image || '')
  }

  /** The token page: sends to typed user IDs (send-by-token); its Type field picks what the notification is about. */
  get isToken(): boolean {
    return this.kind === 'token'
  }

  /** What the notification is about: the page's kind, or the Type field on the token page. */
  get itemKind(): NotificationKind {
    return this.kind === 'token' ? this.form.controls.tokenType.value : this.kind
  }

  /** Courses are too many to load at once, so the Course list is searched on the server. */
  get searchesOnServer(): boolean {
    return this.itemKind === 'course'
  }

  /** True for Program and Competency: their lists depend on the selected organisation. */
  get itemsNeedOrg(): boolean {
    return this.itemKind === 'program' || this.itemKind === 'competency'
  }

  /**
   * Competency or Program (topic or token page): picking an item is optional — without one the notification is about
   * all competencies / programs. On the token page the organisation then only fills the list.
   */
  get itemOptional(): boolean {
    return this.itemsNeedOrg
  }

  /** Topic pages always need an organisation; the token page shows it only to fill the Competency / Program list. */
  get showOrgField(): boolean {
    return !this.isToken || this.itemsNeedOrg
  }

  /** Text in the closed Course / Competency / Program field when nothing is selected. */
  get itemPlaceholderText(): string {
    if (this.itemsNeedOrg && !this.form.controls.orgId.value) {
      return this.itemOptional
        ? `All ${this.itemPlural} — select an organisation to pick one`
        : 'Select an organisation first'
    }
    if (this.loadingItems) {
      return 'Loading...'
    }
    return this.itemOptional ? `All ${this.itemPlural}` : `Select ${this.config.itemLabel}`
  }

  /** Name shown in the preview card. */
  get previewText(): string {
    if (this.selectedItem) {
      return this.selectedItem.name
    }
    return this.itemOptional ? `All ${this.itemPlural}` : `No ${this.config.itemLabel.toLowerCase()} selected`
  }

  /** True when the token page takes its user IDs from an uploaded CSV instead of the typed field. */
  get usesFile(): boolean {
    return this.form.controls.userIdSource.value === 'file'
  }

  /** User IDs as they will be sent: from the uploaded file, or parsed from the User IDs field. */
  get userIds(): string[] {
    return this.usesFile ? this.form.controls.fileUserIds.value : parseUserIds(this.form.controls.userIdsText.value)
  }

  /** Token page: reads the chosen CSV and keeps the ids of its UserID column for the send. */
  onCsvSelected(event: Event): void {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''  // lets the same file be picked again
    if (!file) {
      return
    }
    file.text().then(text => this.applyCsv(file.name, text), () => this.applyCsv(file.name, null))
  }

  /** Clears the uploaded file and its ids. */
  clearCsv(): void {
    this.csvFileName = ''
    this.csvError = ''
    this.form.controls.fileUserIds.setValue([])
  }

  /** Stores the ids found in an uploaded CSV, or why none could be taken from it. `text` is null when unreadable. */
  applyCsv(fileName: string, text: string | null): void {
    const ids = text === null ? null : parseCsvUserIds(text)
    this.csvFileName = fileName
    this.form.controls.fileUserIds.setValue(ids || [])
    this.form.controls.fileUserIds.markAsTouched()
    if (text === null) {
      this.csvError = `Could not read ${fileName}`
    } else if (!ids) {
      this.csvError = `${fileName} has no UserID column`
    } else {
      this.csvError = ids.length ? '' : `No user IDs found in ${fileName}`
    }
  }

  /** Hint under the User IDs field: how many will be sent, or how to enter them. */
  get userIdsHint(): string {
    const count = this.userIds.length
    if (!count) {
      return 'Separate IDs with commas, spaces or new lines'
    }
    return count === 1 ? '1 user ID' : `${count} user IDs`
  }

  /** "competencies" / "programs" — for the optional Competency / Program pick on the token page. */
  get itemPlural(): string {
    return this.itemKind === 'competency' ? 'competencies' : 'programs'
  }

  get selectedOrg(): NotificationOrg | undefined {
    const id = this.form.controls.orgId.value
    return this.organisations.find(o => o.id === id)
  }

  /** Text shown in the closed Position field. */
  get positionSummary(): string {
    const selected = this.form.controls.positions.value
    if (!selected.length) {
      return this.loadingPositions ? 'Loading...' : 'All positions'
    }
    // Long lists are cut off with an ellipsis by the field's CSS; the full list is in the tooltip.
    return selected.join(', ')
  }

  /** Count line shown at the top of the open Position panel. */
  get positionSelectionText(): string {
    const count = this.form.controls.positions.value.length
    return count ? `${count} selected` : 'None selected — sends to all positions'
  }

  get canSend(): boolean {
    return this.form.valid && !this.sending
  }

  toggleDropdown(key: SearchableDropdown): void {
    const needsOrg = key === 'position' || (key === 'item' && this.itemsNeedOrg)
    if (needsOrg && !this.form.controls.orgId.value) {
      return
    }
    if (this.openDropdown === key) {
      this.closeDropdown()
      return
    }
    this.openDropdown = key
    this.onSearch(key, '')
    setTimeout(() => (document.getElementById(SEARCH_INPUT_IDS[key]) as HTMLInputElement | null)?.focus(),
      NOTIFICATION_LIMITS.SEARCH_FOCUS_DELAY_MS)
  }

  closeDropdown(): void {
    this.openDropdown = null
  }

  onSearch(key: SearchableDropdown, term: string): void {
    const query = term.trim().toLowerCase()
    if (key === 'org') {
      this.orgSearch = term
      this.filteredOrganisations = this.organisations
        .filter(o => o.name.toLowerCase().includes(query) || o.id.toLowerCase().includes(query))
    } else if (key === 'item') {
      this.itemSearch = term
      if (this.searchesOnServer) {
        // The server filters courses; the results replace the list when they arrive.
        this.courseSearch$.next(term)
        return
      }
      this.filteredItems = this.items
        .filter(i => i.name.toLowerCase().includes(query) || i.identifier.toLowerCase().includes(query))
    } else {
      this.positionSearch = term
      this.filteredPositions = this.positions.filter(p => p.toLowerCase().includes(query))
      this.visiblePositions = this.filteredPositions.slice(0, this.renderLimit)
    }
  }

  selectOrg(id: string): void {
    this.form.controls.orgId.setValue(id)
    this.form.controls.orgId.markAsTouched()
    this.closeDropdown()
  }

  /** Picks an item; '' clears the pick (token page Competency / Program: back to "all"). */
  selectItem(id: string): void {
    this.pickedItem = this.items.find(i => i.identifier === id)
    this.form.controls.itemId.setValue(id)
    this.form.controls.itemId.markAsTouched()
    this.closeDropdown()
  }

  isPositionSelected(position: string): boolean {
    return this.selectedPositions.has(position)
  }

  /** Ticks or unticks a position; the panel stays open so several can be picked. */
  togglePosition(position: string): void {
    const selected = this.form.controls.positions.value
    this.form.controls.positions.setValue(
      this.selectedPositions.has(position) ? selected.filter(p => p !== position) : [...selected, position],
    )
  }

  clearPositions(): void {
    this.form.controls.positions.setValue([])
  }

  trackByItem(_index: number, item: NotificationItem): string {
    return item.identifier
  }

  trackByValue(_index: number, value: string): string {
    return value
  }

  /** Loads the next page of courses when the Course panel is scrolled near its end. */
  onItemsPanelScroll(event: Event): void {
    if (!this.searchesOnServer || !this.itemsTruncated || this.loadingItems || this.loadingMoreItems || this.loadMoreItemsError) {
      return
    }
    const panel = event.target as HTMLElement
    const distanceToEnd = panel.scrollHeight - panel.scrollTop - panel.clientHeight
    if (distanceToEnd <= NOTIFICATION_LIMITS.SCROLL_LOAD_THRESHOLD_PX) {
      this.loadMoreCourses$.next()
    }
  }

  /** Retries a failed next-page load. */
  retryLoadMoreItems(): void {
    this.loadMoreItemsError = false
    this.loadMoreCourses$.next()
  }

  /** Re-runs a list load that failed. */
  retry(list: 'item' | 'position'): void {
    if (list === 'position') {
      this.retryPositions$.next()
    } else if (this.searchesOnServer || this.itemsNeedOrg) {
      this.retryItems$.next()
    } else {
      this.loadItems()
    }
  }

  back(): void {
    this.router.navigateByUrl(NOTIFICATION_ROUTES.DASHBOARD)
  }

  send(): void {
    const item = this.selectedItem
    if (!this.canSend) {
      return
    }
    if (this.isToken) {
      if (item || this.itemOptional) {
        this.sendToUsers(item)
      }
      return
    }
    const org = this.selectedOrg
    if (!org || (!item && !this.itemOptional)) {
      return
    }
    this.sending = true
    const { positions, title, body, imageUrl } = this.form.getRawValue()
    this.notificationApi.sendNotification(this.itemKind, {
      orgId: org.id,
      ...(item ? { item } : {}),
      title: title.trim(),
      body: body.trim(),
      positions,
      ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : {}),
    }).pipe(
      finalize(() => { this.sending = false }),
      takeUntil(this.destroy$),
    ).subscribe({
      next: results => this.reportSendResults(results),
      error: () => {
        this.snackBar.open('Failed to send notification. Please try again.', 'Close', {
          duration: NOTIFICATION_LIMITS.SNACKBAR_DURATION_MS,
        })
      },
    })
  }

  /** Token page: one send-by-token call to the typed or uploaded user IDs. No item (Competency / Program only) means "all". */
  private sendToUsers(item: NotificationItem | undefined): void {
    const duration = NOTIFICATION_LIMITS.SNACKBAR_DURATION_MS
    const userIds = this.userIds
    const { title, body, imageUrl } = this.form.getRawValue()
    this.sending = true
    this.notificationApi.sendTokenNotification(this.itemKind, {
      ...(item ? { item } : {}),
      userIds,
      title: title.trim(),
      body: body.trim(),
      ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : {}),
    }).pipe(
      finalize(() => { this.sending = false }),
      takeUntil(this.destroy$),
    ).subscribe({
      next: () => {
        const target = userIds.length === 1 ? '1 user' : `${userIds.length} users`
        this.snackBar.open(`Notification sent to ${target}`, 'Close', { duration })
        this.resetForm()
      },
      error: () => {
        this.snackBar.open('Failed to send notification. Please try again.', 'Close', { duration })
      },
    })
  }

  /** All sent: confirm and clear the form. Some failed: say which, and keep the form so they can be retried. */
  private reportSendResults(results: TopicSendResult[]): void {
    const failed = results.filter(r => !r.success)
    const duration = NOTIFICATION_LIMITS.SNACKBAR_DURATION_MS
    if (!failed.length) {
      const target = results.length > 1 ? ` to ${results.length} positions` : ''
      this.snackBar.open(`Notification sent${target}`, 'Close', { duration })
      this.resetForm()
      return
    }
    if (failed.length === results.length) {
      this.snackBar.open('Failed to send notification. Please try again.', 'Close', { duration })
      return
    }
    const failedNames = failed.map(r => r.position || r.topic).join(', ')
    this.snackBar.open(`Sent to ${results.length - failed.length} of ${results.length} positions. Failed: ${failedNames}`,
      'Close', { duration: duration * 2 })
    // Keep only the failed positions ticked, so pressing Send again retries just those.
    this.form.controls.positions.setValue(failed.map(r => r.position).filter((p): p is string => !!p))
  }

  /** Restores the default message for this kind (or token type). Used on load, after a send, and by "Reset message". */
  resetMessage(): void {
    this.form.patchValue({
      title: this.config.defaultTitle,
      body: this.config.defaultBody,
      imageUrl: this.pictureUrlOf(this.selectedItem),
    })
  }

  /**
   * The item's image as the notification picture, only when it is a full http(s) URL. A competency's logo is a
   * mobile-app asset path (assets/icons/...) — fine in actionData, but not a picture URL FCM can load.
   */
  private pictureUrlOf(item: NotificationItem | undefined): string {
    const image = item?.image || ''
    return /^https?:\/\//i.test(image) ? image : ''
  }

  /** Clears the form after a send; the token page keeps its Type. */
  private resetForm(): void {
    const { tokenType, userIdSource } = this.form.controls
    this.form.reset({
      orgId: '', itemId: '', positions: [], userIdsText: '', fileUserIds: [],
      tokenType: tokenType.value, userIdSource: userIdSource.value,
    })
    this.csvFileName = ''
    this.csvError = ''
    this.resetMessage()
  }

  /** Labels, icon and default message: the page's kind, or on the token page the selected type under the page heading. */
  private applyConfig(): void {
    this.config = this.isToken
      ? { ...NOTIFICATION_KIND_CONFIG[this.itemKind], ...TOKEN_PAGE_TEXT }
      : NOTIFICATION_KIND_CONFIG[this.itemKind]
  }

  /**
   * Topic pages need an organisation (it is the topic). Every page needs an item except Competency / Program.
   * The token page needs user IDs; its organisation is optional (it only fills the Competency / Program list).
   */
  private applyValidators(): void {
    const { orgId, itemId, userIdsText, fileUserIds } = this.form.controls
    orgId.setValidators(this.isToken ? null : Validators.required)
    itemId.setValidators(this.itemOptional ? null : Validators.required)
    // Token page: user IDs come from the typed field or the uploaded file, whichever "User IDs from" picks.
    userIdsText.setValidators(this.isToken && !this.usesFile ? userIdsRequired : null)
    fileUserIds.setValidators(this.isToken && this.usesFile ? fileUserIdsRequired : null)
    // No events: an orgId change event would reload the organisation-dependent lists.
    for (const control of [orgId, itemId, userIdsText, fileUserIds]) {
      control.updateValueAndValidity({ emitEvent: false })
    }
  }

  /** Token page: a new Type swaps the item list, labels, validation and default message. */
  private onTokenTypeChange(): void {
    this.closeDropdown()
    this.form.controls.itemId.setValue('')
    this.pickedItem = undefined
    this.applyConfig()
    this.applyValidators()
    this.startItemLoading()
    this.resetMessage()
  }

  /**
   * (Re)starts loading the item list for the current kind, ending any earlier list's streams first.
   * Programs and competencies belong to an organisation, so they load for the selected one and again whenever it
   * changes. Courses are searched on the server as the admin types; certificate competencies are one list loaded now.
   */
  private startItemLoading(): void {
    this.itemsReset$.next()
    this.items = []
    this.filteredItems = []
    this.itemSearch = ''
    this.itemsError = false
    this.itemsTotal = 0
    this.itemsTruncated = false
    this.loadingItems = false
    this.loadingMoreItems = false
    this.loadMoreItemsError = false
    if (this.itemsNeedOrg) {
      this.watchOrgForItems()
      // Load for an organisation that is already selected (the token page keeps it when the Type changes).
      this.retryItems$.next()
    } else if (this.searchesOnServer) {
      this.watchCourseSearch()
    } else {
      this.loadItems()
    }
  }

  private loadOrganisations(): void {
    this.loadingOrganisations = true
    this.notificationApi.getOrganisations().pipe(
      finalize(() => { this.loadingOrganisations = false }),
      takeUntil(this.destroy$),
    ).subscribe({
      next: organisations => {
        this.organisations = organisations
        this.onSearch('org', this.orgSearch)
      },
      error: () => {
        this.organisations = []
        this.filteredOrganisations = []
      },
    })
  }

  /** Reloads the Program / Competency list each time the organisation changes. */
  private watchOrgForItems(): void {
    this.reloadOnOrgChange({
      clear: () => {
        this.form.controls.itemId.setValue('')
        this.items = []
        this.filteredItems = []
        this.itemSearch = ''
      },
      load: orgId => this.itemKind === 'competency'
        ? this.notificationApi.getOrgCompetencies(orgId)
        : this.notificationApi.getPrograms(orgId),
      apply: items => {
        this.items = items
        this.onSearch('item', this.itemSearch)
      },
      setLoading: loading => { this.loadingItems = loading },
      setError: error => { this.itemsError = error },
      retry$: this.retryItems$,
      stop$: this.itemsReset$,
    })
  }

  /**
   * Course list: searched and paged on the server. Each search (debounced) loads the first page and replaces the
   * list; scrolling near the end loads the next page and appends it. A newer search cancels the older one and its
   * paging, and only one next-page request runs at a time.
   */
  private watchCourseSearch(): void {
    merge(
      this.courseSearch$.pipe(
        debounceTime(NOTIFICATION_LIMITS.SEARCH_DEBOUNCE_MS),
        map(term => term.trim()),
        distinctUntilChanged(),
      ),
      this.retryItems$.pipe(map(() => this.itemSearch.trim())),
    ).pipe(
      switchMap(term => {
        this.loadingItems = true
        this.itemsError = false
        this.loadingMoreItems = false
        this.loadMoreItemsError = false
        return this.notificationApi.getCourses(term).pipe(
          tap(firstPage => {
            this.loadingItems = false
            this.setCourses(firstPage.items, firstPage)
          }),
          switchMap(() => this.loadMoreCourses$.pipe(
            exhaustMap(() => {
              this.loadingMoreItems = true
              return this.notificationApi.getCourses(term, this.items.length).pipe(
                tap(page => this.setCourses([...this.items, ...page.items], page)),
                catchError(() => {
                  this.loadMoreItemsError = true
                  return EMPTY
                }),
                finalize(() => { this.loadingMoreItems = false }),
              )
            }),
          )),
          catchError(() => {
            this.loadingItems = false
            this.itemsError = true
            this.setCourses([], { total: 0, truncated: false })
            return EMPTY
          }),
        )
      }),
      takeUntil(merge(this.destroy$, this.itemsReset$)),
    ).subscribe()
    this.courseSearch$.next('')
  }

  /** Puts a course list in place. New courses published while paging can shift offsets, so ids are de-duplicated. */
  private setCourses(items: NotificationItem[], page: Pick<PartialList<NotificationItem>, 'total' | 'truncated'>): void {
    this.items = Array.from(new Map(items.map(item => [item.identifier, item])).values())
    this.filteredItems = this.items
    this.itemsTotal = page.total
    this.itemsTruncated = page.truncated
  }

  /** Certificate: a certificate is for a competency, so it lists every competency (one short list). */
  private loadItems(): void {
    this.loadingItems = true
    this.itemsError = false
    this.notificationApi.getCompetencies().pipe(
      finalize(() => { this.loadingItems = false }),
      takeUntil(merge(this.destroy$, this.itemsReset$)),
    ).subscribe({
      next: items => {
        this.items = items
        this.onSearch('item', this.itemSearch)
      },
      error: () => {
        this.items = []
        this.filteredItems = []
        this.itemsError = true
      },
    })
  }

  /** Reloads the Position list each time the organisation changes. */
  private watchOrgForPositions(): void {
    this.reloadOnOrgChange({
      clear: () => {
        this.form.controls.positions.setValue([])
        this.positions = []
        this.filteredPositions = []
        this.visiblePositions = []
        this.positionSearch = ''
        this.positionsTruncated = false
      },
      load: orgId => this.notificationApi.getPositions(orgId),
      apply: list => {
        this.positions = list.items
        this.orgUsersTotal = list.total
        this.positionsTruncated = list.truncated
        this.onSearch('position', this.positionSearch)
      },
      setLoading: loading => { this.loadingPositions = loading },
      setError: error => { this.positionsError = error },
      retry$: this.retryPositions$,
    })
  }

  /**
   * Shared wiring for lists that depend on the organisation: clear on every change, then load for the new one;
   * `retry$` reloads for the current organisation. switchMap means a newer selection cancels the older load.
   * A failed load sets the error flag, so the page offers "Try again" rather than claiming the list is empty.
   */
  private reloadOnOrgChange<T>(opts: {
    clear: () => void
    load: (orgId: string) => Observable<T>
    apply: (result: T) => void
    setLoading: (loading: boolean) => void
    setError: (error: boolean) => void
    retry$: Observable<void>
    /** Ends the stream early (besides on destroy). */
    stop$?: Observable<void>
  }): void {
    merge(
      this.form.controls.orgId.valueChanges.pipe(distinctUntilChanged(), tap(() => opts.clear())),
      opts.retry$.pipe(map(() => this.form.controls.orgId.value)),
    ).pipe(
      tap(() => opts.setError(false)),
      switchMap(orgId => {
        if (!orgId) {
          opts.setLoading(false)
          return EMPTY
        }
        opts.setLoading(true)
        return opts.load(orgId).pipe(
          catchError(() => {
            opts.setLoading(false)
            opts.setError(true)
            return EMPTY
          }),
        )
      }),
      takeUntil(opts.stop$ ? merge(this.destroy$, opts.stop$) : this.destroy$),
    ).subscribe(result => {
      opts.apply(result)
      opts.setLoading(false)
    })
  }
}
