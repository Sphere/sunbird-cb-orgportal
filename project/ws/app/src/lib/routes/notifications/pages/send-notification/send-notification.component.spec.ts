import { NO_ERRORS_SCHEMA } from '@angular/core'
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing'
import { ReactiveFormsModule } from '@angular/forms'
import { ActivatedRoute, Router } from '@angular/router'
import { MatSnackBar } from '@angular/material/snack-bar'
import { of, throwError } from 'rxjs'
import { createSpyObj } from '../../../../../../../../../src/test-utils/create-spy-obj'
import {
  NOTIFICATION_KIND_CONFIG,
  NOTIFICATION_LIMITS,
  NOTIFICATION_ROUTES,
  NotificationPageKind,
  TOKEN_PAGE_TEXT,
} from '../../constants/notifications.constants'
import {
  NotificationApiService,
  NotificationItem,
  NotificationOrg,
  PartialList,
} from '../../services/notification-api.service'
import { SendNotificationComponent, parseUserIds } from './send-notification.component'

describe('SendNotificationComponent', () => {
  let component: SendNotificationComponent
  let fixture: ComponentFixture<SendNotificationComponent>
  let api: jest.Mocked<NotificationApiService>
  let router: jest.Mocked<Router>
  let snackBar: jest.Mocked<MatSnackBar>

  const orgs: NotificationOrg[] = [{ id: 'org1', name: 'Alpha Org' }, { id: 'org2', name: 'Beta Org' }]
  const items: NotificationItem[] = [
    { identifier: 'do_1', name: 'Course One', image: 'https://img/1.png' },
    { identifier: 'do_2', name: 'Course Two', image: '' },
  ]
  /** A complete (not truncated) list, as the paged API calls return it. */
  const page = <T>(list: T[]): PartialList<T> => ({ items: list, total: list.length, truncated: false })

  const setup = (kind?: NotificationPageKind) => {
    api = createSpyObj<NotificationApiService>('NotificationApiService', [
      'getOrganisations', 'getCourses', 'getCompetencies', 'getOrgCompetencies', 'getPrograms', 'getPositions',
      'sendNotification', 'sendTokenNotification',
    ])
    api.getOrganisations.mockReturnValue(of(orgs))
    api.getCourses.mockReturnValue(of(page(items)))
    api.getCompetencies.mockReturnValue(of(items))
    api.getOrgCompetencies.mockReturnValue(of(items))
    api.getPrograms.mockReturnValue(of(items))
    api.getPositions.mockReturnValue(of(page(['ANM', 'GNM'])))
    router = createSpyObj<Router>('Router', ['navigateByUrl'])
    snackBar = createSpyObj<MatSnackBar>('MatSnackBar', ['open'])

    TestBed.configureTestingModule({
      declarations: [SendNotificationComponent],
      imports: [ReactiveFormsModule],
      providers: [
        { provide: NotificationApiService, useValue: api },
        { provide: Router, useValue: router },
        { provide: MatSnackBar, useValue: snackBar },
        { provide: ActivatedRoute, useValue: { snapshot: { data: kind ? { kind } : {} } } },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
    // The template is not under test here; an empty one keeps the spec independent of its markup.
    TestBed.overrideTemplate(SendNotificationComponent, '<div data-dropdown="org"><span id="inside"></span></div>')
    fixture = TestBed.createComponent(SendNotificationComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  }

  const fillTopicForm = () => {
    component.selectOrg('org1')
    component.selectItem('do_1')
  }

  describe('course (default kind)', () => {
    // The Course list is searched on the server after a debounce, so the first page arrives once it has passed.
    beforeEach(fakeAsync(() => {
      setup('course')
      tick(NOTIFICATION_LIMITS.SEARCH_DEBOUNCE_MS)
    }))

    it('should load organisations and courses, and prefill the default message', () => {
      expect(component.kind).toBe('course')
      expect(component.config).toBe(NOTIFICATION_KIND_CONFIG.course)
      expect(component.organisations).toEqual(orgs)
      expect(component.filteredOrganisations).toEqual(orgs)
      expect(component.items).toEqual(items)
      expect(component.form.controls.title.value).toBe(NOTIFICATION_KIND_CONFIG.course.defaultTitle)
      expect(component.form.controls.body.value).toBe(NOTIFICATION_KIND_CONFIG.course.defaultBody)
      expect(component.loadingOrganisations).toBe(false)
      expect(component.loadingItems).toBe(false)
    })

    it('should prefill the image from the selected item and reset imageFailed', () => {
      component.imageFailed = true
      component.selectItem('do_1')
      expect(component.form.controls.imageUrl.value).toBe('https://img/1.png')
      expect(component.imageFailed).toBe(false)
      component.selectItem('do_2')
      expect(component.form.controls.imageUrl.value).toBe('')
    })

    it('previewImage should follow a valid Image URL, fall back to the item image, and retry a failed image on edit', () => {
      component.selectItem('do_1')
      expect(component.previewImage).toBe('https://img/1.png')

      component.form.controls.imageUrl.setValue(' https://img/custom.png ')
      expect(component.previewImage).toBe('https://img/custom.png')

      component.imageFailed = true
      component.form.controls.imageUrl.setValue('https://img/oth')
      expect(component.imageFailed).toBe(false)

      component.form.controls.imageUrl.setValue('not a url')
      expect(component.previewImage).toBe('https://img/1.png')
      component.form.controls.imageUrl.setValue('')
      expect(component.previewImage).toBe('https://img/1.png')
    })

    it('should load positions when an organisation is picked and clear them when it changes', () => {
      component.selectOrg('org1')
      expect(api.getPositions).toHaveBeenCalledWith('org1')
      expect(component.positions).toEqual(['ANM', 'GNM'])
      expect(component.loadingPositions).toBe(false)

      component.togglePosition('ANM')
      component.selectOrg('org2')
      expect(component.form.controls.positions.value).toEqual([])
    })

    it('should leave positions empty when loading them fails', () => {
      api.getPositions.mockReturnValue(throwError(() => new Error('x')))
      component.selectOrg('org1')
      expect(component.positions).toEqual([])
      expect(component.loadingPositions).toBe(false)
    })

    it('should not load positions when the organisation is cleared', () => {
      component.selectOrg('org1')
      api.getPositions.mockClear()
      component.selectOrg('')
      expect(api.getPositions).not.toHaveBeenCalled()
      expect(component.loadingPositions).toBe(false)
    })

    it('should expose selected org and item', () => {
      fillTopicForm()
      expect(component.selectedOrg).toEqual(orgs[0])
      expect(component.selectedItem).toEqual(items[0])
    })

    it('should show the item placeholder for course', () => {
      expect(component.itemPlaceholderText).toBe('Select Course')
      component.loadingItems = true
      expect(component.itemPlaceholderText).toBe('Loading...')
    })

    it('should summarise positions', () => {
      expect(component.positionSummary).toBe('All positions')
      expect(component.positionSelectionText).toBe('None selected — sends to all positions')
      component.loadingPositions = true
      expect(component.positionSummary).toBe('Loading...')
      component.togglePosition('ANM')
      component.togglePosition('GNM')
      expect(component.positionSummary).toBe('ANM, GNM')
      expect(component.positionSelectionText).toBe('2 selected')
      expect(component.isPositionSelected('ANM')).toBe(true)
      component.togglePosition('ANM')
      expect(component.isPositionSelected('ANM')).toBe(false)
      component.clearPositions()
      expect(component.form.controls.positions.value).toEqual([])
    })

    it.each([
      { key: 'org' as const, term: 'beta', field: 'filteredOrganisations' as const, expected: [orgs[1]] },
      { key: 'org' as const, term: 'ORG1', field: 'filteredOrganisations' as const, expected: [orgs[0]] },
    ])('onSearch($key, "$term") should filter $field', ({ key, term, field, expected }) => {
      component.onSearch(key, term)
      expect(component[field]).toEqual(expected)
    })

    it('onSearch(item) should search courses on the server once typing pauses, and replace the list', fakeAsync(() => {
      const found = [{ identifier: 'do_9', name: 'Nursing basics', image: '' }]
      api.getCourses.mockClear()
      api.getCourses.mockReturnValue(of(page(found)))

      component.onSearch('item', 'nur')
      component.onSearch('item', ' nursing ')
      expect(api.getCourses).not.toHaveBeenCalled()
      tick(NOTIFICATION_LIMITS.SEARCH_DEBOUNCE_MS)

      expect(api.getCourses).toHaveBeenCalledTimes(1)
      expect(api.getCourses).toHaveBeenCalledWith('nursing')
      expect(component.itemSearch).toBe(' nursing ')
      expect(component.items).toEqual(found)
      expect(component.filteredItems).toEqual(found)
    }))

    it('onSearch should filter positions', () => {
      component.selectOrg('org1')
      component.onSearch('position', 'gn')
      expect(component.filteredPositions).toEqual(['GNM'])
      expect(component.positionSearch).toBe('gn')
    })

    describe('dropdowns', () => {
      it('should not open org-dependent dropdowns before an organisation is picked', () => {
        component.toggleDropdown('position')
        expect(component.openDropdown).toBeNull()
      })

      it('should open, focus the search box after a delay, and close on a second toggle', fakeAsync(() => {
        const input = document.createElement('input')
        input.id = 'notificationOrgSearch'
        document.body.appendChild(input)
        const focusSpy = jest.spyOn(input, 'focus')

        component.toggleDropdown('org')
        expect(component.openDropdown).toBe('org')
        tick(NOTIFICATION_LIMITS.SEARCH_FOCUS_DELAY_MS)
        expect(focusSpy).toHaveBeenCalled()

        component.toggleDropdown('org')
        expect(component.openDropdown).toBeNull()
        input.remove()
      }))

      it('should open the position dropdown once an organisation is picked', fakeAsync(() => {
        component.selectOrg('org1')
        component.toggleDropdown('position')
        expect(component.openDropdown).toBe('position')
        tick(NOTIFICATION_LIMITS.SEARCH_FOCUS_DELAY_MS)
      }))

      type Dropdown = SendNotificationComponent['openDropdown']
      it.each<{ scenario: string, open: Dropdown, inside: boolean, expected: Dropdown }>([
        { scenario: 'close the dropdown on an outside click', open: 'org', inside: false, expected: null },
        { scenario: 'keep the dropdown open on an inside click', open: 'org', inside: true, expected: 'org' },
        { scenario: 'do nothing when no dropdown is open', open: null, inside: false, expected: null },
        { scenario: 'do nothing when the open dropdown has no wrapper', open: 'item', inside: false, expected: 'item' },
      ])('onDocumentClick should $scenario', ({ open, inside, expected }) => {
        component.openDropdown = open
        const inner: HTMLElement = fixture.nativeElement.querySelector('#inside')
        const path = inside ? [inner, inner.parentElement, document.body] : [document.body]
        component.onDocumentClick({ composedPath: () => path } as unknown as MouseEvent)
        expect(component.openDropdown).toBe(expected)
      })
    })

    it('back should go to the dashboard', () => {
      component.back()
      expect(router.navigateByUrl).toHaveBeenCalledWith(NOTIFICATION_ROUTES.DASHBOARD)
    })

    it('resetMessage should restore defaults and the item image', () => {
      fillTopicForm()
      component.form.patchValue({ title: 'x', body: 'y', imageUrl: '' })
      component.resetMessage()
      expect(component.form.controls.title.value).toBe(NOTIFICATION_KIND_CONFIG.course.defaultTitle)
      expect(component.form.controls.imageUrl.value).toBe('https://img/1.png')
    })

    describe('send', () => {
      it('should do nothing when the form is invalid', () => {
        component.send()
        expect(api.sendNotification).not.toHaveBeenCalled()
        expect(component.canSend).toBe(false)
      })

      it('should send to the organisation, confirm and reset the form', () => {
        api.sendNotification.mockReturnValue(of([{ topic: 'org1', position: null, success: true }]))
        fillTopicForm()
        component.form.patchValue({ title: ' Title ', body: ' Body ', imageUrl: ' https://img/x.png ' })
        expect(component.canSend).toBe(true)

        component.send()

        expect(api.sendNotification).toHaveBeenCalledWith('course', {
          orgId: 'org1', item: items[0], title: 'Title', body: 'Body', positions: [], imageUrl: 'https://img/x.png',
        })
        expect(snackBar.open).toHaveBeenCalledWith('Notification sent', 'Close', expect.any(Object))
        expect(component.form.controls.orgId.value).toBe('')
        expect(component.sending).toBe(false)
      })

      it('should omit an empty image and report a multi-position success', () => {
        api.sendNotification.mockReturnValue(of([
          { topic: 'org1_ANM', position: 'ANM', success: true },
          { topic: 'org1_GNM', position: 'GNM', success: true },
        ]))
        fillTopicForm()
        component.togglePosition('ANM')
        component.togglePosition('GNM')
        component.form.controls.imageUrl.setValue('')

        component.send()

        expect('imageUrl' in api.sendNotification.mock.calls[0][1]).toBe(false)
        expect(snackBar.open).toHaveBeenCalledWith('Notification sent to 2 positions', 'Close', expect.any(Object))
      })

      it('should report a full failure and keep the form', () => {
        api.sendNotification.mockReturnValue(of([{ topic: 'org1', position: null, success: false }]))
        fillTopicForm()
        component.send()
        expect(snackBar.open).toHaveBeenCalledWith('Failed to send notification. Please try again.', 'Close', expect.any(Object))
        expect(component.form.controls.orgId.value).toBe('org1')
      })

      it('should report a partial failure and keep only the failed positions ticked', () => {
        api.sendNotification.mockReturnValue(of([
          { topic: 'org1_ANM', position: 'ANM', success: true },
          { topic: 'org1_GNM', position: 'GNM', success: false },
        ]))
        fillTopicForm()
        component.togglePosition('ANM')
        component.togglePosition('GNM')

        component.send()

        expect(snackBar.open).toHaveBeenCalledWith('Sent to 1 of 2 positions. Failed: GNM', 'Close',
          { duration: NOTIFICATION_LIMITS.SNACKBAR_DURATION_MS * 2 })
        expect(component.form.controls.positions.value).toEqual(['GNM'])
      })

      it('should show an error when the send call fails', () => {
        api.sendNotification.mockReturnValue(throwError(() => new Error('x')))
        fillTopicForm()
        component.send()
        expect(snackBar.open).toHaveBeenCalledWith('Failed to send notification. Please try again.', 'Close', expect.any(Object))
        expect(component.sending).toBe(false)
      })
    })

    it('should stop listening after destroy', () => {
      fixture.destroy()
      api.getPositions.mockClear()
      component.form.controls.orgId.setValue('org2')
      expect(api.getPositions).not.toHaveBeenCalled()
    })
  })

  describe('route kind', () => {
    it('should fall back to course when the route has no kind', fakeAsync(() => {
      setup()
      tick(NOTIFICATION_LIMITS.SEARCH_DEBOUNCE_MS)
      expect(component.kind).toBe('course')
      expect(api.getCourses).toHaveBeenCalledWith('')
    }))

    it("should load the picked organisation's competencies for the competency kind", () => {
      setup('competency')
      expect(component.config).toBe(NOTIFICATION_KIND_CONFIG.competency)
      expect(component.itemsNeedOrg).toBe(true)
      expect(api.getOrgCompetencies).not.toHaveBeenCalled()
      expect(component.itemOptional).toBe(true)
      expect(component.itemPlaceholderText).toBe('All competencies — select an organisation to pick one')

      component.selectOrg('org1')
      expect(api.getOrgCompetencies).toHaveBeenCalledWith('org1')
      expect(api.getCompetencies).not.toHaveBeenCalled()
      expect(component.items).toEqual(items)
    })
  })

  describe('load failures', () => {
    it('should clear organisations and items when their loads fail', fakeAsync(() => {
      setup('course')
      api.getOrganisations.mockReturnValue(throwError(() => new Error('x')))
      api.getCourses.mockReturnValue(throwError(() => new Error('x')))
      component.ngOnInit()
      tick(NOTIFICATION_LIMITS.SEARCH_DEBOUNCE_MS)
      expect(component.organisations).toEqual([])
      expect(component.filteredOrganisations).toEqual([])
      expect(component.items).toEqual([])
      expect(component.filteredItems).toEqual([])
      expect(component.itemsError).toBe(true)
    }))
  })

  describe('program kind', () => {
    beforeEach(() => setup('program'))

    it('should wait for an organisation before loading programs', () => {
      expect(api.getPrograms).not.toHaveBeenCalled()
      expect(component.itemsNeedOrg).toBe(true)
      expect(component.itemPlaceholderText).toBe('All programs — select an organisation to pick one')
      component.toggleDropdown('item')
      expect(component.openDropdown).toBeNull()
    })

    it.each([
      { term: 'two', expected: [items[1]] },
      { term: 'DO_1', expected: [items[0]] },
    ])('onSearch(item, "$term") should filter the loaded programs by name or id', ({ term, expected }) => {
      component.selectOrg('org1')
      component.onSearch('item', term)
      expect(component.filteredItems).toEqual(expected)
    })

    it('should load programs for the picked organisation and clear the item on change', () => {
      component.selectOrg('org1')
      expect(api.getPrograms).toHaveBeenCalledWith('org1')
      expect(component.items).toEqual(items)
      expect(component.itemPlaceholderText).toBe('All programs')

      component.selectItem('do_1')
      component.selectOrg('org2')
      expect(component.form.controls.itemId.value).toBe('')
    })
  })

  describe('parseUserIds', () => {
    it.each([
      { text: '["1232432", "432423", "32234"]', expected: ['1232432', '432423', '32234'] },
      { text: '1232432, 432423\n32234  1232432', expected: ['1232432', '432423', '32234'] },
      { text: "['a-1','b-2']", expected: ['a-1', 'b-2'] },
      { text: '  [ ] , ', expected: [] },
    ])('should parse $text', ({ text, expected }) => {
      expect(parseUserIds(text)).toEqual(expected)
    })
  })

  describe('token kind', () => {
    // Type starts on Course, whose list is searched on the server after the debounce.
    beforeEach(fakeAsync(() => {
      setup('token')
      tick(NOTIFICATION_LIMITS.SEARCH_DEBOUNCE_MS)
    }))

    const setType = (type: 'course' | 'competency' | 'program' | 'certificate') => {
      component.form.controls.tokenType.setValue(type)
    }
    const enterUsers = (text = '["u1", "u2"]') => component.form.controls.userIdsText.setValue(text)

    it('should open on Course: token heading, no organisation field, no positions', () => {
      expect(component.isToken).toBe(true)
      expect(component.itemKind).toBe('course')
      expect(component.config.pageTitle).toBe(TOKEN_PAGE_TEXT.pageTitle)
      expect(component.config.itemLabel).toBe('Course')
      expect(component.showOrgField).toBe(false)
      expect(api.getCourses).toHaveBeenCalledWith('')
      expect(component.items).toEqual(items)
      component.selectOrg('org1')
      expect(api.getPositions).not.toHaveBeenCalled()
    })

    it('should require a course and at least one user ID, but no organisation', () => {
      enterUsers()
      expect(component.canSend).toBe(false)
      component.selectItem('do_1')
      expect(component.canSend).toBe(true)
      enterUsers('  ')
      expect(component.form.controls.userIdsText.invalid).toBe(true)
      expect(component.userIdsHint).toBe('Separate IDs with commas, spaces or new lines')
      enterUsers('a, b, a')
      expect(component.userIdsHint).toBe('2 user IDs')
    })

    it('should send a course to the typed users and keep the type after the form resets', () => {
      api.sendTokenNotification.mockReturnValue(of({}))
      component.selectItem('do_1')
      enterUsers('["u1", "u2", "u1"]')
      component.form.patchValue({ title: ' T ', body: ' B ' })

      component.send()

      expect(api.sendTokenNotification).toHaveBeenCalledWith('course', {
        item: items[0], userIds: ['u1', 'u2'], title: 'T', body: 'B', imageUrl: 'https://img/1.png',
      })
      expect(api.sendNotification).not.toHaveBeenCalled()
      expect(snackBar.open).toHaveBeenCalledWith('Notification sent to 2 users', 'Close', expect.any(Object))
      expect(component.form.controls.userIdsText.value).toBe('')
      expect(component.form.controls.tokenType.value).toBe('course')
    })

    it('should make Competency optional and send the generic payload when nothing is picked', () => {
      api.sendTokenNotification.mockReturnValue(of({}))
      setType('competency')

      expect(component.config.itemLabel).toBe('Competency')
      expect(component.config.defaultBody).toBe(NOTIFICATION_KIND_CONFIG.competency.defaultBody)
      expect(component.itemOptional).toBe(true)
      expect(component.showOrgField).toBe(true)
      expect(component.previewText).toBe('All competencies')
      expect(api.getOrgCompetencies).not.toHaveBeenCalled()

      enterUsers('u1')
      expect(component.canSend).toBe(true)
      component.send()

      const [kind, request] = api.sendTokenNotification.mock.calls[0]
      expect(kind).toBe('competency')
      expect('item' in request).toBe(false)
      expect(request.userIds).toEqual(['u1'])
      expect(snackBar.open).toHaveBeenCalledWith('Notification sent to 1 user', 'Close', expect.any(Object))
    })

    it("should list the picked organisation's competencies, and keep the organisation when switching to Program", () => {
      setType('competency')
      component.selectOrg('org1')
      expect(api.getOrgCompetencies).toHaveBeenCalledWith('org1')
      component.selectItem('do_2')
      expect(component.previewText).toBe('Course Two')

      setType('program')
      expect(component.form.controls.itemId.value).toBe('')
      expect(component.form.controls.orgId.value).toBe('org1')
      expect(api.getPrograms).toHaveBeenCalledWith('org1')
      expect(component.items).toEqual(items)
      expect(component.previewText).toBe('All programs')

      component.selectItem('do_1')
      component.selectItem('')
      expect(component.selectedItem).toBeUndefined()
    })

    it('should list all competencies for Certificate and require one', () => {
      api.sendTokenNotification.mockReturnValue(of({}))
      setType('certificate')
      expect(api.getCompetencies).toHaveBeenCalled()
      expect(component.showOrgField).toBe(false)
      enterUsers()
      expect(component.canSend).toBe(false)

      component.selectItem('do_1')
      component.send()
      expect(api.sendTokenNotification).toHaveBeenCalledWith('certificate', expect.objectContaining({
        item: items[0], userIds: ['u1', 'u2'],
      }))
    })

    it('should stop the old list when the type changes', fakeAsync(() => {
      setType('certificate')
      api.getCourses.mockClear()
      component.onSearch('item', 'x')
      tick(NOTIFICATION_LIMITS.SEARCH_DEBOUNCE_MS)
      expect(api.getCourses).not.toHaveBeenCalled()
    }))

    it('should show an error and keep the form when the send fails', () => {
      api.sendTokenNotification.mockReturnValue(throwError(() => new Error('x')))
      component.selectItem('do_1')
      enterUsers()
      component.send()
      expect(snackBar.open).toHaveBeenCalledWith('Failed to send notification. Please try again.', 'Close', expect.any(Object))
      expect(component.sending).toBe(false)
      expect(component.form.controls.userIdsText.value).toBe('["u1", "u2"]')
    })
  })
})
