# BlockMe — Data 2

Shared Supabase database snapshot and search prototype (2026-12-14).

## Files

- `schema.sql`: nine public tables, constraints, complaint type lookup data, authentication/profile triggers and RLS enablement.
- `post_reactions.sql`: adds the emoji reactions table to an existing database.
- `search.sql`: username normalization, approximate profile search and summaries of all report statuses.
- `seed.sql`: optional synthetic smoke test, rolled back at the end.

## Setup (isolated development project only)

Do not execute these initialization scripts on the existing shared database. They describe its current structure, not a migration for an existing installation.

1. Create a fresh Supabase development project with `auth.users` and the `extensions` schema available.
2. Run `schema.sql`, then `search.sql` in the SQL Editor using an authorized development role.
3. Create a dedicated test account through Supabase Auth with username metadata `besafe_seed_test`. The signup trigger should populate `public.users`.
4. Optionally run `seed.sql` in that isolated project. It uses synthetic records, asserts the expected search results and rolls back changes; identity counters may advance. The test account itself remains.
5. Configure a private Storage bucket named `evidence` separately and review grants, Storage policies and server-side authorization before deployment. These scripts are not a full security or Storage backup.

## Database design

- `users`: UUID linked to Supabase Auth; unique username and email.
- `reported_profiles`: unique `(username, platform)`; Instagram and TikTok; URL extraction or generation through a trigger.
- `complaint_types`: lookup table for ten harmful model labels plus `other`. `safe` is a detection label, not a complaint type.
- `reports`: complaint type foreign key, reporting source, optional model metadata, verification status and anonymity. Severity is 0–3, detection score 0–1 and conversation snippets at most 2,000 characters.
- `evidence`: references a report; `file_url` is intended to contain a private Storage path, not a public or signed URL.
- `user_blocklist`: personal blocked profiles.
- `posts`: JSONB template content and optional profile reference.
- `comments`: currently restricted to seven provisional response templates.
- `post_reactions`: one row per user, emoji and post; restricted to the four emojis shown in the app.

## Search prototype

`normalize_username(text)` lowercases names and removes dots and underscores.
`search_profiles(text)` matches exact names, normalized names or normalized Levenshtein distance at most one (both normalized lengths 5–255). It returns profile rows when at least one report exists, regardless of its status.
`get_profile_summary(bigint)` groups all reports by complaint type, regardless of their status.

Approximate matches are suggestions, not proof that two accounts belong to the same person. The API must validate the query, apply optional platform filtering, shape the response and avoid exposing reporter identity or report content. Prefix/substring search is not implemented in these SQL functions.

## Validation performed in the shared SQL Editor
- After the search policy update, confirmed that pending-only profiles appear in search and that summaries count both pending and verified reports using synthetic demo data.

- Confirmed table constraints, UUID/Auth linkage, profile uniqueness, JSONB post content, triggers and private evidence bucket configuration.
- Verified username normalization and edit distance with synthetic strings.
- Before the search policy update, verified fuzzy search and confirmed that summaries counted only verified reports.
- Rolled back the temporary records and checked that the test profile was absent.

These are database-level checks, not API integration or end-user authorization tests. The packaged scripts have not been tested as a fresh installation.

## Open integration decisions

- Search policy: for the current demo, all report statuses are included, as coordinated with Backend 1. Verification procedures remain to be defined before real-world use.
- Backend 1 currently exposes a constant complaint-type list matching the lookup table; coordinate switching to a table-backed response if required by the contract. Old complaint identifiers are no longer accepted by the shared database.
- RLS is enabled on all nine public tables, with no policies observed at snapshot time. Backend code uses a server-side service-role key and authenticates users; authorization must be verified for each endpoint. Do not expose the service-role key to clients. Review function execution grants and the SECURITY DEFINER signup function's search path.
- Confirm the final community response/template bank with Data 1. The draft contract permits free-text comments, while the current DB restricts them to a provisional bank. Post/comment anonymity defaults in the DB are true, whereas the draft API defaults are false.
- Verify private evidence upload, stored paths, ownership checks, signed URL creation and eventual file cleanup through the backend.
- `model_version` exists in the DB but is not part of the detection response; coordinate how it will be populated. Model scores from clients are not proof of harm.
- Profile URL fallback/validation and complete integration with frontend and both backend branches remain to be reviewed.

No production migration, user data, credentials or evidence files are included.
