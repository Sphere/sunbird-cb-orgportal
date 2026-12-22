# FRAC Studio Reports: what was built and what can come next

Last updated 17 Dec 2026. Shared copy: [FRAC Studio Reports](https://claude.ai/artifact/HejGbN1AGwDkFFVCw9Hkn2). Keep the two in step.

FRAC Studio has a **Reports** tab showing who created each FRAC, what was updated, the AI tokens used and the cost. A new limit of $100 a month covers all users together.

The work is finished on development branches and tested locally. It is committed on those branches and not released yet.

**Who sees it:** users with both `FRAC_AI_ADMIN` (to open FRAC Studio) and `FRAC_AI_REPORTS` (for Reports). Everyone else sees only Create FRAC, Review FRAC and My FRACs. DevOps creates `FRAC_AI_REPORTS` and gives it only to the people who should see costs.

## What the report shows

The tab covers every user's FRACs and workbook reviews, not only those of the person looking.

| Part of the page | What it tells you |
| --- | --- |
| Summary | Total AI cost, average cost per FRAC, FRACs created and deleted, AI calls, tokens in and out |
| Limits now | Spend this month, today, and per user over the last 24 hours, against each limit |
| Cost charts | Cost over time and cost by step |
| FRACs | Created by (name and ID), created and updated dates, step reached, number of roles, activities and competencies, worst finding, AI runs, tokens, cost |
| One FRAC, opened | Every AI run, saved versions, feedback given to the agent, uploaded documents |
| Reviews | Uploaded workbooks: who reviewed them, worst finding, tokens, cost |
| By user and by model | FRACs created, reviews, calls, failures, tokens and cost |

Filter by period, user, state or position, and download the same figures as Excel. Deleted FRACs stay in the list with their cost. Sample (mock) runs are left out unless you tick the box to include them.

## Cost so far and the limits

Local development spent **$18.60** on Claude over 480 calls (6 November to 16 December 2026), an average of $0.80 for each FRAC that used AI. The dearest FRAC cost $1.32. FRACs that were later deleted account for $4.82. Staging and production spend is not included.

| Step | Cost | Runs |
| --- | --- | --- |
| Level ladders | $4.48 | 24 |
| Job research | $4.08 | 36 |
| Roles & activities | $3.33 | 19 |
| Expert check | $2.50 | 28 |
| Fix findings | $2.50 | 13 |
| Competencies | $1.45 | 21 |
| Review FRAC upload | $0.19 | 2 |
| Roles check | $0.04 | 1 |
| Link sources | $0.02 | 3 |

| Limit | Amount | What happens when it is reached |
| --- | --- | --- |
| One step | $3 | That step stops; finished parts are saved |
| One user, last 24 hours | $10 | That user cannot start new steps |
| Steps running at once, per user | 2 | The user waits for one to finish |
| Everyone, today | $5 | Warning only; nothing stops |
| Everyone, per calendar month (new) | $100 | Nobody can start new steps until the 1st; a running step finishes. Reports warns from 80% |

At $0.80 each, $100 covers about 125 FRACs a month. The limits are set in the service's `config/service.json`.

## How it works

The report reads records the service already keeps for every AI call, so opening it never uses Claude and costs nothing.

```mermaid
flowchart TD
  portal["Portal: Reports tab<br/>filters, charts, FRAC list, Excel download"]
  proxy["sunbird-cb-uiproxy: the access check<br/>refuses report requests without FRAC_AI_REPORTS"]
  service["frac-studio-service<br/>builds the report, enforces the limits"]
  db[("PostgreSQL<br/>FRACs, versions, reviews, AI calls, user names")]
  portal -->|signed-in request| proxy
  proxy -->|request with user ID and name| service
  service <-->|reads and saves| db
```

Hiding the tab is only a convenience; the proxy is what keeps other users out. It checks for `FRAC_AI_REPORTS` alone, because its rules accept any one of their roles; the page also needs `FRAC_AI_ADMIN`. The service adds three read-only addresses:

| Address, under `/apis/protected/v8/fracStudio` | Returns |
| --- | --- |
| `/reports/usage` | The full report for the chosen filters |
| `/reports/usage/export.xlsx` | The same report as Excel |
| `/reports/fracs/:id` | One FRAC's runs, versions, feedback and uploads |

Migration 012 adds a table for user names and keeps a FRAC's name when it is deleted. Developer detail is in the service's `docs/API_REFERENCE.md` and `docs/DATABASE_SCHEMA.md`.

**Where the portal code is**, under [routes/frac-studio](../../frac-studio/):

| File | What it does |
| --- | --- |
| [pages/reports](../../frac-studio/pages/reports/) | The Reports page |
| [components/report-frac-detail](../../frac-studio/components/report-frac-detail/) | The details of one opened FRAC |
| [models/frac-studio-reports.models.ts](../../frac-studio/models/frac-studio-reports.models.ts) | The report's data shapes |
| [utils/frac-studio-reports.util.ts](../../frac-studio/utils/frac-studio-reports.util.ts) | Periods, chart columns, money and token formats |
| [constants/frac-studio.constants.ts](../../frac-studio/constants/frac-studio.constants.ts) | `FRAC_STUDIO_REPORTS_ROLES`: who sees the tab |

**To change the role**, change these together: the `/protected/v8/fracStudio/reports` rule in the uiproxy's `src/utils/whitelistApis.ts`, `FRAC_STUDIO_REPORTS_ROLES` (lowercase), and the `frac-studio` route in [home.rounting.module.ts](../../home/home.rounting.module.ts), which opens FRAC Studio itself. A brand-new role also needs adding to the portal's login role list (`src/environments/env.util.ts` and DevOps `window.env.portalRoles`).

## What to know when reading the figures

- **Cost is calculated, not billed.** Each call is priced from its tokens at Claude's list prices. Compare the total with the Claude Console bill each month.
- **Names fill in over time.** A user's name appears once they next open FRAC Studio after the release. Until then only their ID shows.
- **FRACs deleted before this release have no name.** They show as "Deleted FRAC" with their cost. Later deletions keep their name.
- **Older costs are very slightly high.** Cached tokens were priced at $0.20 per million instead of $0.10. New calls use the right price; past records were left as they are, about half a cent too high in total.

## Testing and release

The page was checked in the running portal against a copy of the local database, and its total matched the stored records.

| Repo | Branch | Checks so far |
| --- | --- | --- |
| `frac-studio-service` | `feat/frac-studio-workbook-export` | All tests pass (321, with 3 skipped) |
| `sunbird-cb-uiproxy` | `feat/frac-studio-reports` | FRAC Studio tests pass |
| `sunbird-cb-orgportal` | `feat/frac-studio` | All tests (3,597), lint and the production build pass |

Steps left:

- [ ] Try the Reports tab locally and confirm it
- [ ] DevOps: create the `FRAC_AI_REPORTS` role and assign it
- [ ] Open and merge a pull request in each of the three repos
- [ ] Apply database migration `012_report_names.sql` when the service is deployed
- [ ] Deploy the service and proxy before the portal, so the tab has data to load

## What can be added later

The suggested order puts control of spend first, then better reading of the figures. None of these is started.

| Order | Addition | Why it helps | What it needs |
| --- | --- | --- | --- |
| 1 | Email alert at 80% of the monthly limit | Today the warning shows only to someone who opens Reports | An email service and a list of recipients |
| 2 | Check against the Claude bill | Shows any gap between our calculation and the real charge | An Anthropic admin key, kept in the secret store |
| 3 | Change limits from the portal | Today a limit change means editing the service settings and restarting | A settings screen, and a role allowed to use it |
| 4 | Different limits per user or role | Heavy users can get more without raising everyone's limit | Agreed limits for each group |
| 5 | Cost per finished FRAC | The current average includes unfinished FRACs, so it understates a complete one | A rule for "finished", such as reaching step 6 with no blockers |
| 6 | Month-by-month comparison | Shows whether cost is rising, and why | A few months of data |
| 7 | Spend on deleted FRACs as its own figure | Shows how much goes on work that is thrown away | Nothing new; the data is already stored |
| 8 | Monthly Excel report by email | Managers get the figures without signing in | The email service from item 1 |
| 9 | Budget per state or project | Lets cost be charged to the right programme | A budget owner and amount for each |
| 10 | Time taken per FRAC and per step | Shows how long a team spends from brief to final check | Nothing new for AI run times; hand-editing time is not recorded today |
