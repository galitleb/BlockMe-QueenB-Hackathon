# BlockMe — Data 2 demo v2

PostgreSQL/Supabase prototype with fictional data only. Run once on a **fresh development database**, in this order: `schema.sql`, `seed.sql`, `search.sql`. Do not run these creation scripts on the existing populated demo. The schema creates the URL extraction functions and trigger before seed insertion. Run via SQL Editor as project owner; ensure the fuzzystrmatch extension schema is in the search path.

## Changes from v1
- Reports have Pending (default), Verified or Rejected status. Demo statuses are simulated, not real verification.
- Evidence remains a separate table; a report can have zero or multiple evidence rows. Each evidence row requires a file URL.
- Reported profiles require a URL; the trigger derives username and platform before insert/update (basic Instagram and TikTok profile URL formats only). The backend supplies the URL and, for this demo, an integer ID. URL syntax matching does not establish account existence or identity; reserved routes, canonicalization, case rules and additional URL formats require review. Do not treat a change to an existing profile URL as a new identity without review.
- User nicknames and posts are unchanged. Comments are restricted to seven provisional Hebrew phrases pending Data 1's final response bank. Frontend/backend must coordinate the allowed choices; no list endpoint is included.
- Search and profile summaries include only profiles/reports with Verified reports, as a proposed demo policy pending team approval.

## Demonstration
```sql
SELECT * FROM search_profiles('demo_123');
SELECT * FROM search_profiles('DEMO.123');
SELECT * FROM search_profiles('demo124');
SELECT * FROM search_profiles('');
SELECT * FROM get_profile_summary('demo_123', 'Instagram');
SELECT * FROM get_profile_summary('demo_123', 'TikTok');
SELECT * FROM get_profile_summary('demo_456', 'Instagram');
```
Expected: one Instagram candidate (Exact, Normalized, Fuzzy respectively), no empty-input matches, two Verified reports (Harassment and Threats) in the Instagram summary, no rows for the other two summaries. Similar names never imply shared identity. Substring search and optional platform filtering are not implemented.

Demo profile URLs are illustrative placeholders, not checked for real accounts; do not publish them as accusations.

## Before integration
Review authentication IDs, generated IDs, explicit access grants and RLS policies, private evidence storage, verification/moderation and who can set report status, duplicate-report handling, appeals, final comment bank and team-defined post templates. RLS is enabled without public policies; no real data should be entered. An anonymity flag is not access control. Review explicit role grants before enabling any API, including permissions for the trigger's helper functions. Manual integer IDs remain in this demo. No credentials included. Individual changes were tested interactively by the user; this assembled fresh-install package has not been executed against PostgreSQL by the assistant.
