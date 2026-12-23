import { Icon } from './Art';

// קובץ התוסף להורדה (נוצר עם npm run pack-extension).
// כשהתוסף יעלה ל-Chrome Web Store, מחליפים כאן לקישור של החנות
const EXTENSION_URL = '/blockme-extension.zip';

const FEATURES = [
  {
    icon: 'search',
    title: 'מזהה הודעות פוגעניות',
    text: 'התוסף בודק את ההודעות שמגיעות אלייך באינסטגרם. ליד הודעה פוגענית קלה תופיע אזהרה, והודעות חמורות יותר יוסתרו.',
  },
  {
    icon: 'extension',
    title: 'מסתיר שיחות עם חסומים',
    text: 'שיחה עם מי שחסמת או דיווחת עליו מוסתרת. תמיד אפשר ללחוץ על "הצג בכל זאת".',
  },
  {
    icon: 'report',
    title: 'מדווח מתוך השיחה',
    text: 'אפשר לדווח בלחיצה אחת, והדיווח יופיע בפרופיל שלך כאן. בהודעה מסוכנת במיוחד התוסף מדווח וחוסם אוטומטית.',
  },
];

const STEPS = [
  {
    title: 'הורדה ופתיחה של הקובץ',
    text: (
      <>
        הורידי את קובץ ה-ZIP ופתחי אותו. תקבלי תיקייה בשם <bdi dir="ltr">extension</bdi>. שמרי אותה במקום קבוע,
        כי התוסף מפסיק לעבוד אם מוחקים אותה.
      </>
    ),
  },
  {
    title: 'פתיחת עמוד התוספים',
    text: (
      <>
        העתיקי את הכתובת <code dir="ltr">chrome://extensions</code> לשורת הכתובת בכרום ולחצי Enter.
      </>
    ),
  },
  {
    title: 'הפעלת מצב מפתחים',
    text: (
      <>
        הפעילי את המתג <bdi dir="ltr">Developer mode</bdi> בפינה העליונה של העמוד.
      </>
    ),
  },
  {
    title: 'טעינת התוסף',
    text: (
      <>
        לחצי על <bdi dir="ltr">Load unpacked</bdi> ובחרי את התיקייה <bdi dir="ltr">extension</bdi>.
      </>
    ),
  },
  {
    title: 'התחברות',
    text: 'בלשונית שתיפתח, התחברי עם אותו אימייל וסיסמה שבהם נכנסת לכאן. אם אינסטגרם כבר פתוח, רענני אותו.',
  },
];

export default function ExtensionPage() {
  return (
    <div className="extension-page">
      <section className="hero">
        <h1>
          תוסף לכרום - <span className="accent-word">שומרות עלייך בזמן אמת</span>
        </h1>
        <a className="submit-btn download-btn" href={EXTENSION_URL} download>
          <Icon name="download" />
          הורדת התוסף
        </a>
      </section>

      <div className="extension-panels">
        <section className="extension-panel tone-pink">
          <h2>מה התוסף עושה?</h2>
          <ul className="info-list feature-boxes">
            {FEATURES.map((feature) => (
              <li key={feature.title}>
                <span className="avatar-disc"><Icon name={feature.icon} /></span>
                <div>
                  <strong>{feature.title}</strong>
                  <p>{feature.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="extension-panel tone-lilac">
          <h2>איך מתקינים?</h2>
          <ol className="info-list">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="avatar-disc step-number" aria-hidden="true">{index + 1}</span>
                <div>
                  <strong>{step.title}</strong>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
