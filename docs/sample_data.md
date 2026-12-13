# Sample data

ePropView ships with a fictional, deterministic sample dataset and a cast of 12 sign-in identities. Each role sees a different slice of the same data, so you can test permissions by signing in as different people.

All of it is fictional: the sites, people, photos, findings and costs. The photos are rendered procedurally and carry a "SAMPLE" badge. They are also marked `training_eligible = false`, so they never enter a training export.

## Turning it on

Sample data is an explicit opt-in for each environment. Nothing is written unless that environment sets:

```
SEED_SAMPLE_DATA=1
```

When the flag is set:

| Where | What happens |
|---|---|
| **Local** (`.env.local`) | `npm run seed` writes the sample to the Supabase project in `.env.local`. The login page lists the sample identities. |
| **Vercel** (Project → Settings → Environment Variables) | After each build, `npm run seed:deploy` (from `vercel.json`) seeds the database if the sample is missing or out of date. Deployments that share a database find the current version and skip. A seeding failure is logged as a warning and never fails the deployment. |
| **Settings → Sample data** (admins) | Shows the status, version and cast, with Seed, Reset and Remove. |

Without the flag, the CLI refuses, the deploy step prints "skipping", the admin actions refuse, and the login page shows no identities.

Optional:

```
SAMPLE_ACCOUNT_PASSWORD=<at least 8 characters>
```

This replaces every sample account's password, and the login page then stops showing passwords. Use it for any deployment whose URL is shared beyond the team. The default passwords below are public; they are in this repository.

## Commands

```
npm run seed                                   # seed if missing or out of date (safe to repeat)
npm run seed -- --reset                        # remove and rewrite the sample
npm run seed -- --verify                       # sign in as every identity and check what RLS shows each one
npm run seed -- --remove                       # remove the sample data, keep the accounts
npm run seed -- --remove --include-accounts    # also delete the 12 sample accounts
```

The CLI prints the target Supabase host before it writes anything. A full seed renders about 60 photos and takes one to three minutes.

When you change the fixtures, bump `SAMPLE_DATA_VERSION` in `src/app/lib/seed/sample/index.ts`. Every environment with the flag then reseeds on its next deploy.

## The cast

All addresses end in `@eprop.local`.

| Identity | Email | Password | Role | Use it to |
|---|---|---|---|---|
| System Administrator | `admin@` | `AdminPassword123!` | admin | Manage users, master data, hazard layers, storage and the audit log |
| Maria Santos | `ops.admin@` | `AdminPassword123!` | admin | Act as a second admin: admins can manage each other but cannot demote themselves |
| Engr. Sarah Jenkins, PE | `engineer@` | `EngineerPassword123!` | engineer | Act as lead engineer: sign reports, own maintenance, review findings |
| Engr. David Chen, SE | `reviewer.engineer@` | `EngineerPassword123!` | engineer | Act as reviewer: reports in review, annotations awaiting approval |
| Engr. Paolo Reyes | `geotech.engineer@` | `EngineerPassword123!` | engineer | Work on boreholes, settlement monitoring and environmental risk |
| Alex Rivera | `inspector@` | `InspectorPassword123!` | inspector | Act as the busiest inspector: three sites, draft annotations, unread comments |
| Juan dela Cruz | `field.inspector@` | `InspectorPassword123!` | inspector | Shares Bayview Tower with Alex, so you can compare what each inspector sees |
| Mika Ong | `ar.inspector@` | `InspectorPassword123!` | inspector | Review AR sessions, anchors and printed-reference captures |
| Bea Lim | `new.inspector@` | `InspectorPassword123!` | inspector | See empty states: joined this week, owns nothing, sees only unassigned work |
| Ramon Cruz | `former.inspector@` | `InspectorPassword123!` | inspector, **deactivated** | Check that sign-in is refused while historical inspections keep the name |
| Carmen Villanueva | `viewer@` | `ViewerPassword123!` | viewer | Act as the owner's representative: completed reports only |
| Engr. Rosa Bautista | `lgu.viewer@` | `ViewerPassword123!` | viewer | Act as a regulator reading signed reports |

The first four accounts keep the emails and passwords documented in `docs/user_credentials.md`. If an account with a cast email already exists, the seed adopts it: it resets the password, role and profile to the values above and tags the account as a sample account.

## The sites

| Site | Status | What it shows |
|---|---|---|
| Northgate Riverside Complex, Marikina | active | Flagship: full hazard map, settlement monitoring, AR sessions, the public share link, a divergent cost estimate |
| Bayview Office Tower, Pasig | active | Two inspectors on one site, AI findings awaiting review, an engineer cost override, a revoked share link |
| Sta. Mesa Elementary School, Manila | active | A scheduled inspection, an unassigned inspection, a forensic assessment, a divergent cost estimate |
| QC Heritage Library, Quezon City | active | Masonry: stepped cracking, settlement past "action required", critical reports |
| Lakeside Logistics Warehouse, Taguig | on hold | Steel-frame corrosion, a rejected false positive |
| Antipolo Hillside Residences | active | No inspections yet (empty states) |
| Parkside Parking Structure, Makati | completed | Archived evidence in cold storage, a signed and completed programme |
| San Juan Mixed-Use Annex | cancelled | One feasibility inspection on a cancelled project |

