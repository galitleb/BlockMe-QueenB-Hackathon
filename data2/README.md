# BlockMe — Data 2 demo

PostgreSQL/Supabase prototype with fictional data only.

Run on a fresh development database in order: `schema.sql`, `seed.sql`, `search.sql`. Do not rerun the schema or seed on the populated demo. Use SQL Editor as the project owner for the demonstration. Depending on the installation, the fuzzystrmatch extension schema must be in the search path.

## Demonstration
```sql
SELECT * FROM search_profiles('demo_123');
SELECT * FROM search_profiles('DEMO.123');
SELECT * FROM search_profiles('demo124');
SELECT * FROM search_profiles('');
SELECT * FROM get_profile_summary('demo_123', 'Instagram');
```
Expected: two exact, normalized, or fuzzy candidates respectively; no empty-input matches; three reports with Harassment and Threats for the selected Instagram profile. Similar names never imply shared identity. Reports are unverified. Substring search and an optional platform filter are not yet integrated into the reusable search function.

## Before integration
Review authentication IDs, generated IDs, access grants and RLS policies, private evidence storage, verification/moderation, duplicate-report handling, appeal procedures, and team-defined post templates. RLS is enabled without public policies; no real data should be entered. An anonymity flag is not access control. Review all explicit role grants before enabling any API. The schema uses manually assigned integer IDs for the demo. No credentials are included. The assembled scripts have not been executed as a fresh installation by the assistant.
