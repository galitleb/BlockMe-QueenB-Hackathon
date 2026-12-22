import React, { useState, useEffect } from 'react';
import './App.css';
import { supabase } from './supabaseClient';
import AuthPage from './AuthPage';
import {
  getComplaintTypes,
  getMyReports,
  getBlocklist,
  blockUser,
  unblockUser,
  createReport,
  uploadReportEvidence,
  searchProfiles,
  getCommentOptions,
  getPosts,
  createPost,
  getPostComments,
  addPostComment,
} from './api';

// נתוני דמה ראשוניים למסך החיפוש)
const INITIAL_REPORTED_PROFILES = [
  {
    id: 1,
    username: 'david_k_99',
    platform: 'instagram',
    profileLink: '[suspicious link removed]',
    reportsCount: 5,
    categoryCounts: {
      'הטרדה': 2,
      'איומים': 3,
      'התחזות': 0,
      'הונאה': 0,
    },
  },
  {
    id: 2,
    username: 'noam.official_',
    platform: 'instagram',
    profileLink: 'https://www.instagram.com/fake_account_check_02',
    reportsCount: 2,
    categoryCounts: {
      'הטרדה': 0,
      'איומים': 0,
      'התחזות': 1,
      'הונאה': 1,
    },
  },
  {
    id: 3,
    username: 'yossi_trades',
    platform: 'instagram',
    profileLink: '[suspicious link removed]',
    reportsCount: 7,
    categoryCounts: {
      'הטרדה': 0,
      'איומים': 0,
      'התחזות': 0,
      'הונאה': 7,
    },
  },
];

const INITIAL_COMMUNITY_POSTS = [];