Across the eight sites:

- 12 buildings, 38 floors and 153 structural elements.
- 36 inspections in every status, about 60 photos, about 60 AI detections from every source (model, heuristic, Gemini, engineer), and about 50 annotations in every review state.
- Comment threads on the photos, 6 AR sessions, settlement series, rebound-hammer tests, boreholes, forensic assessments and checklists.
- 14 reports with revision histories, recommendations and costs.
- 25 maintenance tasks, 18 months of damage trends, risk hotspots, hazard layers and about 180 backdated audit events.

All dates are relative to the seed run, so the data always looks current.

## What each identity should see

`npm run seed -- --verify` checks this matrix automatically. It signs in with the public key, exactly as the app does.

| Signed in as | Inspections | Reports | Settlement / field tests | Soil | Share links | Audit log, storage |
|---|---|---|---|---|---|---|
| Admin | all 36 | all 14 | all | all | 3 | yes |
| Engineer | all 36 | all 14 | all | all | 3 | no |
| Alex, Juan, Mika | their own plus the 2 unassigned | none | their own inspections only | boreholes they recorded | none | no |
| Bea | the 2 unassigned | none | none | none | none | no |
| Viewer | all 36 | the 4 completed | none | none | none | no |
| Ramon (deactivated) | sign-in refused | | | | | |

Things to try:

- **Public share link.** Open `/share/sample-share-northgate-baseline1` signed out. It shows the frozen snapshot of report RPT-SMP-001. The link is valid for 60 days, and every deploy or seed extends it. The expired and revoked links on RPT-SMP-002 and RPT-SMP-008 show their refusal pages.
- **Review flow.** As Alex, submit a draft annotation. As David, approve it; approved annotations freeze.
- **Role change.** As admin, change Bea to engineer and reload as Bea. Then change her back.
- **Inspector isolation.** As Juan, open Bayview Tower: Alex's inspections on the same site are not listed.

## Reset and remove

Sample rows are identified by deterministic ids, so reset and remove delete exactly these:

- the 8 sample projects, and everything beneath them by cascade;
- photos under the `sample/` storage prefix;
- the sample fault-trace layer;
- audit events tagged `metadata.sample = true`;
- the earlier single-project demo seed ("Northgate Riverside Complex"), if it is present.

Caveats:

- **Anything a tester adds inside a sample project is deleted on reset**: a new inspection, an uploaded photo, a comment. Records in projects that are not sample projects are never touched.
- Admin actions on the sample data are audited (`sample.ensure`, `sample.reset`, `sample.remove`). Those records are not tagged, so they survive a reset.
- `--include-accounts` deletes the sample users. An account that non-sample rows still reference, such as a photo uploaded to another project, is deactivated instead. The CLI reports which.
- The Settings panel never deletes accounts, because the admin using it may be one of them.

## Known access gaps

The `--verify` run exercises row-level security. These existing gaps fall outside the sample's scope; they are recorded so nobody mistakes them for seed bugs.

- Deactivated accounts still get a Supabase session. The app signs them out at once and `dal.ts` blocks every page. Directly against the API, though, `image_annotations_select` is `USING (true)`, so a deactivated account can still read every annotation. Projects, photos and detections return nothing, as they should. (The migration files also show `projects_select_authenticated` as `USING (true)`, but the live database already hides projects from deactivated accounts.) `--verify` prints this as a note.
- Deleting an inspection photo or detection that is the only target of a forensic evidence row fails. `forensic_evidence` sets those links to NULL on delete, but its `forensic_evidence_target` CHECK requires one of them, so a project or inspection delete that cascades through evidence is refused. Reset works around this by deleting the forensic assessments first.
- `upsert_geospatial_zone` accepts zone types (`other`) and risk levels (`zone_d`) that the `geospatial_zones` CHECK constraints reject. The seed writes zones directly for that reason, and because the RPC requires an admin session.

## Where it lives

| Path | Contents |
|---|---|
| `src/app/lib/seed/sample/accounts.ts` | The cast and the `SEED_SAMPLE_DATA` guard |
| `src/app/lib/seed/sample/catalog/` | Fixture data: sites, inspections, defects, hazards, reports, operations |
| `src/app/lib/seed/sample/dataset.ts` | Builds every row (pure and deterministic) |
| `src/app/lib/seed/sample/render.ts` | Renders the photos from the same geometry the detections and annotations use |
| `src/app/lib/seed/sample/writer.ts`, `reset.ts`, `verify.ts`, `index.ts` | Writing, removal, identity checks, orchestration |
| `src/scripts/seed-sample.ts`, `src/scripts/seed-deploy.ts` | CLI and deploy hook |
| `src/app/lib/sample-data.test.ts`, `src/app/lib/sample-seed-guard.test.ts` | Fixture integrity, CHECK constraints, guards |
