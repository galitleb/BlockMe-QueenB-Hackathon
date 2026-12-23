import React, { useState } from 'react';
import { supabase } from './supabaseClient';

export default function AuthPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
        const { error } = await supabase.auth.signUp({
          email,
          password,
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
    <div className="preview-card auth-card-compact">
      <div style={{ textAlign: 'center', marginBottom: '18px' }}>
        <h2><br />{isLogin ? 'התחברות' : 'יצירת חשבון חדש'}</h2>
        <p className="card-subtitle" style={{ marginBottom: '16px' }}>
          <strong> BlockMe — המרחב הבטוח שלך ברשת 💜 </strong>
        </p>
      </div>

      {/* טאבים זהים לסרגל הניווט של האפליקציה */}
      <div className="nav-bar auth-tabs-bar">
        <button
          type="button"
          className={`nav-btn ${isLogin ? 'active' : ''}`}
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
          className={`nav-btn ${!isLogin ? 'active' : ''}`}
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

        {errorMsg && <div className="auth-error">{errorMsg}</div>}
        {successMsg && <div className="success-box">{successMsg}</div>}

        <button type="submit" className="submit-btn" disabled={loading}>
          {loading ? 'רגע...' : isLogin ? 'כניסה' : 'הרשמה'}
        </button>
        
      </form>
    </div>
  );
}
