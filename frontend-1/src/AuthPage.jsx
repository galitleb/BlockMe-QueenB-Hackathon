import React, { useState } from 'react';
import { supabase } from './supabaseClient';
import { HeroArt } from './Art';

export default function AuthPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setLoading(true);

    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
      } else {
        const cleanParentEmail = parentEmail.trim();
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: cleanParentEmail
            ? { data: { parent_email: cleanParentEmail } }
            : undefined,
        });
        if (error) throw error;
        setSuccessMsg('נרשמת בהצלחה! בדקי את המייל לאימות החשבון (אם נדרש).');
      }
     } catch (err) {
        const msg = (err.message || '').toLowerCase();
        if (msg.includes('invalid login credentials')) {
          setErrorMsg('אימייל או סיסמה שגויים.');
        } else if (msg.includes('user already registered')) {
          setErrorMsg('כבר קיים חשבון עם כתובת האימייל הזו.');
        } else if (msg.includes('email not confirmed')) {
          setErrorMsg('יש לאמת את כתובת האימייל לפני ההתחברות.');
        } else if (msg.includes('password')) {
          setErrorMsg('הסיסמה חייבת להכיל לפחות 6 תווים.');
        } else {
          setErrorMsg('אירעה שגיאה, נסי שוב.');
        }
      } finally {
        setLoading(false);
      }
  };

  return (
    <div className="auth-page">
      <div className="auth-panel">
      <div className="auth-heading">
        <h2>{isLogin ? 'התחברות' : 'יצירת חשבון חדש'}</h2>
        <p className="card-subtitle">
          <strong> BlockMe — המרחב הבטוח שלך ברשת 💜 </strong>
        </p>
      </div>

      {/* טאבים זהים לסרגל הניווט של האפליקציה */}
      <div className="toggle-tabs">
        <button
          type="button"
          className={`toggle-tab ${isLogin ? 'active' : ''}`}
          onClick={() => {
            setIsLogin(true);
            setErrorMsg('');
            setSuccessMsg('');
          }}
        >
          התחברות
        </button>
        <button
          type="button"
          className={`toggle-tab ${!isLogin ? 'active' : ''}`}
          onClick={() => {
            setIsLogin(false);
            setErrorMsg('');
            setSuccessMsg('');
          }}
        >
          הרשמה
        </button>
      </div>

      <form className="report-form" onSubmit={handleSubmit}>
        <div className="form-group">
          <label>אימייל:</label>
          <input
            type="email"
            dir="ltr"
            className="form-input"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="form-group">
          <label>סיסמה:</label>
          <input
            type="password"
            dir="ltr"
            className="form-input"
            placeholder="לפחות 6 תווים"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            required
          />
        </div>
     
                 {!isLogin && (
          <div className="form-group">
            <label>מייל הורה / איש קשר (אופציונלי):</label>
            <input
              type="email"
              dir="ltr"
              className="form-input"
              placeholder="parent@example.com"
              value={parentEmail}
              onChange={(e) => setParentEmail(e.target.value)}
            />
            <small style={{ fontSize: '0.82rem', opacity: 0.8, lineHeight: 1.4 }}>
              תרצי שהמייל הזה יקבל התראה אם יזוהו הודעות חמורות או פוגעניות בחשבון? השדה הוא רשות בלבד.
            </small>
          </div>
        )}

        {errorMsg && <div className="auth-error">{errorMsg}</div>}
        {successMsg && <div className="success-box">{successMsg}</div>}

        <button type="submit" className="submit-btn" disabled={loading}>
          {loading ? 'רגע...' : isLogin ? 'כניסה' : 'הרשמה'}
        </button>
        
      </form>
      </div>
      <div className="hero-media"><HeroArt /></div>
    </div>
  );
}
