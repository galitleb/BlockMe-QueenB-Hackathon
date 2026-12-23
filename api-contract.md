חוזה API

סטטוס: טיוטה. הערות והצעות לשינוי אפשר לכתוב ב-Issue או ישירות ב-Pull Request.

תוכן עניינים
הקדמה
כללים כלליים
רשימת ה-endpoints
פירוט ה-endpoints
שינויים נדרשים בטבלאות
שאלות פתוחות
‏1. הקדמה

המערכת מאפשרת לדווח על משתמשים פוגעניים ברשתות החברתיות, לחפש משתמשים שדווחו, לחסום אותם ולשתף חוויות בקהילה.

ה-API משרת שני לקוחות:

האפליקציה: דיווח ידני, פרופיל, חיפוש וקהילה.
תוסף הכרום: זיהוי שיחות פוגעניות, דיווח אוטומטי והסתרת משתמשים חסומים.

כתובת השרת: https://blockme-queenb-hackathon-server.onrender.com בפיתוח מקומי: http://localhost:8000

‏2. כללים כלליים
כתובות

כל ה-endpoints מתחילים ב-/api. לדוגמה: GET /api/blocklist

פורמט

כל הבקשות והתשובות הן ב-JSON, חוץ מהעלאת קבצים (ראו POST /api/reports/:id/evidence). בבקשות עם גוף (POST) שולחים את הכותרת:

Content-Type: application/json
התחברות

ההרשמה וההתחברות נעשות דרך Supabase Auth, ומשם הפרונט מקבל טוקן. בכל בקשה של משתמשת מחוברת שולחים את הטוקן בכותרת:

Authorization: Bearer <token>

השרת מזהה את המשתמשת לפי הטוקן, ולכן לא שולחים user_id בגוף הבקשה.

כל ה-endpoints דורשים התחברות, חוץ מאלה שמסומנים 🔓.

תאריכים

כל התאריכים בפורמט ISO 8601, לפי UTC. לדוגמה: "2026-12-06T13:00:00Z"

פלטפורמות

הערכים המותרים בשדה platform: instagram, tiktok (בשלב הבסיס התוסף עובד רק עם instagram)

שמות משתמש

שולחים את שם המשתמש בלי @ בהתחלה. השרת שומר אותו באותיות קטנות. לדוגמה: "dani_123", לא "@Dani_123"

אנונימיות

כשדיווח, פוסט או תגובה מסומנים is_anonymous: true, השרת מחזיר "author": null, ולא חושף מי כתבה אותם. מידע שאסור שהמשתמשת תראה לא נשלח לדפדפן בכלל, גם אם הפרונט לא מציג אותו.

פרופילים מדווחים בחיפוש

פרופיל נכנס לטבלה reported_profiles גם כשחוסמים אותו או כשמקשרים אליו פוסט, בלי שדווח. החיפוש והכרטיס מחזירים רק פרופילים שיש עליהם לפחות דיווח אחד, כדי שלא יהיה אפשר לגלות מי חסם מי, ושפרופיל לא יופיע כ"מדווח" בלי דיווח.

קבצים

צילומי מסך נשמרים באחסון פרטי (Supabase Storage, bucket פרטי). השרת מחזיר קישור זמני (signed URL) שתקף לשעה אחת. אחרי שפג תוקפו, מבקשים קישור חדש.

שגיאות

כל שגיאה חוזרת באותו מבנה:

