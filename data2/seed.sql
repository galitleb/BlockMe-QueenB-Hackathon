-- BlockMe Data 2: optional synthetic seed / smoke test.
-- Run ONLY in an isolated development Supabase project, after schema.sql and search.sql.
-- First create a dedicated test account through Supabase Auth, with signup metadata
-- username = 'besafe_seed_test'. The auth trigger creates its public.users row.
-- No real user is selected automatically. No evidence files are fabricated.
-- ROLLBACK is intentional: this test leaves no demo rows (identity sequences may advance).
BEGIN;

DO $$
DECLARE
    test_user uuid;
    verified_profile integer;
    pending_profile integer;
    test_post integer;
BEGIN
    SELECT id INTO STRICT test_user FROM public.users
    WHERE username = 'besafe_seed_test';

    INSERT INTO public.reported_profiles (username, platform)
    VALUES ('besafe_seed_123', 'instagram') RETURNING id INTO verified_profile;

    INSERT INTO public.reported_profiles (username, platform)
    VALUES ('besafe_seed_999', 'tiktok') RETURNING id INTO pending_profile;

    INSERT INTO public.reports
        (reporter_id, profile_id, complaint_type, source, status, is_anonymous)
    VALUES
        (test_user, verified_profile, 'harassment', 'manual', 'Verified', true),
        (test_user, verified_profile, 'impersonation', 'manual', 'Rejected', true);

    INSERT INTO public.reports
        (reporter_id, profile_id, complaint_type, source, status, is_anonymous,
         conversation_snippet, detection_score, severity, model_label, model_version)
    VALUES
        (test_user, pending_profile, 'threat', 'extension', 'Pending', true,
         'Synthetic test text, not a real conversation.', 0.87, 2, 'threat', 'demo');

    INSERT INTO public.user_blocklist (user_id, profile_id)
    VALUES (test_user, pending_profile);

    -- Illustrative template only; final template bank belongs to Data 1.
    INSERT INTO public.posts (user_id, profile_id, template_type, content, is_anonymous)
    VALUES (test_user, verified_profile, 'warning',
            '{"warning":"Synthetic test post"}'::jsonb, true)
    RETURNING id INTO test_post;

    INSERT INTO public.comments (post_id, user_id, content, is_anonymous)
    VALUES (test_post, test_user, 'תודה על האזהרה', true);

    IF NOT EXISTS (SELECT 1 FROM public.search_profiles('besafe_seed_124') p
                   WHERE p.id = verified_profile) THEN
        RAISE EXCEPTION 'Fuzzy search test failed';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.search_profiles('besafe_seed_999') p
               WHERE p.id = pending_profile) THEN
    RAISE EXCEPTION 'Pending-only profile should appear';
    END IF;
    IF (SELECT count(*) FROM public.get_profile_summary(verified_profile)) <> 2
   OR NOT EXISTS (SELECT 1 FROM public.get_profile_summary(verified_profile) s
                  WHERE s.complaint_type = 'harassment' AND s.reports_count = 1)
   OR NOT EXISTS (SELECT 1 FROM public.get_profile_summary(verified_profile) s
                  WHERE s.complaint_type = 'impersonation' AND s.reports_count = 1) THEN
    RAISE EXCEPTION 'Summary test failed';
END IF;
END;
$$;

SELECT 'Synthetic seed checks passed' AS result;
ROLLBACK;
