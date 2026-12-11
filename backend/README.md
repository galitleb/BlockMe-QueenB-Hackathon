# BlockMe Backend API

שרת FastAPI המספק נקודות קצה (REST endpoints) לאימות משתמשות, דיווח על פרופילים פוגעניים, העלאת ראיות, חיפוש פרופילים, ניהול רשימת חסימות וזיהוי טקסט פוגעני.

## טכנולוגיות ותשתית
- **Framework:** FastAPI (Python)
- **מסד נתונים ואימות:** Supabase (PostgreSQL + Auth + Storage)
- **אחסון והרצה בענן:** Render (`Root Directory: backend`, Branch: `main`)

## הרצה מקומית (Local Setup)

1. **כניסה לתיקיית הבקאנד ויצירת סביבה וירטואלית:**
   ```bash
   cd backend
   python3 -m venv venv
   source venv/bin/activate
   ```

2. **התקנת ספריות:**
   ```bash
   pip install -r requirements.txt
   ```

3. **הגדרת משתני סביבה:**
   העתיקו את `.env.example` לקובץ `.env` ומלאו את פרטי ה-Supabase שלכן:
   ```bash
   cp .env.example .env
   ```
   משתנים נדרשים:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`

4. **הפעלת השרת מקומית:**
   ```bash
   uvicorn main:app --reload
   ```
   השרת יהיה זמין בכתובת `http://127.0.0.1:8000` וממשק התיעוד האינטראקטיבי (Swagger) בכתובת `http://127.0.0.1:8000/docs`.

## קבצים קיימים בתיקייה
- `main.py` — אתחול אפליקציית FastAPI, הגדרות CORS, בדיקת תקינות (`GET /`) וחיבור ראוטרים.
- `requirements.txt` — רשימת תלויות ה-Python ש-Render מתקין.
- `.env.example` — תבנית למשתני הסביבה הנדרשים.