json
{ "error": "הודעה קצרה שמסבירה מה השתבש" }
קודי סטטוס
קוד	משמעות
200	הצליח, ויש תוכן בתשובה
201	נוצר משהו חדש (דיווח, פוסט וכו')
204	הצליח, ואין תוכן להחזיר (למשל אחרי מחיקה)
400	הבקשה לא תקינה (חסר שדה, ערך לא חוקי)
401	המשתמשת לא מחוברת או שהטוקן לא תקין
403	המשתמשת מחוברת אבל אין לה הרשאה לפעולה הזו
404	המשאב המבוקש לא נמצא
409	התנגשות (למשל: הפרופיל כבר חסום)
422	התוכן זוהה כפוגעני ולא פורסם
429	יותר מדי בקשות בזמן קצר
500	שגיאה בשרת
503	שירות חיצוני (למשל מודל הזיהוי) לא זמין כרגע
‏3. רשימת ה-endpoints
תחום	Endpoint	מה הוא עושה	מי משתמשת	אחראית
כללי	GET /api/complaint-types 🔓	רשימת סוגי התלונות	טופס דיווח, תוסף	Backend 1
פרופיל	GET /api/me	הפרטים שלי	מסך פרופיל	Backend 1
פרופיל	GET /api/me/reports	הדיווחים שלי	מסך פרופיל	Backend 1
דיווח	POST /api/reports	דיווח ידני	טופס דיווח	Backend 1
דיווח	POST /api/reports/:id/evidence	העלאת צילום מסך	טופס דיווח	Backend 1
דיווח	DELETE /api/reports/:id	מחיקת דיווח שלי	מסך פרופיל	Backend 1
דיווח	POST /api/reports/auto	דיווח מהתוסף	תוסף	Backend 2
חיפוש	GET /api/profiles/search	חיפוש פרופיל מדווח	מסך חיפוש	Backend 1
חיפוש	GET /api/profiles/:id	כרטיס פרופיל מדווח	מסך חיפוש	Backend 1
זיהוי	POST /api/detect	בדיקה אם הודעות פוגעניות	תוסף	Backend 2
חסימות	GET /api/blocklist	רשימת החסומים שלי	תוסף, מסך פרופיל	Backend 2
חסימות	POST /api/blocklist	הוספת חסום	popup של התוסף	לסגור (ראו סעיף 6)
חסימות	DELETE /api/blocklist/:profileId	הסרת חסום	popup, מסך פרופיל	לסגור (ראו סעיף 6)
קהילה	GET /api/templates 🔓	רשימת תבניות הפוסטים	מסך קהילה	Backend 2
קהילה	GET /api/comment-options 🔓	התגובות המותרות	מסך קהילה	Backend 2
קהילה	GET /api/posts	פיד הפוסטים	מסך קהילה	Backend 2
קהילה	POST /api/posts	פרסום פוסט	מסך קהילה	Backend 2
קהילה	DELETE /api/posts/:id	מחיקת פוסט שלי	מסך פרופיל	Backend 2
קהילה	GET /api/posts/:id/comments	תגובות לפוסט	מסך קהילה	Backend 2
קהילה	POST /api/posts/:id/comments	הוספת תגובה	מסך קהילה	Backend 2
קהילה	POST /api/posts/:id/reactions	הוספת אימוג'י	מסך קהילה	Backend 2
קהילה	DELETE /api/posts/:id/reactions	הסרת אימוג'י	מסך קהילה	Backend 2
‏4. פירוט ה-endpoints
‏4.1 כללי
‏GET /api/complaint-types 🔓

מחזיר את רשימת סוגי התלונות. הרשימה נשמרת בטבלה complaint_types (Data 2), וה-id-ים זהים לתוויות שמודל הזיהוי מחזיר (label ב-POST /api/detect), חוץ מ-other.

שולחים: כלום.

מקבלים: 200

json
[
  { "id": "harassment", "label": "הטרדה" },
  { "id": "hate", "label": "שנאה" },
  { "id": "threat", "label": "איום" },
  { "id": "sexual_harassment", "label": "הטרדה מינית" },
  { "id": "grooming", "label": "טיפוח קטינים" },
  { "id": "blackmail", "label": "סחיטה" },
  { "id": "self_harm_encouragement", "label": "עידוד לפגיעה עצמית" },
  { "id": "doxxing", "label": "חשיפת פרטים אישיים" },
  { "id": "manipulation", "label": "מניפולציה ושליטה" },
  { "id": "impersonation", "label": "התחזות" },
  { "id": "other", "label": "אחר" }
]

‏id הוא הערך שנשמר בטבלה ושנשלח בבקשות. label הוא הטקסט שמוצג למשתמשת.

‏4.2 פרופיל
‏GET /api/me

מחזיר את הפרטים של המשתמשת המחוברת.

שולחים: כלום.

מקבלים: 200

json
{
  "id": "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f",
  "username": "noa",
  "email": "noa@example.com"
}

שגיאות: 401 אם המשתמשת לא מחוברת.

‏GET /api/me/reports

מחזיר את כל הדיווחים שהמשתמשת המחוברת שלחה, מהחדש לישן.

שולחים: כלום.

מקבלים: 200

json
[
  {
    "id": 12,
    "profile": { "id": 5, "username": "dani_123", "platform": "instagram" },
    "complaint_type": "harassment",
    "description": "שלח הודעות מטרידות במשך שבוע",
    "is_anonymous": true,
    "source": "manual",
    "evidence_count": 2,
    "created_at": "2026-12-06T13:00:00Z"
  }
]
‏4.3 דיווח
‏POST /api/reports

יוצר דיווח ידני מהאפליקציה. אם הפרופיל המדווח עוד לא קיים במערכת, השרת יוצר אותו.

שולחים:

json
{
  "username": "dani_123",
  "platform": "instagram",
  "profile_url": "https://instagram.com/dani_123",
  "complaint_type": "harassment",
  "description": "שלח הודעות מטרידות במשך שבוע",
  "is_anonymous": true
}
שדה	חובה	הערות
username	כן	
platform	כן	
profile_url	לא	
complaint_type	כן	אחד מה-id של GET /api/complaint-types
description	לא	עד 1000 תווים
is_anonymous	לא	ברירת מחדל: false

מקבלים: 201

json
{
  "id": 12,
  "profile_id": 5,
  "created_at": "2026-12-06T13:00:00Z"
}

את ה-id שחוזר משתמשים כדי להעלות צילומי מסך.

שגיאות: 400 אם חסר שדה חובה, או אם platform או complaint_type לא חוקיים.

‏DELETE /api/reports/:id

מוחק דיווח של המשתמשת, כולל צילומי המסך שלו.

מקבלים: 204, בלי תוכן.

שגיאות: 404 אם הדיווח לא קיים או שייך למשתמשת אחרת (Report not found), 401 אם המשתמשת לא מחוברת.

‏POST /api/reports/:id/evidence

מעלה צילום מסך לדיווח קיים. אפשר לקרוא לו כמה פעמים כדי להעלות כמה קבצים.

שולחים: multipart/form-data (לא JSON), עם שדה אחד:

שדה	הערות
file	תמונה מסוג png או jpeg, עד 5MB

מקבלים: 201

json
{
  "id": 30,
  "report_id": 12,
  "file_url": "https://.../evidence/30.png?token=...",
  "created_at": "2026-12-06T13:01:00Z"
}

‏file_url הוא קישור זמני שתקף לשעה (ראו "קבצים" בסעיף 2). בטבלה evidence נשמר הנתיב של הקובץ באחסון, לא הקישור הזמני.

שגיאות:

‏400 אם אין קובץ, או אם סוג הקובץ או הגודל שלו לא חוקיים
‏403 אם הדיווח שייך למשתמשת אחרת
‏404 אם הדיווח לא קיים
‏POST /api/reports/auto

יוצר דיווח מהתוסף, אחרי שהמשתמשת אישרה את הדיווח המוכן. כמו בדיווח ידני, אם הפרופיל לא קיים השרת יוצר אותו.

שולחים:

json
{
  "username": "dani_123",
  "platform": "instagram",
  "complaint_type": "doxxing",
  "conversation_snippet": "ההודעות שזוהו כפוגעניות...",
  "detection_score": 0.87,
  "severity": 2,
  "model_label": "doxxing",
  "is_anonymous": true
}
שדה	חובה	הערות
username	כן	
platform	כן	
complaint_type	כן	התוסף ממלא מראש את ה-label שהחזיר POST /api/detect, והמשתמשת יכולה לשנות במסך האישור
conversation_snippet	כן	עד 2000 תווים
detection_score	כן	הציון שהחזיר POST /api/detect, בין 0 ל-1
severity	לא	החומרה שהחזיר POST /api/detect, בין 0 ל-3
model_label	לא	ה-label המקורי של המודל, גם אם המשתמשת שינתה את complaint_type. עוזר לבדוק איפה המודל טועה
is_anonymous	לא	ברירת מחדל: false

את source התוסף לא שולח. השרת קובע source: "extension" לפי הכתובת.

מקבלים: 201, באותו מבנה כמו POST /api/reports.

‏💡 detection_score מגיע מהתוסף, ולכן אפשר לזייף אותו. אם נרצה להקשיח: השרת יריץ את conversation_snippet דרך המודל בעצמו וישמור את הציון שקיבל. לא חובה בגרסה הראשונה.

שגיאות: 400 אם חסר שדה חובה או שערך לא חוקי.

⚠️ דורש שינוי בטבלה reports (ראו סעיף 5).

‏4.4 חיפוש
‏GET /api/profiles/search

מחפש פרופילים מדווחים לפי שם משתמש. החיפוש סלחני לשגיאות הקלדה, נקודות וקווים תחתונים (הלוגיקה מוגדרת על ידי Data 2).

שולחים: פרמטרים בכתובת

פרמטר	חובה	הערות
q	כן	לפחות 2 תווים
platform	לא	לסינון לפי פלטפורמה

לדוגמה: GET /api/profiles/search?q=dani&platform=instagram

מקבלים: 200

json
[
  {
    "id": 5,
    "username": "dani_123",
    "platform": "instagram",
    "reports_count": 3,
    "complaint_types": ["harassment", "threat"]
  }
]

מוחזרים רק פרופילים שיש עליהם לפחות דיווח אחד (ראו "פרופילים מדווחים בחיפוש" בסעיף 2). אם לא נמצאו תוצאות, חוזרת רשימה ריקה [] (לא 404).

שגיאות: 400 אם q חסר או קצר מדי.

‏GET /api/profiles/:id

מחזיר את הכרטיס של פרופיל מדווח. לא מחזיר את זהות המדווחות או את תוכן הדיווחים.

מקבלים: 200

json
{
  "id": 5,
  "username": "dani_123",
  "platform": "instagram",
  "profile_url": "https://instagram.com/dani_123",
  "reports_count": 3,
  "complaint_types": [
    { "type": "harassment", "count": 2 },
    { "type": "threat", "count": 1 }
  ],
  "first_reported_at": "2026-11-20T09:00:00Z",
  "last_reported_at": "2026-12-06T13:00:00Z",
  "is_blocked_by_me": false
}

שגיאות: 404 אם הפרופיל לא קיים, או שאין עליו אף דיווח. מבחוץ אי אפשר להבדיל בין שני המקרים, וזה בכוונה.

‏4.5 זיהוי
‏POST /api/detect

מקבל הודעה אחת או יותר ומחזיר לכל אחת ציון פוגענות, סוג פגיעה וחומרה. השרת שולח את ההודעות ל-API חיצוני של OpenAI, בודק את התשובה ומחזיר אותה לתוסף במבנה שמופיע כאן. דורש התחברות.

איזה מודל עונה נקבע במשתני הסביבה של השרת:

משתנה	חובה	הערות
DETECTION_PROVIDER	כן	openai כדי להשתמש ב-OpenAI. כל ערך אחר (או בלי ערך): המודל של Data 1
OPENAI_API_KEY	כן, עם openai	המפתח הסודי. נשמר רק בשרת (קובץ .env או Render), ולעולם לא בתוסף, בפרונט או ב-git
OPENAI_MODEL	לא	ברירת מחדל: gpt-6-luna
DETECTION_URL	רק למודל של Data 1	הכתובת של שירות הזיהוי (הקוד בתיקייה detection/service). בלי openai ובלי הכתובת הזו השרת מחזיר תשובות אקראיות, לבדיקות בלבד

⚠️ עלות: כל בקשה ל-OpenAI עולה כסף, ולכן אי אפשר לקרוא לכתובת הזו בלי התחברות.

⚠️ פרטיות: תוכן ההודעות נשלח ל-OpenAI, שהיא חברה חיצונית. צריך ליידע על כך את המשתמשות. שם המשתמש של השולח לא נשלח בנפרד, אבל פרטים אישיים שכתובים בתוך ההודעה כן נשלחים.

השרת שלנו לא שומר את ההודעות. השמירה אצל OpenAI היא לפי המדיניות שלה. טקסט נשמר רק אם המשתמשת בוחרת לדווח (POST /api/reports/auto).

שולחים:

json
{
  "platform": "instagram",
  "messages": [
    { "id": "m1", "text": "הטקסט של ההודעה הראשונה" },
    { "id": "m2", "text": "הטקסט של ההודעה השנייה" }
  ]
}
שדה	חובה	הערות
messages	כן	בין 1 ל-50 הודעות
messages[].id	כן	מזהה שהתוסף בוחר, כדי לדעת איזו תשובה שייכת לאיזו הודעה
messages[].text	כן	עד 2000 תווים
platform	לא	

התוסף שולח רק הודעות חדשות שעוד לא נבדקו, ולא את כל השיחה מחדש בכל פעם.

מקבלים: 200

json
{
  "results": [
    { "id": "m1", "score": 0.17, "is_offensive": false, "label": "safe", "severity": 0, "confidence": 0.83 },
    { "id": "m2", "score": 0.985, "is_offensive": true, "label": "doxxing", "severity": 2, "confidence": 0.878 }
  ]
}
שדה	משמעות
score	בין 0 ל-1: כמה סביר שההודעה פוגענית, לפי הערכת המודל
is_offensive	עם OpenAI: true כשה-label הוא לא safe. עם המודל של Data 1: true כש-score הוא 0.5 ומעלה. נקבע בשרת, ולכן אפשר לשנות בלי לעדכן את התוסף
label	סוג הפגיעה: safe או אחד מה-id של GET /api/complaint-types (חוץ מ-other). כש-is_offensive הוא true, זה תמיד סוג פוגעני
severity	חומרה מ-0 עד 3. safe תמיד 0, ופגיעה תמיד לפחות 1
confidence	בין 0 ל-1: כמה המודל בטוח ב-label

מה התוסף עושה לפי severity:

חומרה	תצוגה בתוסף
0	כלום
1	סימון שקט ליד ההודעה
2	באנר אזהרה והצעה לדווח
3	אזהרה דחופה, הצעה לדווח וקישור לעזרה (למשל קו הסיוע של ער"ן או המוקד 105)

שגיאות:

400 אם messages חסר או ריק, אם יש יותר מ-50 הודעות, או אם הודעה חסרה id או text או ארוכה מדי
429 אם נשלחו יותר מדי בקשות בזמן קצר (המגבלה המדויקת תיקבע בהמשך)
401 אם המשתמשת לא מחוברת
503 אם OpenAI לא זמין, אם המפתח חסר או לא תקין, או אם התשובה של המודל לא מלאה. התוסף ינסה שוב אחר כך

‏4.6 חסימות
‏GET /api/blocklist

מחזיר את רשימת הפרופילים שהמשתמשת המחוברת חסמה. התוסף משתמש בה כדי לדעת אילו הודעות להסתיר.

שולחים: כלום.

מקבלים: 200

json
[
  {
    "profile_id": 5,
    "username": "dani_123",
    "platform": "instagram",
    "created_at": "2026-12-06T13:00:00Z"
  }
]
‏POST /api/blocklist

מוסיף פרופיל לרשימת החסומים. אם הפרופיל לא קיים במערכת, השרת יוצר אותו (אפשר לחסום גם מישהו שאף אחת לא דיווחה עליו).

שולחים:

json
{
  "username": "dani_123",
  "platform": "instagram"
}

מקבלים: 201, אובייקט אחד באותו מבנה כמו ברשימה של GET /api/blocklist.

שגיאות:

‏400 אם חסר שדה או שהפלטפורמה לא חוקית
‏409 אם הפרופיל כבר חסום
‏DELETE /api/blocklist/:profileId

מסיר פרופיל מרשימת החסומים.

לדוגמה: DELETE /api/blocklist/5

מקבלים: 204, בלי תוכן.

שגיאות: 404 אם הפרופיל לא נמצא ברשימת החסומים של המשתמשת.

‏4.7 קהילה

כל הכתובות של הקהילה דורשות התחברות, חוץ מהתבניות ורשימת התגובות (מסומנות 🔓).

‏GET /api/templates 🔓

מחזיר את תבניות הפוסטים ואת השדות של כל תבנית. אלה שתי התבניות של האפליקציה.

שולחים: כלום.

מקבלים: 200

json
[
  {
    "id": "warning",
    "name": "אזהרה",
    "requires_profile": false,
    "fields": [
      { "key": "summary", "label": "מה קרה", "type": "text", "required": true, "max_length": 500 }
    ]
  },
  {
    "id": "share",
    "name": "שיתוף",
    "requires_profile": false,
    "fields": [
      { "key": "summary", "label": "מה קרה", "type": "text", "required": true, "max_length": 500 }
    ]
  }
]

השדה id הוא הערך שנשלח ב-template_type ונשמר בטבלה. השדה name הוא מה שמוצג למשתמשת. השדה requires_profile אומר אם הפוסט חייב להיות מקושר לפרופיל. בשתי התבניות הוא לא חובה.

‏GET /api/comment-options 🔓

מחזיר את המשפטים שמותר להגיב בהם. מסד הנתונים מקבל רק אותם, ולכן אין תגובות בטקסט חופשי.

שולחים: כלום.

מקבלים: 200

json
[
  "את לא לבד",
  "שולחת לך חיזוק",
  "גם לי זה קרה!",
  "תודה על האזהרה",
  "טוב לדעת, אשים לב",
  "ממליצה לחסום את החשבון",
  "תודה ששיתפת"
]

כדאי שהאפליקציה תטען את הרשימה מכאן, ולא תחזיק רשימה משלה, כדי ששתיהן תמיד יהיו זהות.

‏GET /api/posts

מחזיר את פיד הפוסטים, מהחדש לישן, 20 פוסטים בכל עמוד.

שולחים: פרמטרים בכתובת (שניהם לא חובה)

פרמטר	הערות
template	סינון לפי תבנית: warning או share
page	מספר עמוד, מתחיל ב-1. ברירת מחדל: 1

לדוגמה: GET /api/posts?template=warning&page=2

מקבלים: 200

json
{
  "posts": [
    {
      "id": 40,
      "template_type": "warning",
      "content": { "summary": "מבקש תמונות ואחר כך מאיים" },
      "profile": { "id": 5, "username": "dani_123", "platform": "instagram" },
      "author": null,
      "is_anonymous": true,
      "comments_count": 4,
      "reactions": { "❤️": 3, "💪": 1 },
      "my_reactions": ["❤️"],
      "created_at": "2026-12-20T19:00:00Z"
    }
  ],
  "page": 1,
  "has_more": false
}
השדה profile הוא null כשהפוסט לא מקושר לפרופיל.
השדה author הוא { "username": "noa" }, או null כשהפוסט אנונימי. בפוסט אנונימי, שם הכותבת לא נשלח בכלל.
השדה reactions הוא מספר התגובות לכל אימוג'י. אימוג'י שאף אחת לא בחרה לא מופיע.
השדה my_reactions הוא האימוג'ים שהמשתמשת המחוברת בחרה. מי עוד הגיבה לא נשלח בכלל.
השדה has_more אומר אם יש עוד עמוד.

שגיאות: 400 אם page קטן מ-1, 401 אם המשתמשת לא מחוברת.

‏POST /api/posts

מפרסם פוסט חדש לפי תבנית.

שולחים:

json
{
  "template_type": "warning",
  "content": { "summary": "מבקש תמונות ואחר כך מאיים" },
  "profile": { "username": "dani_123", "platform": "instagram" },
  "is_anonymous": true
}
שדה	חובה	הערות
template_type	כן	warning או share
content	כן	השדות של התבנית. כרגע רק summary, עד 500 תווים. שדות אחרים לא נשמרים
profile	לא	על מי הפוסט. הפלטפורמה רק instagram או tiktok. אם הפרופיל לא קיים במערכת, השרת יוצר אותו
is_anonymous	לא	ברירת מחדל: false

מקבלים: 201, הפוסט החדש באותו מבנה כמו בפיד. אפשר להוסיף אותו לראש הפיד בלי לטעון הכול מחדש.

שגיאות:

‏400 אם התבנית לא קיימת (Unknown template)
‏400 אם summary חסר (Missing field: summary) או ארוך מדי (Field is too long: summary)
‏400 אם שם המשתמש או הפלטפורמה ב-profile לא תקינים
‏401 אם המשתמשת לא מחוברת
‏DELETE /api/posts/:id

מוחק פוסט של המשתמשת, כולל התגובות והאימוג'ים שלו.

מקבלים: 204, בלי תוכן.

שגיאות: 404 אם הפוסט לא קיים או שייך למשתמשת אחרת (Post not found), 401 אם המשתמשת לא מחוברת.

‏GET /api/posts/:id/comments

מחזיר את התגובות לפוסט, מהישנה לחדשה.

לדוגמה: GET /api/posts/40/comments

מקבלים: 200

json
[
  {
    "id": 101,
    "content": "תודה על האזהרה",
    "author": { "username": "maya" },
    "is_anonymous": false,
    "created_at": "2026-12-20T19:10:00Z"
  }
]

השדה author הוא null כשהתגובה אנונימית. כשאין תגובות, חוזרת רשימה ריקה [].

שגיאות: 404 אם הפוסט לא קיים (Post not found), 401 אם המשתמשת לא מחוברת.

‏POST /api/posts/:id/comments

מוסיף תגובה לפוסט.

לדוגמה: POST /api/posts/40/comments

שולחים:

json
{
  "content": "תודה על האזהרה",
  "is_anonymous": true
}
שדה	חובה	הערות
content	כן	רק אחד מהמשפטים של GET /api/comment-options, אות באות
is_anonymous	לא	ברירת מחדל: false

מקבלים: 201, התגובה החדשה באותו מבנה כמו ברשימת התגובות.

שגיאות:

‏400 אם התגובה לא מהרשימה (Comment must be one of the comment options)
‏404 אם הפוסט לא קיים (Post not found)
‏401 אם המשתמשת לא מחוברת
‏POST /api/posts/:id/reactions

מוסיף אימוג'י לפוסט. אפשר לבחור כמה אימוג'ים שונים באותו פוסט, וכל אחד פעם אחת.

שולחים:

json
{ "emoji": "❤️" }

האימוג'י חייב להיות אחד מאלה, תו בתו: ❤️ 🫂 🛡️ 💪

מקבלים: 200, המצב המעודכן של הפוסט

json
{ "reactions": { "❤️": 3, "💪": 1 }, "my_reactions": ["❤️"] }

הוספה חוזרת של אותו אימוג'י אינה שגיאה, ולא נספרת פעמיים.

‏DELETE /api/posts/:id/reactions?emoji=...

מסיר את האימוג'י שלי מהפוסט. האימוג'י נשלח בכתובת, מקודד (encodeURIComponent).

מקבלים: 200, באותו מבנה. הסרה של אימוג'י שלא בחרתי אינה שגיאה.

שגיאות (בשתי הפעולות):

‏400 אם האימוג'י לא מהרשימה (Emoji must be one of the reaction options)
‏404 אם הפוסט לא קיים (Post not found)
‏401 אם המשתמשת לא מחוברת
‏5. שינויים נדרשים בטבלאות

החוזה מניח את השינויים הבאים בטבלאות הקיימות. צריך לסגור אותם עם Data 2.

טבלה	שינוי	למה
users	id מסוג uuid, מקושר ל-auth.users של Supabase	Supabase Auth משתמש ב-uuid
reported_profiles	אילוץ ייחודיות על (platform, username)	כדי שכל אדם יופיע פעם אחת, והספירה והחיפוש יהיו נכונים
reports	הוספת source (manual / extension)	להבדיל בין דיווח ידני לדיווח מהתוסף
reports	הוספת conversation_snippet ו-detection_score (לא חובה)	לשמור את מה שהתוסף זיהה
reports	הוספת severity (0 עד 3), model_label ו-model_version (לא חובה)	לשמור מה המודל אמר, ולמדוד איפה הוא טועה
complaint_types	טבלה חדשה: key, name_he, default_severity, ו-reports.complaint_type מפנה אליה	11 הסוגים של המודל ועוד other, במקום אחד
posts	content מסוג jsonb במקום text	כל תבנית בנויה משדות קבועים
posts	הוספת profile_id (לא חובה)	לקשר פוסט לפרופיל מדווח
post_reactions	טבלה חדשה: post_id, user_id, emoji, עם אילוץ ייחודיות על שלושתם	לשמור תגובות אימוג'י, כל אחת פעם אחת
evidence	file_url שומר את הנתיב באחסון ולא קישור ציבורי (אפשר לשנות את השם ל-file_path)	הקבצים באחסון פרטי, והקישור נוצר בכל בקשה מחדש

סוגי התלונות נשמרים בטבלה complaint_types (ראו schema_v2.sql). תבניות הפוסטים לא נשמרות בטבלה, אלא כקבועים בקוד של השרת.

‏6. שאלות פתוחות
[ ] מי אחראית על הוספה והסרה של חסומים? בטבלת המשימות יש רק "endpoint שמחזיר את רשימת החסומים" (Backend 2) ו-"API פרופיל … רשימת החסומים שלי" (Backend 1).
[ ] איפה רץ השרת? Supabase Edge Functions או שרת Node/Express. POST /api/detect חייב לרוץ בצד שרת בכל מקרה.
[x] איפה רץ הזיהוי? דרך ה-API של OpenAI, מתוך השרת שלנו (ראו 4.5). אם חוזרים למודל של Data 1: הוא שרת Python נפרד (המודל שוקל כמה מאות MB), ולכן לא יכול לרוץ ב-Supabase Edge Functions. אפשרויות: Render, Railway או Hugging Face Spaces. בזמן הפיתוח הוא רץ מקומית ב-http://localhost:8001 (Data 1 ו-Backend 2).
[ ] איך התוסף מקבל את הטוקן? למשל התחברות דרך ה-popup ושמירת הטוקן ב-chrome.storage. לסגור עם Frontend 2.
[x] רשימת סוגי התלונות הסופית: 11 הסוגים של המודל ועוד other (ראו 4.1). סגור עם Data 2.
[ ] רשימת התבניות הסופית והשדות שלהן (Data 1)
[x] הסף של is_offensive (רק למודל של Data 1. עם OpenAI ראו 4.5): score של 0.5 ומעלה. החומרה 3 נקבעת בסף נפרד של 0.3 על ההסתברות לחומרה 3, כדי לא לפספס מקרים דחופים. שני הספים נשמרים בשירות הזיהוי (Data 1).
[x] מי בוחרת את complaint_type בדיווח מהתוסף? המודל מחזיר label, והתוסף ממלא אותו מראש במסך האישור. המשתמשת יכולה לשנות לפני השליחה (ראו 4.3). לאשר עם Frontend 2.
[ ] מה מגבלת הקצב של POST /api/detect? כמה בקשות בדקה מותר למשתמשת אחת.
[ ] מחיקה: אין כרגע endpoint למחיקת דיווח, פוסט או תגובה שלי. לא נדרש בגרסה הראשונה, אבל כדאי להחליט אם להוסיף.