export default function App() {
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [activeTab, setActiveTab] = useState(
    () => localStorage.getItem('activeTab') || 'home'
  );

  useEffect(() => {
    localStorage.setItem('activeTab', activeTab);
  }, [activeTab]);

  const [reportedProfiles, setReportedProfiles] = useState(INITIAL_REPORTED_PROFILES);
  const [platform, setPlatform] = useState('Instagram');
  const [profileLink, setProfileLink] = useState('');
  const [selectedCategories, setSelectedCategories] = useState(['harassment']);
  const [otherCategory, setOtherCategory] = useState('');
  const [description, setDescription] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [screenshotFile, setScreenshotFile] = useState(null);
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [apiError, setApiError] = useState('');
  const [lastReportedData, setLastReportedData] = useState(null);
  const [isAutoPostPublished, setIsAutoPostPublished] = useState(false); 
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [highlightedPostId, setHighlightedPostId] = useState(null);
  
  useEffect(() => {
    setApiError('');
  }, [activeTab]);

  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    // בדיקה אם המשתמשת כבר מחוברת כשהעמוד נטען
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setAuthLoading(false);
    });

    // הבדיקה לכל התחברות, הרשמה או התנתקות
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  
  // טעינת נתונים מהשרת (סוגי תלונות, תגובות, פרופיל וקהילה)
  useEffect(() => {
    getComplaintTypes()
      .then((types) => {
        if (Array.isArray(types) && types.length > 0) setCategoryOptions(types);
      })
      .catch(() => {});

    getCommentOptions()
      .then((options) => {
        if (Array.isArray(options) && options.length > 0) setPresetComments(options);
      })
      .catch(() => {});

    if (!session) return;

    Promise.allSettled([getMyReports(), getBlocklist(), getPosts()]).then(
      ([reportsRes, blocklistRes, postsRes]) => {
        if (reportsRes.status === 'fulfilled' && Array.isArray(reportsRes.value)) {
          setMyReports(reportsRes.value);
        }
        if (blocklistRes.status === 'fulfilled' && Array.isArray(blocklistRes.value)) {
          setBlockedProfiles(blocklistRes.value);
        }
        if (postsRes.status === 'fulfilled' && Array.isArray(postsRes.value?.posts)) {
          const loadedPosts = postsRes.value.posts;
          setPosts(loadedPosts);

          Promise.all(
            loadedPosts.map(async (post) => {
              if (!post.comments_count) return post;
              try {
                const res = await getPostComments(post.id);
                const comments = Array.isArray(res) ? res : (res?.comments || []);
                return { ...post, comments };
              } catch {
                return post;
              }
            })
          ).then((postsWithComments) => {
            setPosts(postsWithComments);
          });
        }
      }
    );
  }, [session]);

  const handleSearchSubmit = async (e) => {
      e.preventDefault();
      const query = searchInput.trim();
      setActiveSearch(query);
      if (query.length < 2) return;

      setApiError('');
      try {
        const results = await searchProfiles(query, 'instagram');
        const formatted = (results || []).map((p) => ({
          id: p.id,
          username: p.username,
          platform: p.platform,
          profileLink: `https://www.instagram.com/${p.username}`,
          reportsCount: p.reports_count ?? 0,
          complaintTypes: p.complaint_types || [],
        }));
        setReportedProfiles(formatted);
      } catch (err) {
        setApiError(err.message || 'שגיאה בחיפוש פרופיל');
      }
    };

    const handleToggleBlock = async (profile) => {
    const rawUsername = profile.username.replace(/^@/, '').toLowerCase();
    const existing = blockedProfiles.find(
      (b) => b.username.replace(/^@/, '').toLowerCase() === rawUsername
    );

    try {
      if (existing) {
        const targetId = existing.profile_id || existing.id;
        await unblockUser(targetId);
        setBlockedProfiles((prev) =>
          prev.filter((b) => (b.profile_id || b.id) !== targetId)
        );
      } else {
        const added = await blockUser(
          rawUsername,
          (profile.platform || 'instagram').toLowerCase()
        );
        setBlockedProfiles((prev) => [
          {
            id: added?.id || added?.profile_id || Date.now(),
            profile_id: added?.profile_id || added?.id,
            username: added?.username || rawUsername,
            platform: added?.platform || (profile.platform || 'instagram').toLowerCase(),
            ...(typeof added === 'object' && added !== null ? added : {}),
          },
          ...prev,
        ]);
      }
    } catch (err) {
      setApiError(err.message || 'שגיאה בעדכון החסימה');
    }
  };
  
  const handleReportSubmit = async (e) => {
    e.preventDefault();
    if (!profileLink.trim()) return;

    setIsSubmitting(true);
    setApiError('');

    const extractedName =
      profileLink.replace(/\/+$/, '').split('/').pop()?.replace(/^@/, '') ||
      profileLink.trim();

    const complaintType = selectedCategories[0] || 'other';
    const fullDescription =
      complaintType === 'other' && otherCategory.trim()
        ? `${otherCategory.trim()}${description.trim() ? ' - ' + description.trim() : ''}`
        : description.trim();

    try {
      const created = await createReport({
        username: extractedName,
        platform: platform.toLowerCase(),
        profileUrl: profileLink.trim(),
        complaintType,
        description: fullDescription,
        isAnonymous,
      });

      if (screenshotFile && created?.id) {
        try {
          await uploadReportEvidence(created.id, screenshotFile);
        } catch {
          // הדיווח עצמו נשמר, ממשיכים למסך אישור גם אם העלאת התמונה נכשלה בשרת
        }
      }

      setLastReportedData({
        platform: platform.toLowerCase(),
        profileLink: profileLink.trim(),
        categories: selectedCategories.map(
          (id) => categoryOptions.find((opt) => opt.id === id)?.label || id
        ),
      });
      setIsAutoPostPublished(false);
      setIsSubmitted(true);

      // רענון רשימת הדיווחים שלי בפרופיל
      getMyReports()
        .then((reps) => Array.isArray(reps) && setMyReports(reps))
        .catch(() => {});
    } catch (err) {
      setApiError(err.message || 'שגיאה בשליחת הדיווח');
    } finally {
      setIsSubmitting(false);
    }
  };


  //  נתוני קהילה 
  const [posts, setPosts] = useState([]);
  const [postTemplate, setPostTemplate] = useState('אזהרה');
  const [postPlatform, setPostPlatform] = useState('Instagram');
  const [postTargetLink, setPostTargetLink] = useState('');
  const [postSummary, setPostSummary] = useState('');
  const [commentInputs, setCommentInputs] = useState({});
  const [userReactions, setUserReactions] = useState({});

  // נתוני פרופיל אישי 
  const [showAllReports, setShowAllReports] = useState(false);
  const [showAllPosts, setShowAllPosts] = useState(false);

  const [myReports, setMyReports] = useState([]);

  const [myPostIds, setMyPostIds] = useState([]);

  useEffect(() => {
    if (!session?.user?.id) {
      setMyPostIds([]);
      return;
    }
    try {
      const saved = JSON.parse(
        localStorage.getItem(`blockme_my_posts_${session.user.id}`) || '[]'
      );
      setMyPostIds(Array.isArray(saved) ? saved : []);
    } catch {
      setMyPostIds([]);
    }
  }, [session?.user?.id]);

  const rememberMyPostId = (postId) => {
    if (!postId || !session?.user?.id) return;
    setMyPostIds((prev) => {
      if (prev.includes(postId)) return prev;
      const next = [postId, ...prev];
      localStorage.setItem(
        `blockme_my_posts_${session.user.id}`,
        JSON.stringify(next)
      );
      return next;
    });
  };

    const myPosts = posts.filter(
      (p) =>
        p.isMine ||
        myPostIds.includes(p.id) ||
        (session?.user?.id && p.user_id === session.user.id)
    );

  const [blockedProfiles, setBlockedProfiles] = useState([]);

  const [categoryOptions, setCategoryOptions] = useState([
    { id: 'harassment', label: 'הטרדה' },
    { id: 'threat', label: 'איום' },
    { id: 'impersonation', label: 'התחזות' },
    { id: 'other', label: 'אחר' },
  ]);
  const [openCommentPostId, setOpenCommentPostId] = useState(null);

  const templateOptions = ['אזהרה', 'שיתוף'];

  const [presetComments, setPresetComments] = useState([
    'את לא לבד',
    'שולחת לך חיזוק',
    'גם לי זה קרה!',
    'תודה על האזהרה',
    'טוב לדעת, אשים לב',
    'ממליצה לחסום את החשבון',
    'תודה ששיתפת',
  ]);

  const reactionEmojis = ['❤️', '🫂', '🛡️', '💪'];

  const toggleCategory = (cat) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };


  const handleResetReport = () => {
    setProfileLink('');
    setSelectedCategories(['harassment']);
    setOtherCategory('');
    setDescription('');
    setScreenshotName('');
    setIsSubmitted(false);
  };
  // פרסום פוסט בקהילה לפי תבנית
    const handlePostSubmit = async (e) => {
      e.preventDefault();
      if (!postSummary.trim()) return;

      setIsSubmitting(true);
      setApiError('');

      const templateType =
        postTemplate === 'שיתוף' || postTemplate === 'share' ? 'share' : 'warning';
      const profileUsername = postTargetLink.trim()
        ? postTargetLink.trim().replace(/\/+$/, '').split('/').pop()?.replace(/^@/, '')
        : undefined;

      try {
        const created = await createPost({
          templateType,
          summary: postSummary.trim(),
          profileUsername,
          isAnonymous: true,
        });

        setPosts((prev) => [{ ...created, isMine: true, comments: [] }, ...prev]);
        rememberMyPostId(created?.id);
        setPostTargetLink('');
        setPostSummary('');
      } catch (err) {
        setApiError(err.message || 'שגיאה בפרסום הפוסט');
      } finally {
        setIsSubmitting(false);
      }
    };

    // הוספת תגובה תומכת קבועה
    const handlePresetComment = async (postId, commentText) => {
      setApiError('');
      try {
        const createdComment = await addPostComment(postId, {
          content: commentText,
          isAnonymous: true,
        });

        setPosts((prev) =>
          prev.map((post) =>
            post.id === postId
              ? {
                  ...post,
                  comments: [...(post.comments || []), createdComment],
                  comments_count: (post.comments_count || 0) + 1,
                }
              : post
          )
        );
        setOpenCommentPostId(null);
      } catch (err) {
        setApiError(err.message || 'שגיאה בשליחת התגובה');
      }
    };

  // לחיצה על אימוגי
  const handleToggleReaction = (postId, emoji) => {
    const currentUserReactions = userReactions[postId] || [];
    const alreadyReacted = currentUserReactions.includes(emoji);

    setUserReactions((prev) => ({
      ...prev,
      [postId]: alreadyReacted
        ? currentUserReactions.filter((e) => e !== emoji)
        : [...currentUserReactions, emoji],
    }));

    setPosts((prev) =>
      prev.map((post) => {
        if (post.id !== postId) return post;
        const currentCount = post.reactions?.[emoji] || 0;
        return {
          ...post,
          reactions: {
            ...(post.reactions || {}),
            [emoji]: alreadyReacted ? Math.max(0, currentCount - 1) : currentCount + 1,
          },
        };
      })
    );
  };
  // הוספת תגובה לפוסט קיים
  const handleAddComment = (e, postId) => {
    e.preventDefault();
    const text = (commentInputs[postId] || '').trim();
    if (!text) return;

    setPosts((prev) =>
      prev.map((post) =>
        post.id === postId
          ? {
              ...post,
              comments: [
                ...post.comments,
                { id: Date.now(), author: 'משתמשת אנונימית', text },
              ],
            }
          : post
      )
    );

    setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
  };

    // הוספה או הסרה של תגובת אימוג'י לפוסט
  const handleReactionClick = (postId, emoji) => {
    const key = `${postId}-${emoji}`;
    const alreadyReacted = !!userReactions[key];

    setUserReactions((prev) => ({
      ...prev,
      [key]: !alreadyReacted,
    }));

    setPosts((prev) =>
      prev.map((post) => {
        if (post.id !== postId) return post;
        const currentCount = post.reactions?.[emoji] || 0;
        return {
          ...post,
          reactions: {
            ...post.reactions,
            [emoji]: alreadyReacted ? Math.max(0, currentCount - 1) : currentCount + 1,
          },
        };
      })
    );
  };

  
  // סינון חיפוש ת
  const normalizeText = (text) => text.toLowerCase().replace(/[@._\s]/g, '');

  // פרסום פוסט תבניתי אוטומטי לקהילה מיד אחרי דיווח
  const handleAutoPublishFromReport = async () => {
    if (!lastReportedData || isAutoPostPublished) return;

    const categoriesText =
      lastReportedData.categories?.length > 0
        ? lastReportedData.categories.join(', ')
        : 'התנהגות פוגענית';

    const profileUsername = lastReportedData.profileLink?.trim()
      ? lastReportedData.profileLink.trim().replace(/\/+$/, '').split('/').pop()?.replace(/^@/, '')
      : undefined;

    const summary = `היי, דיווחתי הרגע על הפרופיל הזה בעקבות ${categoriesText}. ממליצה לכולן לשים לב ולחסום אותו אצלכן 🛡️`;

    setApiError('');
    try {
      const created = await createPost({
        templateType: 'warning',
        summary,
        profileUsername,
        isAnonymous: true,
      });

      setPosts((prev) => [{ ...created, isMine: true, comments: [] }, ...prev]);
      rememberMyPostId(created?.id);
      setIsAutoPostPublished(true);
    } catch (err) {
      setApiError(err.message || 'שגיאה בפרסום הפוסט האוטומטי');
    }
  };

      // מעבר מפוסט בפרופיל לפוסט בקהילה
    const handleGoToCommunityPost = (postId) => {
      setActiveTab('community');
      setHighlightedPostId(postId);

      setTimeout(() => {
        const el = document.getElementById(`community-post-${postId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);

      setTimeout(() => { setHighlightedPostId(null); }, 2500); };

          if (authLoading) {
        return <div className="loading-screen">טוען...</div>;
      }

        return (
          <div dir="rtl" className={`app-wrapper ${isDarkMode ? 'dark' : ''}`}>
            {/* סרגל עליון */}
            <header className="top-header">
              <h1 className="logo-title">BlockMe</h1>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                {session && (
                  <button
                    type="button"
                    className="clear-search-btn"
                    onClick={() => {
                      localStorage.removeItem('activeTab');
                      setActiveTab('home');
                      supabase.auth.signOut();
                    }}
                  >
                    התנתקות
                  </button>
                )}
                <button
                  className="theme-btn"
                  onClick={() => setIsDarkMode(!isDarkMode)}
                >
                  {isDarkMode ? 'מצב בהיר' : 'מצב כהה'}
                </button>
              </div>
            </header>

          {!session ? (
            <main className="main-container">
              <AuthPage />
         </main>
      ) : (
         <>
             
      {/* סרגל כלים */}
      <nav className="nav-bar">
        <button
          className={`nav-btn ${activeTab === 'home' ? 'active' : ''}`}
          onClick={() => setActiveTab('home')}
        >
          דף הבית
        </button>

        <button
          className={`nav-btn ${activeTab === 'report' ? 'active' : ''}`}
          onClick={() => setActiveTab('report')}
        >
          דיווח ידני
        </button>

        <button
          className={`nav-btn ${activeTab === 'search' ? 'active' : ''}`}
          onClick={() => setActiveTab('search')}
        >
          חיפוש פרופיל
        </button>

        <button
          className={`nav-btn ${activeTab === 'community' ? 'active' : ''}`}
          onClick={() => setActiveTab('community')}
        >
          קהילה
        </button>

        <button
          className={`nav-btn ${activeTab === 'profile' ? 'active' : ''}`}
          onClick={() => setActiveTab('profile')}
        >
          פרופיל אישי
        </button>
      </nav>

      {/* האזור המרכזי */}
      <main className="main-container">
        {activeTab === 'home' && (
          <div className="preview-card" style={{ textAlign: 'center' }}>
            <h1> BlockMe </h1>
            <h2> המרחב הבטוח שלך ברשת🫂</h2>
            <p>
              BlockMe הוא המרחב הבטוח שלך לגלישה רגועה יותר ברשתות החברתיות.
            </p>
            <div className="home-grid">
              <div className="feature-card" onClick={() => setActiveTab('report')}>
                <strong> דיווח בראש שקט</strong>
                <p>אפשרות לדווח על משתמשים פוגעניים באופן אנונימי או מזוהה.</p>
              </div>
              
              <div className="feature-card" onClick={() => setActiveTab('search')}>
                <strong> חיפוש פרופילים </strong>
                <p>מנוע חיפוש מהיר לבדיקה אם פרופיל כבר דווח במערכת.</p>
             </div>

             <div className="feature-card" onClick={() => setActiveTab('community')}>
                <strong> קהילה שמבינה אותך </strong>
                <p>מקום לשיתוף אזהרות ועדכונים בתבניות קבועות ומסודרות.</p>
             </div>
              
             <div className="feature-card">
               <strong>  ליווי בטוח בגלישה</strong>
               <p>
                 תוסף כרום שמזהה שיחות פוגעניות, מקפיץ התראות ומסתיר משתמשים שבחרת לחסום.
               </p>
             </div>
           </div>  
           <br /><h3>קול אחד קטן שומר על קהילה שלמה.<br />תודה שאת עוזרת להפוך את הרשת למקום נעים יותר.</h3>
           <div style={{ fontSize: '2.2rem', marginBottom: '8px' }}>💜</div>
          </div>
        )}

        {activeTab === 'report' && (
          <div className="preview-card">
            <h2>דיווח ידני על משתמש פוגעני</h2>
            <p className="card-subtitle">
              הדביקי את הקישור לפרופיל ומלאי את פרטי המקרה. הדיווח נשמר במאגר המוגן ומסייע להזהיר משתמשות אחרות.
            </p>

            {isSubmitted ? (
              <div className="success-box" style={{ textAlign: 'center', padding: '24px 18px' }}>
                <div style={{ fontSize: '2.2rem', marginBottom: '8px' }}>💜</div>
                <h3 style={{ margin: '0 0 8px 0' , fontSize: '1.40rem'}}>תודה על הדיווח!</h3>
                <p style={{ margin: '0 0 12px 0', fontSize: '1.10rem', fontWeight: '600', color: '#6d28d9'  }}>
                  עזרת לעוד מישהי להישמר ולהרגיש בטוחה יותר ברשת.
                </p>

                <p style={{ fontSize: '0.9rem', opacity: 0.85, marginBottom: '16px' }}>
                  דיווחת על הפרופיל ({platform}):
                  <br />
                  <span
                    dir="ltr"
                    style={{
                      display: 'inline-block',
                      margin: '6px 0',
                      fontWeight: '600',
                      wordBreak: 'break-all',
                    }}
                  >
                    {profileLink}
                  </span>
                  <br />
                  קטגוריות:{' '}
                  <strong>
                    {selectedCategories
                      .map((c) => {
                        if (c === 'other' && otherCategory) return `אחר (${otherCategory})`;
                        return categoryOptions.find((opt) => opt.id === c)?.label || c;
                      })
                      .join(', ')}
                  </strong>
                  {' '}| מצב: {isAnonymous ? 'אנונימי (זהותך מוסתרת)' : 'מזוהה'}.
                </p>

                <div className="auto-post-box">
                  <p className="auto-post-question">
                    <strong><br /> תרצי להעלות פוסט אנונימי לקהילה על הדיווח כדי להזהיר אחרות?</strong>
                  </p>

                  {!isAutoPostPublished ? (
                    <button
                      type="button"
                      className="submit-btn"
                      onClick={handleAutoPublishFromReport}
                    >
                      פרסם פוסט אוטומטי בקהילה
                    </button>
                  ) : (
                    <div className="auto-post-done">
                      <span>הפוסט פורסם בקהילה ✓</span>
                      <button
                        type="button"
                        className="clear-search-btn"
                        onClick={() => setActiveTab('community')}
                      >
                        צפייה בקהילה
                      </button>
                    </div>
                  )}
                </div>

                <br />
                <button className="secondary-btn" onClick={handleResetReport}>
                   שליחת דיווח נוסף
                </button>
              </div>
            ) :  (
              <form className="report-form" onSubmit={handleReportSubmit}>
                <div className="form-group">
                  <label>פלטפורמה:</label>
                  <select
                    className="form-input"
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value)}
                  >
                    <option value="Instagram">Instagram</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>קישור לפרופיל הפוגעני:</label>
                  <input
                    type="url"
                    dir="ltr"
                    className="form-input"
                    placeholder="https://www.instagram.com/username"
                    value={profileLink}
                    onChange={(e) => setProfileLink(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label>סוג התלונה (ניתן לבחור כמה):</label>
                    <div className="tags-container">
                      {categoryOptions.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          className={`tag-chip ${selectedCategories.includes(cat.id) ? 'selected' : ''}`}
                          onClick={() => toggleCategory(cat.id)}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                    {selectedCategories.includes('other') && (
                    <input
                      type="text"
                      className="form-input"
                      style={{ marginTop: '8px' }}
                      placeholder="פרטי את סוג התלונה..."
                      value={otherCategory}
                      onChange={(e) => setOtherCategory(e.target.value)}
                    />
                  )}
                </div>

                <div className="form-group">
                  <label>תיאור המקרה:</label>
                  <textarea
                    rows="3"
                    className="form-input"
                    placeholder="ספרי בקצרה מה קרה..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label>צילום מסך (אופציונלי):</label>
                  <input
                    type="file"
                    accept="image/*"
                    className="form-input"
                       onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      setScreenshotFile(file);
                      setScreenshotName(file?.name || '');
                    }}
                  />
                  {screenshotName && <small>קובץ נבחר: {screenshotName}</small>}
                </div>

                <div className="anon-box">
                  <div>
                    <div className="anon-title">מצב אנונימי</div>
                    <div className="anon-desc">
                      {isAnonymous
                        ? 'הזהות שלך מוסתרת מהקהילה'
                        : 'הדיווח יופיע עם שם המשתמש שלך'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`toggle-btn ${isAnonymous ? 'on' : ''}`}
                    onClick={() => setIsAnonymous(!isAnonymous)}
                  >
                    {isAnonymous ? 'מופעל' : 'כבוי'}
                  </button>
                </div>
                {apiError && <p style={{ color: '#dc2626', marginBottom: '10px', fontSize: '0.9rem' }}>{apiError}</p>}
                <button type="submit" className="submit-btn" disabled={isSubmitting}>
                  {isSubmitting ? 'שולח... (השרת מתעורר, עד דקה)' : 'שליחת דיווח'}
                </button>
                
              </form>
            )}
          </div>
        )}

        {activeTab === 'search' && (
          <div className="preview-card">
            <h2>חיפוש פרופיל במאגר</h2>
            <p className="card-subtitle">
              בדקי אם התקבלו דיווחים קודמים לפני שאת מתקשרת עם פרופיל חדש.
            </p>

            {/* שורת חיפוש - שולחת רק בלחיצה על Enter או על הכפתור */}
            <form className="search-form" onSubmit={handleSearchSubmit}>
              <input
                type="text"
                className="form-input"
                placeholder="הקלידי שם משתמש או קישור ולחצי Enter..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (e.target.value.trim() === '') {
                    setActiveSearch('');
                  }
                }}
              />
              <button type="submit" className="search-btn">
                חיפוש
              </button>
            </form>

            {/* כותרת דינמית: תוצאות חיפוש או הצעות פרופילים מדווחים */}
            <div className="search-results-header">
              <h3>
                {activeSearch
                  ? `תוצאות עבור "${activeSearch}"`
                  : '🔥 פרופילים שדווחו הרבה לאחרונה'}
              </h3>
              {activeSearch && (
                <button
                  type="button"
                  className="clear-search-btn"
                  onClick={() => {
                    setSearchInput('');
                    setActiveSearch('');
                  }}
                >
                  נקה חיפוש
                </button>
              )}
            </div>

            <div className="feed-list">
              {(() => {
                const listToShow = activeSearch
                  ? reportedProfiles.filter(
                      (p) =>
                        p.username.toLowerCase().includes(activeSearch.toLowerCase()) ||
                        p.profileLink.toLowerCase().includes(activeSearch.toLowerCase())
                    )
                  : [...reportedProfiles]
                      .sort((a, b) => b.reportsCount - a.reportsCount)
                      .slice(0, 4);

                if (listToShow.length === 0) {
                  return (
                    <div className="profile-list-item">
                      לא נמצאו דיווחים על הפרופיל הזה במאגר.
                    </div>
                  );
                }

                return listToShow.map((profile) => {
                  const cleanHandle = profile.username.startsWith('@')
                    ? profile.username
                    : `@${profile.username}`;

                  const isBlocked = blockedProfiles.some(
                    (b) =>
                      (b.username || '').replace(/^@/, '').toLowerCase() ===
                      cleanHandle.replace(/^@/, '').toLowerCase()
                  );

                  return (
                    <div key={profile.id} className="profile-list-item search-result-card">
                      <div>
                        <strong>{cleanHandle}</strong>
                        <div className="post-meta">
                          {profile.platform} • {profile.reportsCount} דיווחים
                        </div>
                        {profile.categoryCounts && (
                          <div className="search-categories-row">
                            {Object.entries(profile.categoryCounts).map(([cat, count]) => (
                              <span key={cat} className="template-badge">
                                {cat}: {count}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        className={`block-btn ${isBlocked ? 'blocked' : ''}`}
                        onClick={() => handleToggleBlock(profile)}
                      >
                        {isBlocked ? 'חסום ✓' : 'חסום פרופיל'}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}
        {activeTab === 'community' && (
          <div className="preview-card">
            <h2>פיד קהילה ותמיכה</h2>
            <p className="card-subtitle">
              מרחב בטוח לשיתוף חוויות, אזהרות ותמיכה הדדית.
            </p>

            {/* טופס פרסום לפי תבנית */}
            <form className="community-composer" onSubmit={handlePostSubmit}>
              <div className="form-group">
                <label>בחרי תבנית פרסום:</label>
                <div className="tags-container">
                  {templateOptions.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      className={`tag-chip ${postTemplate === tpl ? 'selected' : ''}`}
                      onClick={() => setPostTemplate(tpl)}
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-group">
                <label>פלטפורמה:</label>
                <select
                  className="form-input"
                  value={postPlatform}
                  onChange={(e) => setPostPlatform(e.target.value)}
                >
                  <option value="Instagram">Instagram</option>
                </select>
              </div>

              <div className="form-group">
                <label>קישור לפרופיל (אופציונלי):</label>
                <input
                  type="url"
                  dir="ltr"
                  className="form-input"
                  placeholder="https://www.instagram.com/username"
                  value={postTargetLink}
                  onChange={(e) => setPostTargetLink(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>תמצית המקרה (קצר וממוקד):</label>
                <input
                  type="text"
                  maxLength={140}
                  className="form-input"
                  placeholder="תארי במשפט אחד קצר מה קרה..."
                  value={postSummary}
                  onChange={(e) => setPostSummary(e.target.value)}
                  required
                />
              </div>

              <button type="submit" className="submit-btn" disabled={isSubmitting}>
                 {isSubmitting ? 'מפרסם...' : 'פרסום בקהילה'}
              </button>
            </form>

             {/* פיד הפוסטים */}
            <div className="feed-list">
              {posts.map((post) => {
                const myPostReactions = userReactions[post.id] || [];
                const isMenuOpen = openCommentPostId === post.id;
                const postText = post.content?.summary || post.summary || post.body || '';
                const postTemplate =
                  post.template_type === 'warning'
                    ? 'אזהרה'
                    : post.template_type === 'share'
                    ? 'שיתוף'
                    : post.template || 'שיתוף';
                const postPlatform = post.profile?.platform || post.platform;
                const postTarget = post.profile?.username ? `@${post.profile.username}` : post.targetLink;
                const postDate = post.created_at
                  ? new Date(post.created_at).toLocaleDateString('he-IL')
                  : post.date || 'היום';

                return (

                  <div key={post.id}
                        id={`community-post-${post.id}`}
                        className={`post-card ${highlightedPostId === post.id ? 'highlighted-post' : ''}`}>
                    <div className="post-header">
                      <span className="template-badge">{postTemplate}</span>
                      <span className="post-meta">
                        {postPlatform ? `${postPlatform} • ` : ''}
                        {postDate}
                      </span>
                    </div>

                    {postTarget && (
                      <div className="post-target">
                        פרופיל מדווח: {postTarget}
                      </div>
                    )}

                    <div className="post-body">{postText}</div>

                    {/* אימוג'ים מהירים + כפתור תגובה תומכת */}
                      <div className="post-actions-row">
                        <div className="emoji-reactions">
                          {reactionEmojis.map((emoji) => {
                            const isActive = myPostReactions.includes(emoji);
                            const count = post.reactions?.[emoji] || 0;
                            return (
                              <button
                                key={emoji}
                                type="button"
                                className={`emoji-btn ${isActive ? 'active' : ''}`}
                                onClick={() => handleToggleReaction(post.id, emoji)}
                              >
                                {emoji} {count}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          className="add-support-btn"
                          onClick={() => setOpenCommentPostId(isMenuOpen ? null : post.id)}
                        >
                          {isMenuOpen ? 'סגור ✕' : '+ הוספת תגובה תומכת'}
                        </button>
                      </div>

                    {/* תפריט התגובות הקבועות */}
                    {isMenuOpen && (
                      <div className="preset-comments-menu">
                        {presetComments.map((text, idx) => (
                          <button
                            key={idx}
                            type="button"
                            className="preset-comment-option"
                            onClick={() => handlePresetComment(post.id, text)}
                          >
                            {text}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* רשימת התגובות על הפוסט */}
                    {post.comments && post.comments.length > 0 && (
                      <div className="comments-section">
                        {post.comments.map((c, index) => (
                          <div key={c.id || index} className="comment-item">
                            {typeof c === 'string' ? c : c.content || c.text}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="preview-card">
            <h2>הפרופיל האישי שלי</h2>
            <div className="stats-grid">
              <div className="feature-card" >
                <strong> דיווחים </strong>
                <p>{myReports.length}</p>
              </div>
              
              <div className="feature-card" >
                <strong>פוסטים </strong>
                <p>{myPosts.length}</p>
             </div>

             <div className="feature-card">
                <strong> פרופילים חסומים</strong>
                <p>{blockedProfiles.length}</p>
             </div>  
            </div> 
            <div className="preview-card" style={{ marginTop: '16px' }}>
              <h3>הדיווחים שלי</h3>
              <div className="feed-list">
                {(showAllReports ? myReports : myReports.slice(0, 3)).map((rep) => (
                  <div key={rep.id} className="profile-list-item">
                    <div>
                      <strong>
                        {rep.profile?.username ? `@${rep.profile.username}` : rep.target}
                      </strong>
                      <div className="post-meta">
                        {categoryOptions.find((c) => c.id === rep.complaint_type)?.label ||
                          rep.complaint_type ||
                          rep.reason}{' '}
                        •{' '}
                        {rep.created_at
                          ? new Date(rep.created_at).toLocaleDateString('he-IL')
                          : rep.date}
                      </div>
                    </div>
                    <span className="status-badge verified">
                      {rep.source === 'extension' ? 'מהתוסף' : rep.status || 'נשלח'}
                    </span>
                  </div>
                ))}
              </div>

              {myReports.length > 3 && (
                <button
                  type="button"
                  className="show-more-btn"
                  onClick={() => setShowAllReports(!showAllReports)}
                >
                  {showAllReports ? 'הצג פחות' : `הצג עוד (${myReports.length - 3})`}
                </button>
              )}
            </div>
             {/* כפרופילים שחסמתי*/}
              <div className="preview-card" style={{ marginTop: '16px' }}>
                <h3>פרופילים שחסמתי</h3>
                {blockedProfiles.length === 0 ? (
                  <p className="post-meta">עדיין לא חסמת פרופילים.</p>
                ) : (
                  <div className="feed-list">
                    {blockedProfiles.map((b) => (
                      <div
                        key={b.profile_id || b.id || b.username}
                        className="profile-list-item"
                      >
                        <div>
                          <strong>
                            @{(b.username || '').replace(/^@/, '')}
                          </strong>
                          <div className="post-meta">
                            {b.platform || 'instagram'}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="block-btn blocked"
                          onClick={() => handleToggleBlock(b)}
                        >
                          הסר חסימה
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            {/* כרטיסייה מתחת: פוסטים שפרסמתי */}
              <div className="preview-card" style={{ marginTop: '16px' }}>
                <h3>פוסטים שפרסמתי</h3>
                  <div className="feed-list">
                    {(showAllPosts ? myPosts : myPosts.slice(0, 3)).map((post) => (
                      <div
                        key={post.id}
                        className="profile-list-item comment-card clickable-post"
                        onClick={() => handleGoToCommunityPost(post.id)}
                        role="button"
                        tabIndex={0}
                      >
                        <div className="post-header" style={{ width: '100%' }}>
                          <span className="template-badge">
                            {post.template_type === 'warning'
                              ? 'אזהרה'
                              : post.template_type === 'share'
                              ? 'שיתוף'
                              : post.template}
                          </span>
                          <span className="post-meta">
                            {post.created_at
                              ? new Date(post.created_at).toLocaleDateString('he-IL')
                              : post.time || post.date}
                          </span>
                        </div>
                        {(post.profile?.username || post.targetLink || post.target) && (
                          <div className="post-meta">
                            על הפרופיל:{' '}
                            <strong>
                              {post.profile?.username
                                ? `@${post.profile.username}`
                                : post.targetLink || post.target}
                            </strong>
                          </div>
                        )}
                        <div className="post-body">
                          {post.content?.summary || post.summary || post.body}
                        </div>
                       <div className="go-to-post-hint">למעבר לפוסט בקהילה ←</div>
                   </div>
                  ))}
               </div>

                {myPosts.length > 3 && (
                  <button
                    type="button"
                    className="show-more-btn"
                    onClick={() => setShowAllPosts(!showAllPosts)}
                  >
                    {showAllPosts ? 'הצג פחות' : `הצג עוד (${myPosts.length - 3})`}
                  </button>
                )}
              </div>

            </div>
          
        )}
      </main>
         </>
         )}
         
      {/* גלי אומברה רכים בתחתית המסך */}
      <svg
        className="soft-waves"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="waveGrad1" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={isDarkMode ? '#2dd4bf' : '#5eead4'} stopOpacity={isDarkMode ? '0.3' : '0.45'} />
            <stop offset="50%" stopColor={isDarkMode ? '#38bdf8' : '#7dd3fc'} stopOpacity={isDarkMode ? '0.3' : '0.45'} />
            <stop offset="100%" stopColor={isDarkMode ? '#a855f7' : '#c084fc'} stopOpacity={isDarkMode ? '0.3' : '0.45'} />
          </linearGradient>

          <linearGradient id="waveGrad2" x1="100%" y1="0%" x2="0%" y2="0%">
            <stop offset="0%" stopColor={isDarkMode ? '#c084fc' : '#d8b4fe'} stopOpacity={isDarkMode ? '0.35' : '0.55'} />
            <stop offset="50%" stopColor={isDarkMode ? '#0ea5e9' : '#38bdf8'} stopOpacity={isDarkMode ? '0.35' : '0.55'} />
            <stop offset="100%" stopColor={isDarkMode ? '#14b8a6' : '#2dd4bf'} stopOpacity={isDarkMode ? '0.35' : '0.55'} />
          </linearGradient>
        </defs>

        <path
          fill="url(#waveGrad1)"
          d="M0,192L60,181.3C120,171,240,149,360,160C480,171,600,213,720,218.7C840,224,960,192,1080,165.3C1200,139,1320,117,1380,106.7L1440,96L1440,320L0,320Z"
        />
        <path
          fill="url(#waveGrad2)"
          d="M0,256L80,240C160,224,320,192,480,197.3C640,203,800,245,960,250.7C1120,256,1280,224,1360,208L1440,192L1440,320L0,320Z"
        />
      </svg>

    </div>
  );
}