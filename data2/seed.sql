-- Fictional demo data only. Run once after schema.sql.
BEGIN;
INSERT INTO users (id, username, email) VALUES
    (1, 'BlueSky', 'demo1@example.com'),
    (2, 'Butterfly', 'demo2@example.com'),
    (3, 'MoonLight', 'demo3@example.com');
INSERT INTO reported_profiles (id, profile_url) VALUES
    (1, 'https://www.instagram.com/demo_123/'),
    (2, 'https://www.tiktok.com/@demo_123'),
    (3, 'https://www.instagram.com/demo_456/');
INSERT INTO reports (id, reporter_id, profile_id, complaint_type, description, status) VALUES
    (1, 1, 1, 'Harassment', 'Demo harassment report', 'Verified'),
    (2, 2, 1, 'Threats', NULL, 'Verified'),
    (3, 3, 1, 'Harassment', NULL, 'Rejected'),
    (4, 2, 3, 'Impersonation', NULL, 'Pending');
INSERT INTO evidence (id, report_id, file_url) VALUES
    (1, 1, 'demo/screenshot1.png'),
    (2, 1, 'demo/screenshot2.png');
INSERT INTO user_blocklist (user_id, profile_id) VALUES (1, 1), (1, 3);
INSERT INTO posts (id, user_id, template_type, content, is_anonymous) VALUES
    (1, 1, 'Advice', 'I need advice', TRUE),
    (2, 1, 'Support', 'Thank you for the support', FALSE);
INSERT INTO comments (id, post_id, user_id, content) VALUES
    (1, 1, 1, 'שולחת לך חיזוק'),
    (2, 1, 1, 'את לא לבד');
COMMIT;
