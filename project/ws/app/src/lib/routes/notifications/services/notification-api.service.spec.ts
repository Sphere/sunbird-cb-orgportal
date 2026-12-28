import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing'
import { TestBed } from '@angular/core/testing'
import { of, throwError } from 'rxjs'
import { createSpyObj } from '../../../../../../../../src/test-utils/create-spy-obj'
import { PushNotificationService } from '../../../../../../../../src/app/services/push-notification.service'
import {
  API_END_POINTS,
  NOTIFICATION_DEFAULT_LOGOS,
  NOTIFICATION_GENERIC_LOGO,
  NOTIFICATION_LIMITS,
  NotificationKind,
} from '../constants/notifications.constants'
import { NotificationApiService, NotificationItem, PartialList, TopicSendResult } from './notification-api.service'

describe('NotificationApiService', () => {
  let service: NotificationApiService
  let httpMock: HttpTestingController
  let pushSvc: jest.Mocked<PushNotificationService>

  const item: NotificationItem = { identifier: 'do_1', name: 'Course 1', image: 'https://img/1.png' }
  /** The push request's `data` payload, or {} when absent. */
  const dataOf = (request: { data?: { [key: string]: string } }) => request.data ?? {}

  beforeEach(() => {
    pushSvc = createSpyObj<PushNotificationService>('PushNotificationService', ['sendByToken', 'sendByTopic'])
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        NotificationApiService,
        { provide: PushNotificationService, useValue: pushSvc },
      ],
    })
    service = TestBed.inject(NotificationApiService)
    httpMock = TestBed.inject(HttpTestingController)
  })

  afterEach(() => {
    httpMock.verify()
  })

  describe('getOrganisations', () => {
    it('should drop orgs without id, fall back on channel/unknown names and sort by name', () => {
      let result: unknown
      service.getOrganisations().subscribe(res => (result = res))

      const req = httpMock.expectOne(API_END_POINTS.ORG_SEARCH)
      expect(req.request.body.request.limit).toBe(NOTIFICATION_LIMITS.ORG_LIST_LIMIT)
      req.flush({
        result: {
          response: {
            content: [
              { id: '2', orgName: 'Zeta' },
              { orgName: 'No id' },
              { id: '1', channel: 'alpha-channel' },
              { id: '3' },
            ],
          },
        },
      })

      expect(result).toEqual([
        { id: '1', name: 'alpha-channel' },
        { id: '3', name: 'Unknown Organisation' },
        { id: '2', name: 'Zeta' },
      ])
    })

    it('should return an empty list when the response has no content', () => {
      let result: unknown
      service.getOrganisations().subscribe(res => (result = res))
      httpMock.expectOne(API_END_POINTS.ORG_SEARCH).flush({})
      expect(result).toEqual([])
    })
  })

  describe('getCourses', () => {
    it('should search live courses and map poster/app icon images', () => {
      let result: unknown
      service.getCourses().subscribe(res => (result = res))

      const req = httpMock.expectOne(API_END_POINTS.COURSE_SEARCH)
      expect(req.request.body.request.filters).toEqual({ primaryCategory: ['Course'], status: ['Live'] })
      expect(req.request.body.request).toEqual(expect.objectContaining({ limit: NOTIFICATION_LIMITS.CONTENT_PAGE_SIZE, offset: 0 }))
      expect('query' in req.request.body.request).toBe(false)
      req.flush({
        result: {
          count: 5,
          content: [
            { identifier: 'c1', name: 'One', posterImage: 'poster.png', appIcon: 'icon.png' },
            { identifier: 'c2', name: 'Two', appIcon: 'icon2.png' },
            { identifier: 'c3', name: 'Three' },
            { identifier: 'c4' },
            { name: 'No id' },
          ],
        },
      })

      expect(result).toEqual({
        items: [
          { identifier: 'c1', name: 'One', image: 'poster.png' },
          { identifier: 'c2', name: 'Two', image: 'icon2.png' },
          { identifier: 'c3', name: 'Three', image: '' },
        ],
        total: 5,
        truncated: false,
      })
    })

    it('should send the trimmed query and offset, and flag more pages', () => {
      let result: unknown
      service.getCourses('  nursing ', 50).subscribe(res => (result = res))

      const req = httpMock.expectOne(API_END_POINTS.COURSE_SEARCH)
      expect(req.request.body.request).toEqual(expect.objectContaining({ query: 'nursing', offset: 50 }))
      req.flush({ result: { count: 120, content: [{ identifier: 'c51', name: 'Fifty one' }] } })

      expect(result).toEqual({ items: [{ identifier: 'c51', name: 'Fifty one', image: '' }], total: 120, truncated: true })
    })

    it('should return an empty list when the response has no content', () => {
      let result: unknown
      service.getCourses().subscribe(res => (result = res))
      httpMock.expectOne(API_END_POINTS.COURSE_SEARCH).flush(null)
      expect(result).toEqual({ items: [], total: 0, truncated: false })
    })
  })

  describe('getPrograms', () => {
    it('should collect programs from anywhere in the form, dedupe them and sort by name', () => {
      let result: unknown
      service.getPrograms('org1').subscribe(res => (result = res))

      const req = httpMock.expectOne(API_END_POINTS.FORM_READ)
      expect(req.request.body.request.rootOrgId).toBe('org1')
      expect(req.request.body.request.type).toBe('app_layout')
      req.flush({
        result: {
          form: {
            data: {
              schemas: {
                LAYOUT_DATA: {
                  tab1: { contents: { programConfig: { programs: [
                    { playlistConfigId: 'p2', title: ' Zeta ', thumbnail: ' z.png ' },
                    { playlistConfigId: 'p1' },
                    { playlistConfigId: '  ', title: 'Blank id' },
                    null,
                    'not-an-object',
                    { title: 'No playlistConfigId' },
                  ] } } },
                  tab2: [{ contents: { programConfig: { programs: [
                    { playlistConfigId: 'p2', title: 'Zeta', thumbnail: 'z.png' },
                  ] } } }],
                },
              },
              programs: 'not-a-list',
            },
          },
        },
      })

      expect(result).toEqual([
        { identifier: 'p1', name: 'p1', image: '' },
        { identifier: 'p2', name: 'Zeta', image: 'z.png' },
      ])
    })

    it('should return an empty list for an empty response', () => {
      let result: unknown
      service.getPrograms('org1').subscribe(res => (result = res))
      httpMock.expectOne(API_END_POINTS.FORM_READ).flush(null)
      expect(result).toEqual([])
    })
  })

  describe('getCompetencies', () => {
    it('should map entities with the default logo, drop incomplete ones and sort by name', () => {
      let result: unknown
      service.getCompetencies().subscribe(res => (result = res))

      const req = httpMock.expectOne(API_END_POINTS.ENTITY_SEARCH)
      expect(req.request.body).toEqual(expect.objectContaining({ entityType: 'Competency', language: 'en' }))
      req.flush({
        result: {
          entity: [
            { entityId: 12, name: 'Zeta' },
            { id: 'c-1', name: ' Alpha ' },
            { name: 'No id' },
            { entityId: 3 },
          ],
        },
      })

      expect(result).toEqual([
        { identifier: 'c-1', name: 'Alpha', image: NOTIFICATION_DEFAULT_LOGOS.COMPETENCY },
        { identifier: '12', name: 'Zeta', image: NOTIFICATION_DEFAULT_LOGOS.COMPETENCY },
      ])
    })

    it('should pass the language and handle an empty response', () => {
      let result: unknown
      service.getCompetencies('hi').subscribe(res => (result = res))
      const req = httpMock.expectOne(API_END_POINTS.ENTITY_SEARCH)
      expect(req.request.body.language).toBe('hi')
      req.flush({})
      expect(result).toEqual([])
    })
  })

  describe('getOrgCompetencies', () => {
    it("should list the competencies in the organisation's competency playlists once each, English name first", () => {
      let result: unknown
      service.getOrgCompetencies('org1').subscribe(res => (result = res))

      const req = httpMock.expectOne(API_END_POINTS.PLAYLIST_SEARCH)
      expect(req.request.body).toEqual({ request: { filters: { orgId: 'org1' } } })
      req.flush({
        result: {
          playlist: [
            { language: 'hi', dataSource: { type: 'competency', payload: [{ id: 7, name: 'प्रसव' }] } },
            { language: 'en', dataSource: { type: 'competency', payload: [{ id: 7, name: 'Normal delivery' }, { id: ' 3 ', name: ' AMTSL ' }] } },
            { language: 'en', dataSource: { type: 'static', payload: [{ id: 99, name: 'Course playlist' }] } },
            { language: 'en', dataSource: { type: 'competency', payload: { not: 'a list' } } },
            { language: 'en', dataSource: { type: 'competency', payload: [{ id: 5 }, { name: 'No id' }, null] } },
          ],
        },
      })

      expect(result).toEqual([
        { identifier: '3', name: 'AMTSL', image: NOTIFICATION_DEFAULT_LOGOS.COMPETENCY },
        { identifier: '7', name: 'Normal delivery', image: NOTIFICATION_DEFAULT_LOGOS.COMPETENCY },
      ])
    })

    it('should return an empty list for an empty response', () => {
      let result: unknown
      service.getOrgCompetencies('org1').subscribe(res => (result = res))
      httpMock.expectOne(API_END_POINTS.PLAYLIST_SEARCH).flush(null)
      expect(result).toEqual([])
    })
  })

  describe('getPositions', () => {
    it('should return the distinct, non-blank designations sorted', () => {
      let result: unknown
      service.getPositions('org1').subscribe(res => (result = res))

      const req = httpMock.expectOne(API_END_POINTS.USER_SEARCH)
      expect(req.request.body.request).toEqual(expect.objectContaining({
        filters: { rootOrgId: 'org1' },
        fields: ['profileDetails'],
        offset: 0,
      }))
      const designation = (d: string) => ({ profileDetails: { profileReq: { professionalDetails: [{ designation: d }] } } })
      req.flush({
        result: {
          response: {
            count: 5,
            content: [designation('Nurse'), designation('ANM'), designation('Nurse'), designation('  '), { profileDetails: null }],
          },
        },
      })

      expect(result).toEqual({ items: ['ANM', 'Nurse'], total: 5, truncated: false })
    })

    it('should page through users up to the scan limit and flag the list as truncated', () => {
      let result: PartialList<string> = { items: [], total: 0, truncated: false }
      service.getPositions('org1').subscribe(res => (result = res))

      const pageSize = NOTIFICATION_LIMITS.USER_PAGE_SIZE
      const designation = (d: string) => ({ profileDetails: { profileReq: { professionalDetails: [{ designation: d }] } } })
      httpMock.expectOne(req => req.body.request.offset === 0).flush({
        result: { response: { count: NOTIFICATION_LIMITS.POSITION_SCAN_MAX_USERS + 500, content: [designation('P0')] } },
      })

      const offsets: number[] = []
      for (let offset = pageSize; offset < NOTIFICATION_LIMITS.POSITION_SCAN_MAX_USERS; offset += pageSize) {
        offsets.push(offset)
      }
      const pages = httpMock.match(API_END_POINTS.USER_SEARCH)
      expect(pages.map(p => p.request.body.request.offset)).toEqual(offsets)
      pages.forEach((page, i) => page.flush({ result: { response: { content: [designation(`P${i + 1}`)] } } }))

      expect(result.items.length).toBe(offsets.length + 1)
      expect(result.total).toBe(NOTIFICATION_LIMITS.POSITION_SCAN_MAX_USERS + 500)
      expect(result.truncated).toBe(true)
    })

    it('should treat a response without a count as a single page', () => {
      let result: unknown
      service.getPositions('org1').subscribe(res => (result = res))
      httpMock.expectOne(API_END_POINTS.USER_SEARCH).flush({})
      expect(result).toEqual({ items: [], total: 0, truncated: false })
    })
  })

  describe('sendTokenNotification', () => {
    const sendFor = (kind: NotificationKind, withItem: boolean, imageUrl?: string) => {
      pushSvc.sendByToken.mockReturnValue(of({}))
      service.sendTokenNotification(kind, {
        ...(withItem ? { item } : {}), userIds: ['u1', 'u2'], title: 'T', body: 'B', ...(imageUrl ? { imageUrl } : {}),
      }).subscribe()
      const request = pushSvc.sendByToken.mock.calls[0][0]
      return { request, data: dataOf(request), actionData: JSON.parse(dataOf(request).actionData) }
    }

    it('should send a certificate by token with the certificate action data', () => {
      const { request, data, actionData } = sendFor('certificate', true, 'https://img/x.png')
      expect(request).toEqual(expect.objectContaining({ title: 'T', body: 'B', userIds: ['u1', 'u2'], imageUrl: 'https://img/x.png' }))
      expect(data).toEqual(expect.objectContaining({ actionType: 'CERTIFICATE', status: '1', header: 'B' }))
      expect(actionData).toEqual({ id: 'do_1', logo: 'https://img/1.png', title: 'Course 1' })
    })

    it('should send a course with the same action data as a topic notification', () => {
      const { data, actionData } = sendFor('course', true)
      expect(data.actionType).toBe('COURSE')
      expect(actionData).toEqual({ identifier: 'do_1', id: 'do_1', logo: 'https://img/1.png', title: 'Course 1' })
    })

    it('should send a picked program or competency with its own action data', () => {
      expect(sendFor('program', true).actionData).toEqual({ id: 'do_1', name: 'Course 1', title: 'Course 1', logo: 'https://img/1.png' })
    })

    it.each([
      { kind: 'competency' as const, actionType: 'COMPETENCY' },
      { kind: 'program' as const, actionType: 'PROGRAM' },
    ])('should send the generic $kind payload when nothing is picked', ({ kind, actionType }) => {
      const { data, actionData } = sendFor(kind, false)
      expect(data.actionType).toBe(actionType)
      expect(actionData).toEqual({ id: 0, name: kind, logo: NOTIFICATION_GENERIC_LOGO })
    })

    it('should omit imageUrl when it is empty', () => {
      const { request } = sendFor('certificate', true)
      expect('imageUrl' in request).toBe(false)
    })
  })

  describe('sendNotification', () => {
    const send = (kind: NotificationKind, positions: string[], imageUrl?: string) => {
      let results: TopicSendResult[] = []
      service.sendNotification(kind, { orgId: ' org1 ', item, positions, title: 'T', body: 'B', imageUrl })
        .subscribe(res => (results = res))
      return results
    }

    it('should send one call to the organisation topic when no position is selected', () => {
      pushSvc.sendByTopic.mockReturnValue(of({}))
      const results = send('course', [], 'https://img/x.png')

      expect(results).toEqual([{ topic: 'org1', position: null, success: true }])
      const request = pushSvc.sendByTopic.mock.calls[0][0]
      expect(request).toEqual(expect.objectContaining({ topic: 'org1', title: 'T', body: 'B', imageUrl: 'https://img/x.png' }))
      expect(request.data).toEqual(expect.objectContaining({ actionType: 'COURSE', header: 'B' }))
      expect(JSON.parse(dataOf(request).actionData)).toEqual({
        identifier: 'do_1', id: 'do_1', logo: 'https://img/1.png', title: 'Course 1',
      })
    })

    it('should send one call per sanitised, lowercased position topic (as the mobile app subscribes), once per unique topic', () => {
      pushSvc.sendByTopic.mockReturnValue(of({}))
      const results = send('course', ['Bsc nursing', 'BSC_Nursing', 'ANM/MPW'])

      expect(results.map(r => r.topic).sort()).toEqual(['org1_anm_mpw', 'org1_bsc_nursing'])
      expect(pushSvc.sendByTopic).toHaveBeenCalledTimes(2)
      expect('imageUrl' in pushSvc.sendByTopic.mock.calls[0][0]).toBe(false)
    })

    it('should report failed topics without stopping the others', () => {
      pushSvc.sendByTopic.mockImplementation(req => (req.topic === 'org1_anm' ? throwError(() => new Error('x')) : of({})))
      const results = send('course', ['ANM', 'GNM'])

      expect(results).toEqual(expect.arrayContaining([
        { topic: 'org1_anm', position: 'ANM', success: false },
        { topic: 'org1_gnm', position: 'GNM', success: true },
      ]))
    })

    it.each([
      { identifier: '42', expectedId: 42 },
      { identifier: 'abc', expectedId: 'abc' },
    ])('should build competency action data with id $expectedId', ({ identifier, expectedId }) => {
      pushSvc.sendByTopic.mockReturnValue(of({}))
      let results: TopicSendResult[] = []
      service.sendNotification('competency', {
        orgId: 'org1', item: { ...item, identifier }, positions: [], title: 'T', body: 'B',
      }).subscribe(res => (results = res))

      expect(results.length).toBe(1)
      const data = dataOf(pushSvc.sendByTopic.mock.calls[0][0])
      expect(data.actionType).toBe('COMPETENCY')
      expect(JSON.parse(data.actionData)).toEqual({ id: expectedId, name: 'Course 1', title: 'Course 1', logo: 'https://img/1.png' })
    })

    it('should build program action data', () => {
      pushSvc.sendByTopic.mockReturnValue(of({}))
      send('program', [])
      const data = dataOf(pushSvc.sendByTopic.mock.calls[0][0])
      expect(data.actionType).toBe('PROGRAM')
      expect(JSON.parse(data.actionData)).toEqual({ id: 'do_1', name: 'Course 1', title: 'Course 1', logo: 'https://img/1.png' })
    })
  })
})
