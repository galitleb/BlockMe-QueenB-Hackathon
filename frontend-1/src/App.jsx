import React, { useState, useEffect, useRef } from 'react';
import './App.css';
import { supabase } from './supabaseClient';
import AuthPage from './AuthPage';
import ExtensionPage from './ExtensionPage';
import { ReportArt, SearchArt, CommunityArt, ExtensionArt, Icon } from './Art';
import {
  getComplaintTypes,
  getMyReports,
  getBlocklist,
  blockUser,
  unblockUser,
  createReport,
  deleteReport,
  uploadReportEvidence,
  searchProfiles,
  getProfileDetails,
  getCommentOptions,
  getPosts,
  createPost,
  deletePost,
  getPostComments,
  addPostComment,
  addPostReaction,
  removePostReaction,
} from './api';

// מחלץ שם משתמש נקי משם, מ-@שם או מקישור לפרופיל (גם קישור שיתוף עם ?igsh=...)
const usernameFrom = (text) =>
  text
    .trim()
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .split('/')
    .pop()
    .replace(/^@/, '')
    .toLowerCase();

const isSameProfile = (a, b) =>
  usernameFrom(a.username || '') === usernameFrom(b.username || '') &&
  (a.platform || 'instagram').toLowerCase() === (b.platform || 'instagram').toLowerCase();

const INITIAL_COMMUNITY_POSTS = [];

const NAV_ITEMS = [
  { id: 'home', label: 'דף הבית' },
  { id: 'report', label: 'דיווח' },
  { id: 'search', label: 'חיפוש פרופיל' },
  { id: 'community', label: 'פוסטים' },
  { id: 'extension', label: 'תוסף' },
  { id: 'profile', label: 'פרופיל' },
];

// פוסטים מהשרת ופוסטים מקומיים מגיעים בשמות שדות שונים
const getPostTemplate = (post) =>
  post.template_type === 'warning'
    ? 'אזהרה'
    : post.template_type === 'share'
    ? 'שיתוף'
    : post.template || 'שיתוף';

// כפתור מחיקה עם שלב אישור, כי אי אפשר לשחזר אחרי מחיקה
function DeleteButton({ onDelete }) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirm = async () => {
    setIsDeleting(true);
    const deleted = await onDelete();
    if (deleted) return;
    setIsDeleting(false);
    setIsConfirming(false);
  };

  return (
    // עוצרים את האירועים כאן, כדי שלחיצה בתוך כרטיס פוסט לא תעביר לקהילה
    <div
      className="delete-actions"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {isConfirming ? (
        <>
          <button
            type="button"
            className="block-btn delete-confirm"
            disabled={isDeleting}
            onClick={handleConfirm}
          >
            {isDeleting ? 'מוחק...' : 'למחוק לצמיתות'}
          </button>
          <button
            type="button"
            className="block-btn blocked"
            disabled={isDeleting}
            onClick={() => setIsConfirming(false)}
          >
            ביטול
          </button>
        </>
      ) : (
        <button type="button" className="block-btn blocked" onClick={() => setIsConfirming(true)}>
          מחיקה
        </button>
      )}
    </div>
  );
}

