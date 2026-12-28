# Release 3.1.1 — 2026-12-28

|                              |                                                |
| ---------------------------- | ---------------------------------------------- |
| **Build branch deployed**    | `release-3.1.1` (Jenkins deploy source)        |
| **Tag**                      | `v3.1.1` (immutable marker + GitHub Release)   |
| **Baseline (previous prod)** | `v3.1.0`                                       |
| **Commits**                  | `4` (2 changes + 2 PR merges)                  |
| **Author**                   | Ajoymaity                                      |

## Summary

This release improves the **Notification** section for org admins. The "Users" (token) page can now
notify specific users about a course, competency, program or certificate. Admins can type the user IDs
or upload a CSV file of users. Competency and program notifications can be sent without picking a
specific item. Position-based notifications now reach the right mobile-app users, and the competency
list shows only the selected organisation's competencies.

## ✨ Features

- **notifications / token page** — the Certificate-only page is replaced by a **Users** page
  (`/app/home/notifications/token`; the old `/certificate` link redirects). Its **Type** field picks
  Course, Competency, Program or Certificate (`90cd338`, PR #72).
- **notifications / user IDs** — a **User IDs from** field picks how users are given: type the IDs
  (`["4554", "1234"]`, or separated by commas, spaces or new lines), or upload a CSV file. From the CSV
  only the `UserID` column is read (`userId`, `user_id` or `id` also accepted); other columns such as names
  or phone numbers are ignored. The IDs found are shown in a scrollable list with a count. This replaces
  the organisation user dropdown (`90cd338`, PR #72).
- **notifications / competency & program** — choosing a competency or program is now optional, on both
  the token and the topic pages. With none chosen, the notification is about all competencies or all
  programs and carries `actionData` `{"id":0,"name":"competency"|"program","logo":"assets/icons/icon-96.webp"}`
  (`90cd338`, PR #72).
- **notifications / dashboard** — cards are grouped into topic-based and token-based sections
  (`804b2d3`, PR #69).

## 🐛 Fixes

- **notifications / positions** — notifications sent to a position did not reach mobile users, because the
  topic name did not match the app's subscription. Topics are now sanitised and lowercased the same way
  (`ANM/MPW` → `<orgId>_anm_mpw`) (`804b2d3`, PR #69).
- **notifications / competency list** — the competency notification listed every competency; it now lists
  only those in the selected organisation's competency playlists (`804b2d3`, PR #69).
- **notifications / course list** — courses are now searched and paged on the server instead of loading
  them all at once (`804b2d3`, PR #69).
- **notifications / image preview** — the preview now updates when the Image URL changes (`804b2d3`, PR #69).

## 🏗️ Build / CI / Infra

- None.

## 📚 Docs / Chore

- **tests / notifications** — notification specs updated for the new behaviour (`804b2d3`, `90cd338`).
- **assets** — adds `src/assets/icons/icon-96.webp`, the generic competency/program logo (`90cd338`).
- **release notes** — this file.
- `package.json` was not bumped for this release and still reads `3.0.0`.

## 📊 Sonar / Code Quality Report

Not filled in: the live dashboard could not be read at release-cut time. Pull the numbers from the
[live dashboard](https://sonar.aastrika.org/dashboard?id=sphere-cb-orgPortal) after the next analysis
of `production`.

## ⚠️ Deploy notes & risk

- **Config / env / secret changes:** none.
- **Backend / API contract dependencies:**
  - Token (Users page) sends call `POST /apis/protected/v8/pushNotification/send-by-token`. The backend
    `v1/push-notification/send-by-token` endpoint returned 404 ("No static resource") during testing. It
    must be deployed on the target environment, or user-ID notifications fail. Topic sends are unaffected.
  - The competency list calls `POST /apis/protected/v8/playlist/search` (filter by `orgId`).
  - The mobile app must subscribe to position topics as `<orgId>_<sanitised lowercase position>`.
- **Breaking changes:** the `/app/home/notifications/certificate` route now redirects to
  `/app/home/notifications/token`.

## ✅ Pre-deploy checklist

- [x] Build verified (`npm run build:local`, pre-push hook on the release code)
- [ ] `npm run lint` clean — 147 errors / 3280 warnings workspace-wide, pre-existing (e.g. directive-selector
      prefix in `shared/directives`); the notification code changed in this release lints clean
- [x] Unit tests green (`npm test`) — 235 suites, 3662 tests
- [ ] Smoke-tested on preprod (Notification dashboard, Users page with typed IDs and CSV upload, topic send
      by position, competency/program without an item)
- [ ] Rollback ref confirmed (re-runnable in Jenkins): `release-3.1.0`

## Release & rollback

**Deploy** — a human runs the manual Jenkins job (`Jenkinsfile-sun`) pointed at the **build branch**
`release-3.1.1` (deploy is from a branch, not a tag). The previous `release-3.1.0` branch stays frozen.

**Rollback** — re-run the same manual Jenkins job against the previous release branch `release-3.1.0`.

---

_File naming: this file is `RELEASE_NOTES/release-3.1.1.md` — name matches the deploy branch._
