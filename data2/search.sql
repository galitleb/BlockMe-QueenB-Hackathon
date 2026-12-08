-- Demo only. Similar names are candidates, not verified identities.
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;
CREATE OR REPLACE FUNCTION normalize_username(input TEXT)
RETURNS TEXT
LANGUAGE SQL
AS $$
    SELECT LOWER(REPLACE(REPLACE(input, '_', ''), '.', ''));
$$;
CREATE OR REPLACE FUNCTION search_profiles(search_input TEXT)
RETURNS TABLE (username TEXT, platform TEXT, match_type TEXT)
LANGUAGE SQL
AS $$
    SELECT rp.username, rp.platform,
        CASE
            WHEN rp.username = search_input THEN 'Exact'
            WHEN normalize_username(rp.username) = normalize_username(search_input)
                THEN 'Normalized'
            ELSE 'Fuzzy'
        END
    FROM reported_profiles AS rp
    WHERE normalize_username(search_input) <> ''
    AND (
        normalize_username(rp.username) = normalize_username(search_input)
        OR CASE
            WHEN LENGTH(normalize_username(search_input)) BETWEEN 5 AND 255
             AND LENGTH(normalize_username(rp.username)) BETWEEN 5 AND 255
            THEN LEVENSHTEIN(normalize_username(rp.username),
                             normalize_username(search_input)) <= 1
            ELSE FALSE
        END
    )
    AND EXISTS (
        SELECT 1 FROM reports AS r
        WHERE r.profile_id = rp.id AND r.status = 'Verified'
    );
$$;
CREATE OR REPLACE FUNCTION get_profile_summary(search_username TEXT, search_platform TEXT)
RETURNS TABLE (username TEXT, platform TEXT, report_count BIGINT, complaint_types TEXT[])
LANGUAGE SQL
AS $$
    SELECT rp.username, rp.platform, COUNT(r.id), ARRAY_AGG(DISTINCT r.complaint_type)
    FROM reported_profiles AS rp
    JOIN reports AS r ON rp.id = r.profile_id
    WHERE rp.username = search_username AND rp.platform = search_platform
      AND r.status = 'Verified'
    GROUP BY rp.username, rp.platform;
$$;
-- Restrict direct function access; backend permissions need explicit review.
REVOKE EXECUTE ON FUNCTION normalize_username(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION search_profiles(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION get_profile_summary(TEXT, TEXT) FROM PUBLIC;
