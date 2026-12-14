-- BlockMe Data 2: shared Supabase search functions, 2026-12-14.
-- Run after schema.sql in a fresh Supabase project; not needed in the shared DB.
-- Current prototype counts Verified reports only; team approval pending.
-- Functions use invoker permissions. API integration, platform filtering,
-- minimum query length and final response shaping are pending.
BEGIN;
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.normalize_username(input text)
RETURNS text LANGUAGE sql IMMUTABLE AS $function$
    SELECT LOWER(
        REPLACE(REPLACE(input, '_', ''), '.', '')
    );
$function$;

CREATE OR REPLACE FUNCTION public.search_profiles(search_term text)
RETURNS SETOF public.reported_profiles
LANGUAGE sql STABLE AS $function$
    SELECT p.*
    FROM public.reported_profiles p
    WHERE EXISTS (
        SELECT 1
        FROM public.reports r
        WHERE r.profile_id = p.id
        AND r.status = 'Verified'
    )
    AND (
        LOWER(p.username) = LOWER(search_term)
        OR public.normalize_username(p.username) =
           public.normalize_username(search_term)
        OR CASE
            WHEN LENGTH(public.normalize_username(search_term))
                 BETWEEN 5 AND 255
            AND LENGTH(public.normalize_username(p.username))
                 BETWEEN 5 AND 255
            THEN extensions.levenshtein(
                public.normalize_username(p.username),
                public.normalize_username(search_term)
            ) <= 1
            ELSE FALSE
        END
    );
$function$;

CREATE OR REPLACE FUNCTION public.get_profile_summary(target_profile_id bigint)
RETURNS TABLE(complaint_type text, reports_count bigint)
LANGUAGE sql STABLE AS $function$
    SELECT r.complaint_type, COUNT(*)
    FROM public.reports r
    WHERE r.profile_id = target_profile_id
    AND r.status = 'Verified'
    GROUP BY r.complaint_type;
$function$;
COMMIT;