export default function App() {
  const [isDarkMode, setIsDarkMode] = useState(false);
  const VALID_TABS = ['home', 'report', 'search', 'community', 'extension', 'profile'];

const getTabFromUrl = () => {
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  return VALID_TABS.includes(path) ? path : null;
};

const [activeTab, setActiveTab] = useState(
  () => getTabFromUrl() || localStorage.getItem('activeTab') || 'home'
);

useEffect(() => {
  localStorage.setItem('activeTab', activeTab);
  const targetPath = `/${activeTab}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ tab: activeTab }, '', targetPath);
    }
  }, [activeTab]);

  useEffect(() => {
    const handlePopState = () => {
      const tabFromUrl = getTabFromUrl();
      if (tabFromUrl) {
        setActiveTab(tabFromUrl);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [reportedProfiles, setReportedProfiles] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [profileDetailsById, setProfileDetailsById] = useState({});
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
  const [isAutoPosting, setIsAutoPosting] = useState(false);
  // דיווחים שכבר נשמרו בשליחה הנוכחית, כדי שניסיון חוזר לא ייצור כפילויות
  const sentReports = useRef({ username: '', idsByType: {} });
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
            // מוסיפים רק את התגובות, כדי לא לדרוס אימוג'י שנלחץ בזמן הטעינה
            const commentsById = new Map(postsWithComments.map((p) => [p.id, p.comments]));
            setPosts((prev) =>
              prev.map((p) => {
                const comments = commentsById.get(p.id);
                return comments ? { ...p, comments } : p;
              })
            );
          });
        }
      }
    );
  }, [session]);

  const handleSearchSubmit = async (e) => {
      e.preventDefault();
      const query = searchInput.trim();
      const username = usernameFrom(query);
      if (username.length < 2) return;

      setActiveSearch(query);
      setReportedProfiles([]);
      setSearchError('');
      setIsSearching(true);
      try {
          const results = await searchProfiles(username, 'instagram');
          const list = results || [];

          const detailsList = await Promise.allSettled(
            list.map((p) => getProfileDetails(p.id))
          );

          setReportedProfiles(
            list.map((p, idx) => {
              const detail =
                detailsList[idx]?.status === 'fulfilled' ? detailsList[idx].value : null;
              const breakdown = Array.isArray(detail?.complaint_types)
                ? detail.complaint_types
                : [];

              return {
                id: p.id,
                username: p.username,
                platform: p.platform,
                reportsCount: detail?.reports_count ?? p.reports_count ?? 0,
                complaintTypes: p.complaint_types || [],
                complaintBreakdown: breakdown,
              };
            })
          );
        } catch (err) {
          setSearchError(err.message || 'שגיאה בחיפוש פרופיל');
        } finally {
          setIsSearching(false);
        }
      };
    


    const handleToggleBlock = async (profile) => {
    const rawUsername = usernameFrom(profile.username);
    const existing = blockedProfiles.find((b) => isSameProfile(b, profile));

    setSearchError('');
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
      setSearchError(err.message || 'שגיאה בעדכון החסימה');
    }
  };
  
  const handleReportSubmit = async (e) => {
    e.preventDefault();
    if (!profileLink.trim()) return;

    setIsSubmitting(true);
    setApiError('');

    const username = usernameFrom(profileLink);
    // השרת שומר סוג תלונה אחד בכל דיווח, לכן נשלח דיווח נפרד לכל סוג שנבחר
    const complaintTypes = selectedCategories.length > 0 ? selectedCategories : ['other'];
    if (sentReports.current.username !== username) {
      sentReports.current = { username, idsByType: {} };
    }
    const sent = sentReports.current;

    try {
      for (const complaintType of complaintTypes) {
        if (sent.idsByType[complaintType]) continue;
        const created = await createReport({
          username,
          platform: platform.toLowerCase(),
          profileUrl: profileLink.trim(),
          complaintType,
          description:
            complaintType === 'other'
              ? [otherCategory.trim(), description.trim()].filter(Boolean).join(' - ')
              : description.trim(),
          isAnonymous,
        });
        sent.idsByType[complaintType] = created.id;
      }

      if (screenshotFile) {
        try {
          await uploadReportEvidence(sent.idsByType[complaintTypes[0]], screenshotFile);
        } catch {
          // הדיווח עצמו נשמר, ממשיכים למסך אישור גם אם העלאת התמונה נכשלה בשרת
        }
      }

      sentReports.current = { username: '', idsByType: {} };
      setLastReportedData({
        username,
        categories: complaintTypes.map(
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
  const suggestedProfiles = Array.from(
      posts
        .filter((p) => p.profile?.username)
        .reduce((map, p) => {
          const uname = usernameFrom(p.profile.username);
          if (!map.has(uname)) {
            map.set(uname, {
              id: p.profile.id || uname,
              username: uname,
              platform: p.profile.platform || 'instagram',
              reportsCount: null, // לא מוצג כשאין ספירה מהחיפוש
              complaintTypes: [],
            });
          }
          return map;
        }, new Map())
        .values()
    ).slice(0, 4);

  useEffect(() => {
    const missing = suggestedProfiles.filter(
      (p) => p.username && !profileDetailsById[p.username]
    );
    if (missing.length === 0) return;

    Promise.allSettled(
      missing.map(async (p) => {
        if (p.id && p.id !== p.username) {
          return getProfileDetails(p.id);
        }
        const found = await searchProfiles(p.username, p.platform || 'instagram');
        const match = Array.isArray(found) ? found[0] : null;
        if (!match?.id) return null;
        return getProfileDetails(match.id);
      })
    ).then((res) => {
      setProfileDetailsById((prev) => {
        const next = { ...prev };
        res.forEach((item, idx) => {
          next[missing[idx].username] =
            item.status === 'fulfilled' && item.value ? item.value : {};
        });
        return next;
      });
    });
  }, [suggestedProfiles, profileDetailsById]);
  

  const [postTemplate, setPostTemplate] = useState('אזהרה');
  const [postPlatform, setPostPlatform] = useState('Instagram');
  const [postTargetLink, setPostTargetLink] = useState('');
  const [postSummary, setPostSummary] = useState('');
  const [commentInputs, setCommentInputs] = useState({});
  const [reactionErrorPostId, setReactionErrorPostId] = useState(null);
  // אימוג'ים שנמצאים כרגע בשמירה, כדי שלחיצה כפולה מהירה לא תשלח פעמיים
  const savingReactions = useRef(new Set());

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
  const [showBlocked, setShowBlocked] = useState(true);
  const [unblockingId, setUnblockingId] = useState(null);
  const [blocklistError, setBlocklistError] = useState('');

  const [showReports, setShowReports] = useState(true);
  const [showPosts, setShowPosts] = useState(true);

  // הופך כרטיס בפרופיל האישי לכפתור שפותח וסוגר רשימה (בלחיצה או במקלדת)
  const cardButtonProps = (isOpen, onToggle) => ({
    onClick: onToggle,
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onToggle();
      }
    },
    role: 'button',
    tabIndex: 0,
    'aria-expanded': isOpen,
  });

  const openTab = (tab) => {
    setActiveTab(tab);
    window.scrollTo(0, 0);
  };

  // פתיחת הדיווחים שלי. מרעננים מהשרת כדי לקבל גם דיווחים שנשלחו מהתוסף
  const handleToggleReports = () => {
    setShowReports(!showReports);
    if (showReports) return;
    getMyReports()
      .then((reps) => Array.isArray(reps) && setMyReports(reps))
      .catch(() => {});
  };

  // פתיחת רשימת החסומים. מרעננים מהשרת כדי לקבל גם חסימות שנעשו בתוסף
  const handleToggleBlockedList = async () => {
    const willOpen = !showBlocked;
    setShowBlocked(willOpen);
    setBlocklistError('');
    if (!willOpen) return;

    try {
      const list = await getBlocklist();
      if (Array.isArray(list)) setBlockedProfiles(list);
    } catch (err) {
      setBlocklistError(err.message || 'שגיאה בטעינת הפרופילים החסומים');
    }
  };

  const handleUnblock = async (profileId) => {
    setUnblockingId(profileId);
    setBlocklistError('');
    try {
      await unblockUser(profileId);
      setBlockedProfiles((prev) => prev.filter((b) => b.profile_id !== profileId));
    } catch (err) {
      setBlocklistError(err.message || 'שגיאה בביטול החסימה');
    } finally {
      setUnblockingId(null);
    }
  };

  const [reportsError, setReportsError] = useState('');
  const [postsError, setPostsError] = useState('');

  // מחזירות true אם המחיקה הצליחה
  const handleDeleteReport = async (reportId) => {
    setReportsError('');
    try {
      await deleteReport(reportId);
      setMyReports((prev) => prev.filter((r) => r.id !== reportId));
      return true;
    } catch (err) {
      setReportsError(err.message || 'שגיאה במחיקת הדיווח');
      return false;
    }
  };

  const handleDeletePost = async (postId) => {
    setPostsError('');
    try {
      await deletePost(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      return true;
    } catch (err) {
      setPostsError(err.message || 'שגיאה במחיקת הפוסט');
      return false;
    }
  };

  const [categoryOptions, setCategoryOptions] = useState([
    { id: 'harassment', label: 'הטרדה' },
    { id: 'threat', label: 'איום' },
    { id: 'impersonation', label: 'התחזות' },
    { id: 'other', label: 'אחר' },
  ]);
  const [openCommentPostId, setOpenCommentPostId] = useState(null);
  const [expandedCommentPosts, setExpandedCommentPosts] = useState({});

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
    setScreenshotFile(null);
    setApiError('');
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
      const profileUsername = postTargetLink.trim() ? usernameFrom(postTargetLink) : undefined;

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

  // מעדכן אימוג'י אחד בפוסט: הספירה שלו, והאם הוא מסומן אצלי
  const setPostReaction = (postId, emoji, count, isMine) =>
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id !== postId) return post;
        const others = (post.my_reactions || []).filter((e) => e !== emoji);
        return {
          ...post,
          reactions: { ...(post.reactions || {}), [emoji]: count },
          my_reactions: isMine ? [...others, emoji] : others,
        };
      })
    );

  // לחיצה על אימוג'י: מתעדכן מיד במסך, נשמר בשרת, וחוזר למצב הקודם אם השמירה נכשלה
  const handleToggleReaction = async (post, emoji) => {
    const key = `${post.id}-${emoji}`;
    if (savingReactions.current.has(key)) return;
    savingReactions.current.add(key);

    const count = post.reactions?.[emoji] || 0;
    const isMine = (post.my_reactions || []).includes(emoji);
    setReactionErrorPostId(null);
    setPostReaction(post.id, emoji, isMine ? Math.max(0, count - 1) : count + 1, !isMine);

    try {
      const saved = isMine
        ? await removePostReaction(post.id, emoji)
        : await addPostReaction(post.id, emoji);
      setPostReaction(
        post.id,
        emoji,
        saved.reactions[emoji] || 0,
        saved.my_reactions.includes(emoji)
      );
    } catch {
      setPostReaction(post.id, emoji, count, isMine);
      setReactionErrorPostId(post.id);
    } finally {
      savingReactions.current.delete(key);
    }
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

  // סינון חיפוש ת
  const normalizeText = (text) => text.toLowerCase().replace(/[@._\s]/g, '');

  // פרסום פוסט תבניתי אוטומטי לקהילה מיד אחרי דיווח
  const handleAutoPublishFromReport = async () => {
    if (!lastReportedData || isAutoPostPublished || isAutoPosting) return;

    const categoriesText =
      lastReportedData.categories?.length > 0
        ? lastReportedData.categories.join(', ')
        : 'התנהגות פוגענית';

    setIsAutoPosting(true);
    setApiError('');
    try {
      const created = await createPost({
        templateType: 'warning',
        summary: `היי, דיווחתי הרגע על הפרופיל הזה בעקבות ${categoriesText}. ממליצה לכולן לשים לב ולחסום אותו אצלכן 🛡️`,
        profileUsername: lastReportedData.username,
        isAnonymous: true,
      });
      setPosts((prev) => [{ ...created, isMine: true, comments: [] }, ...prev]);
      rememberMyPostId(created?.id);
      setIsAutoPostPublished(true);
    } catch (err) {
      setApiError(err.message || 'שגיאה בפרסום הפוסט האוטומטי');
    } finally {
      setIsAutoPosting(false);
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
              <div className="header-inner">
                <h1 className="logo-title" dir="ltr">Block4Me</h1>

                {session && (
                  <nav className="nav-bar">
                    {NAV_ITEMS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
                        aria-current={activeTab === item.id ? 'page' : undefined}
                        onClick={() => {
                          setActiveTab(item.id);
                          window.scrollTo(0, 0);
                        }}
                      >
                        <Icon name={item.id} />
                        {item.label}
                      </button>
                    ))}
                  </nav>
                )}

                <div className="header-actions">
                  {session && (
                    <button
                      type="button"
                      className="signout-btn"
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
                    type="button"
                    className="theme-btn"
                    onClick={() => setIsDarkMode(!isDarkMode)}
                  >
                    {isDarkMode ? 'מצב בהיר' : 'מצב כהה'}
                  </button>
                </div>
              </div>
            </header>

          {!session ? (
            <main className="main-container">
              <AuthPage />
         </main>
      ) : (
         <>
      {/* האזור המרכזי */}
      <main className="main-container">
        {activeTab === 'home' && (
          <div className="home-page">
            <section className="hero">
              <h1>המרחב <span className="accent-word">הבטוח</span> שלך ברשת</h1>
            </section>

            <div className="home-grid">
              <div className="feature-card tone-pink" {...cardButtonProps(undefined, () => openTab('report'))}>
                <div className="feature-copy">
                  <strong>דיווח בראש שקט</strong>
                  <p>אפשרות לדווח על משתמשים פוגעניים באופן אנונימי או מזוהה.</p>
                  <span className="feature-go"><Icon name="go" /></span>
                </div>
                <div className="feature-art"><ReportArt /></div>
              </div>

              <div className="feature-card tone-sun" {...cardButtonProps(undefined, () => openTab('search'))}>
                <div className="feature-copy">
                  <strong>חיפוש פרופילים</strong>
                  <p>מנוע חיפוש מהיר לבדיקה אם פרופיל כבר דווח במערכת.</p>
                  <span className="feature-go"><Icon name="go" /></span>
                </div>
                <div className="feature-art"><SearchArt /></div>
              </div>

              <div className="feature-card tone-mint" {...cardButtonProps(undefined, () => openTab('community'))}>
                <div className="feature-copy">
                  <strong>קהילה שמבינה אותך</strong>
                  <p>מקום לשיתוף אזהרות ועדכונים בתבניות קבועות ומסודרות.</p>
                  <span className="feature-go"><Icon name="go" /></span>
                </div>
                <div className="feature-art"><CommunityArt /></div>
              </div>

              <div className="feature-card tone-lilac" {...cardButtonProps(undefined, () => openTab('extension'))}>
                <div className="feature-copy">
                  <strong>ליווי בטוח בגלישה</strong>
                  <p>
                    תוסף כרום שמזהה שיחות פוגעניות, מקפיץ התראות ומסתיר משתמשים שבחרת לחסום.
                  </p>
                  <span className="feature-go"><Icon name="go" /></span>
                </div>
                <div className="feature-art"><ExtensionArt /></div>
              </div>
            </div>

            <section className="closing-band">
              <p>Block4Me הוא המרחב הבטוח שלך לגלישה רגועה יותר ברשתות החברתיות.</p>
            </section>
          </div>
        )}

        {activeTab === 'report' && (
          <div className="page split-page">
            <div className="page-intro">
            <h2>דיווח ידני על משתמש פוגעני</h2>
            <p className="card-subtitle">
              הדביקי את הקישור לפרופיל ומלאי את פרטי המקרה. הדיווח נשמר במאגר המוגן ומסייע להזהיר משתמשות אחרות.
            </p>
            <div className="shot intro-shot"><ReportArt /></div>
            </div>

            {isSubmitted ? (
              <div className="success-box">
                <div className="success-heart">💜</div>
                <h3>תודה על הדיווח!</h3>
                <p className="success-lede">
                  עזרת לעוד מישהי להישמר ולהרגיש בטוחה יותר ברשת.
                </p>

                <p className="success-details">
                  דיווחת על הפרופיל ({platform}):
                  <br />
                  <span dir="ltr" className="success-link">
                    {profileLink}
                  </span>
                  <br />
                  קטגוריות:{' '}
                  <strong>
                    {(lastReportedData?.categories || [])
                      .map((label) =>
                        label === 'אחר' && otherCategory.trim() ? `אחר (${otherCategory.trim()})` : label
                      )
                      .join(', ')}
                  </strong>
                  {' '}| מצב: {isAnonymous ? 'אנונימי (זהותך מוסתרת)' : 'מזוהה'}.
                </p>

                <div className="auto-post-box">
                  <p className="auto-post-question">
                    <strong> תרצי להעלות פוסט אנונימי לקהילה על הדיווח כדי להזהיר אחרות?</strong>
                  </p>

                  {apiError && <p className="error-text">{apiError}</p>}
                  {!isAutoPostPublished ? (
                    <button
                      type="button"
                      className="submit-btn"
                      onClick={handleAutoPublishFromReport}
                      disabled={isAutoPosting}
                    >
                      {isAutoPosting ? 'מפרסם...' : 'פרסם פוסט אוטומטי בקהילה'}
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

                <button type="button" className="secondary-btn" onClick={handleResetReport}>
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
                          aria-pressed={selectedCategories.includes(cat.id)}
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
                {apiError && <p className="error-text">{apiError}</p>}
                <button type="submit" className="submit-btn" disabled={isSubmitting}>
                  {isSubmitting ? 'שולח... (השרת מתעורר, עד דקה)' : 'שליחת דיווח'}
                </button>
                
              </form>
            )}
          </div>
        )}

        {activeTab === 'search' && (
          <div className="page">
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
              <button type="submit" className="search-btn" disabled={isSearching}>
                חיפוש
              </button>
            </form>

            {/* תוצאות החיפוש */}
            <div className="search-results-header">
              <h3>
                {activeSearch
                  ? `תוצאות עבור "${activeSearch}"`
                  : 'פרופילים שדווחו לאחרונה בקהילה'}
              </h3>
              {activeSearch && (
                <button
                  type="button"
                  className="clear-search-btn"
                  onClick={() => {
                    setSearchInput('');
                    setActiveSearch('');
                    setSearchError('');
                  }}
                >
                  נקה חיפוש
                </button>
              )}
            </div>
            {activeSearch && searchError && <p className="error-text search-error">{searchError}</p>}

            <div className="results-grid">
              {(() => {
                if (activeSearch && isSearching) return <div className="empty-note">טוען...</div>;

                const listToShow = activeSearch ? reportedProfiles : suggestedProfiles;

                if (listToShow.length === 0) {
                  if (activeSearch && searchError) return null;
                  return (
                    <div className="empty-note">
                      {activeSearch
                        ? 'לא נמצאו דיווחים על הפרופיל הזה במאגר.'
                        : 'אין כרגע פרופילים מוצעים — הקלידי שם משתמש כדי לחפש במאגר.'}
                    </div>
                  );
                }

                 return listToShow.map((profile) => {
                  const cleanHandle = profile.username.startsWith('@')
                    ? profile.username
                    : `@${profile.username}`;
                  const isBlocked = blockedProfiles.some((b) => isSameProfile(b, profile));
                  const detail = profileDetailsById[profile.username];
                  const totalReports = profile.reportsCount ?? detail?.reports_count ?? null;
                  const breakdown =
                    profile.complaintBreakdown?.length > 0
                      ? profile.complaintBreakdown
                      : Array.isArray(detail?.complaint_types)
                        ? detail.complaint_types
                        : [];

                  return (
                    <div key={profile.id} className="search-result-card">
                      <span className="avatar-disc"><Icon name="profile" /></span>
                      <div className="result-info">
                        <strong><bdi dir="ltr">{cleanHandle}</bdi></strong>
                        <div className="post-meta">
                          <bdi>{profile.platform}</bdi>
                          {totalReports !== null && (
                            <> • <bdi>{totalReports} דיווחים</bdi></>
                          )}
                        </div>
                        {breakdown.length > 0 && (
                          <div className="search-categories-row">
                            {breakdown.map((item) => {
                              const typeId = typeof item === 'string' ? item : item.type;
                              const label =
                                categoryOptions.find((c) => c.id === typeId)?.label || typeId;
                              const count =
                                typeof item === 'object' && item.count != null
                                  ? `: ${item.count}`
                                  : '';
                              return (
                                <span key={typeId} className="count-chip has-reports">
                                  {label}{count}
                                </span>
                              );
                            })}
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
          <div className="page">
            <h2>פיד קהילה ותמיכה</h2>
            <p className="card-subtitle">
              מרחב בטוח לשיתוף חוויות, אזהרות ותמיכה הדדית.
            </p>

            <div className="community-layout">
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
                      aria-pressed={postTemplate === tpl}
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
                const myPostReactions = post.my_reactions || [];
                const isMenuOpen = openCommentPostId === post.id;
                const postText = post.content?.summary || post.summary || post.body || '';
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
                      <span className={`template-badge ${getPostTemplate(post) === 'אזהרה' ? 'warning' : ''}`}>
                        {getPostTemplate(post)}
                      </span>
                      <span className="post-meta">
                        {postPlatform ? <><bdi>{postPlatform}</bdi> • </> : ''}
                        {postDate}
                      </span>
                    </div>

                    {postTarget && (
                      <div className="post-target">
                        פרופיל מדווח:{' '}
                        <bdi dir="ltr">{postTarget}</bdi>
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
                                aria-pressed={isActive}
                                onClick={() => handleToggleReaction(post, emoji)}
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

                    {reactionErrorPostId === post.id && (
                      <p className="error-text" role="alert">האימוג'י לא נשמר. נסי שוב.</p>
                    )}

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
                    {post.comments && post.comments.length > 0 && (() => {
                      const isExpanded = !!expandedCommentPosts[post.id];
                      const visibleComments = isExpanded
                        ? post.comments
                        : post.comments.slice(0, 12);

                      return (
                        <div className="comments-section">
                          {visibleComments.map((c, index) => (
                            <div key={c.id || index} className="comment-item">
                              {typeof c === 'string' ? c : c.content || c.text}
                            </div>
                          ))}
                          {post.comments.length > 12 && (
                            <button
                              type="button"
                              className="show-more-btn"
                              onClick={() =>
                                setExpandedCommentPosts((prev) => ({
                                  ...prev,
                                  [post.id]: !isExpanded,
                                }))
                              }
                            >
                              {isExpanded
                                ? 'הצג פחות'
                                : `הצג עוד (${post.comments.length - 12})`}
                            </button>
                          )}
                        </div>
                      );
                    })()}
                    
                  </div>
                );
              })}
            </div>
            </div>
          </div>
        )}

        {activeTab === 'extension' && <ExtensionPage />}

       {activeTab === 'profile' && (
        <div className="page">
          <h2>הפרופיל האישי שלי</h2><br />

          {(() => {
            const user = session?.user;
            const userEmail = user?.email || '';
            const displayName =
              user?.user_metadata?.username ||
              user?.user_metadata?.full_name ||
              user?.user_metadata?.name ||
              (userEmail ? userEmail.split('@')[0] : 'משתמשת');
            const joinedDate = user?.created_at
              ? new Date(user.created_at).toLocaleDateString('he-IL')
              : null;

            return (
              <div className="profile-summary-card">
                <div className="profile-summary-main">
                  <span className="avatar-disc profile-summary-avatar">
                    <Icon name="profile" />
                  </span>
                  <div className="profile-summary-info">
                    <strong className="profile-summary-name">
                      <bdi dir="ltr">{displayName}</bdi>
                    </strong>
                    {userEmail && (
                      <div className="profile-summary-email">
                        חשבון מחובר: <bdi dir="ltr">{userEmail}</bdi>
                      </div>
                    )}
                    {joinedDate && (
                      <div className="post-meta">חברה בקהילה מ־{joinedDate}</div>
                    )}
                  </div>
                </div>
                <div className="profile-privacy-note">
                    הפרטים האישיים שלך מוגנים ולא נחשפים בקהילה 
                </div>
              </div>
            );
          })()}
            <div className="stats-grid">
              <div className="stat-card">
                <strong>דיווחים</strong>
                <p>{myReports.length}</p>
              </div>

              <div className="stat-card">
                <strong>פוסטים</strong>
                <p>{myPosts.length}</p>
              </div>

              <div className="stat-card">
                <strong>פרופילים חסומים</strong>
                <p>{blockedProfiles.length}</p>
              </div>
            </div>

            {/* רשימת הפרופילים החסומים */}
            <div className="list-panel">
              <h3>פרופילים חסומים</h3>
              {blocklistError && (
                <p className="error-text">{blocklistError}</p>
              )}
              {blockedProfiles.length === 0 && !blocklistError && (
                <p>אין פרופילים חסומים.</p>
              )}
              <div className="feed-list">
                {blockedProfiles.map((profile) => (
                  <div key={profile.profile_id} className="profile-list-item">
                    <div>
                      <strong><bdi dir="ltr">@{profile.username}</bdi></strong>
                      {profile.created_at && (
                        <div className="post-meta">
                          נחסם ב-{new Date(profile.created_at).toLocaleDateString('he-IL')}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="block-btn blocked"
                      disabled={unblockingId === profile.profile_id}
                      onClick={() => handleUnblock(profile.profile_id)}
                    >
                      {unblockingId === profile.profile_id ? 'מבטל...' : 'ביטול חסימה'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* הדיווחים שלי */}
            <div className="list-panel">
              <h3>הדיווחים שלי</h3>
              {reportsError && <p className="error-text">{reportsError}</p>}
              {myReports.length === 0 && <p>עדיין לא שלחת דיווחים.</p>}
              <div className="feed-list">
                {(showAllReports ? myReports : myReports.slice(0, 3)).map((rep) => (
                  <div key={rep.id} className="profile-list-item">
                    <div>
                      <strong>
                        <bdi dir="ltr">
                          {rep.profile?.username ? `@${rep.profile.username}` : rep.target}
                        </bdi>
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
                    <div className="report-actions">
                      <span className="status-badge verified">
                        {rep.source === 'extension' ? 'תוסף' : rep.status || 'אפליקציה'}
                      </span>
                      <DeleteButton onDelete={() => handleDeleteReport(rep.id)} />
                    </div>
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

            {/* פוסטים שפרסמתי */}
            <div className="list-panel">
              <h3>פוסטים שפרסמתי</h3>
              {postsError && <p className="error-text">{postsError}</p>}
              {myPosts.length === 0 && <p>עדיין לא פרסמת פוסטים.</p>}
              <div className="feed-list">
                {(showAllPosts ? myPosts : myPosts.slice(0, 3)).map((post) => (
                  <div
                    key={post.id}
                    className="profile-list-item comment-card clickable-post"
                    {...cardButtonProps(undefined, () => handleGoToCommunityPost(post.id))}
                  >
                    <div className="post-header">
                      <span className={`template-badge ${getPostTemplate(post) === 'אזהרה' ? 'warning' : ''}`}>
                        {getPostTemplate(post)}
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
                          <bdi dir="ltr">
                            {post.profile?.username
                              ? `@${post.profile.username}`
                              : post.targetLink || post.target}
                          </bdi>
                        </strong>
                      </div>
                    )}
                    <div className="post-body">
                      {post.content?.summary || post.summary || post.body}
                    </div>
                    <div className="post-footer">
                      <div className="go-to-post-hint">למעבר לפוסט בקהילה ←</div>
                      <DeleteButton onDelete={() => handleDeletePost(post.id)} />
                    </div>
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
        )}</main>
        </>
      )}
    </div>
  );
}