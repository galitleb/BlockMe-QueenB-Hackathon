-- BlockMe Data 2: PostgreSQL demo schema. Run in a fresh database.
BEGIN;
CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE
);
CREATE TABLE reported_profiles (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL,
    platform TEXT NOT NULL,
    profile_url TEXT NOT NULL,
    UNIQUE (username, platform)
);
CREATE TABLE reports (
    id INTEGER PRIMARY KEY,
    reporter_id INTEGER NOT NULL REFERENCES users(id),
    profile_id INTEGER NOT NULL REFERENCES reported_profiles(id),
    complaint_type TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Verified', 'Rejected')),
    is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT valid_complaint_type CHECK (complaint_type IN (
        'Harassment', 'Sexual Harassment', 'Threats', 'Impersonation',
        'Bullying', 'Hate Speech', 'Scam', 'Privacy Violation', 'Other'
    ))
);
CREATE TABLE evidence (
    id INTEGER PRIMARY KEY,
    report_id INTEGER NOT NULL REFERENCES reports(id),
    file_url TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE user_blocklist (
    user_id INTEGER REFERENCES users(id),
    profile_id INTEGER REFERENCES reported_profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, profile_id)
);
CREATE TABLE posts (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    template_type TEXT NOT NULL,
    content TEXT NOT NULL,
    is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE comments (
    id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES posts(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    content TEXT NOT NULL,
    is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT valid_comment_content CHECK (content IN (
        'את לא לבד',
        'שולחת לך חיזוק',
        'גם לי זה קרה!',
        'תודה על האזהרה',
        'טוב לדעת, אשים לב',
        'ממליצה לחסום את החשבון',
        'תודה ששיתפת'
    ))
);

-- Supported demo profile URL formats: Instagram and TikTok.
CREATE OR REPLACE FUNCTION public.extract_username(profile_link TEXT)
RETURNS TEXT LANGUAGE SQL AS $$
    SELECT CASE
        WHEN profile_link ~* '^https://(www\.)?instagram\.com/'
        THEN SUBSTRING(profile_link FROM
            '(?i)^https://(?:www\.)?instagram\.com/([a-zA-Z0-9._]+)/?(?:[?#].*)?$')
        WHEN profile_link ~* '^https://(www\.)?tiktok\.com/'
        THEN SUBSTRING(profile_link FROM
            '(?i)^https://(?:www\.)?tiktok\.com/@([a-zA-Z0-9._]+)/?(?:[?#].*)?$')
        ELSE NULL
    END;
$$;
CREATE OR REPLACE FUNCTION public.extract_platform(profile_link TEXT)
RETURNS TEXT LANGUAGE SQL AS $$
    SELECT CASE
        WHEN profile_link ~* '^https://(www\.)?instagram\.com/' THEN 'Instagram'
        WHEN profile_link ~* '^https://(www\.)?tiktok\.com/' THEN 'TikTok'
        ELSE NULL
    END;
$$;
CREATE OR REPLACE FUNCTION public.fill_username()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.username := public.extract_username(NEW.profile_url);
    NEW.platform := public.extract_platform(NEW.profile_url);
    IF NEW.username IS NULL OR NEW.platform IS NULL THEN
        RAISE EXCEPTION 'Invalid or unsupported profile URL';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER auto_fill_username
BEFORE INSERT OR UPDATE ON public.reported_profiles
FOR EACH ROW EXECUTE FUNCTION public.fill_username();
REVOKE EXECUTE ON FUNCTION public.extract_username(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.extract_platform(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.fill_username() FROM PUBLIC;

-- Defense in depth: no public access policies in this demo.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE reported_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_blocklist ENABLE ROW LEVEL SECURITY;
ALTER TABLE posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
COMMIT;
