import { supabase } from './supabaseClient';

// כתובת השרת ב-Render (לבדיקות מקומיות אפשר להחליף ל-'http://localhost:8000')
export const API_BASE_URL = 'https://blockme-queenb-hackathon-server.onrender.com';

export async function apiRequest(endpoint, { method = 'GET', body = null, requiresAuth = true } = {}) {
  const headers = {};

  if (requiresAuth) {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.access_token) {
      throw new Error('לא נמצאה התחברות פעילה. יש להתחבר מחדש.');
    }

    headers['Authorization'] = `Bearer ${session.access_token}`;
  }

  const isFormData = body instanceof FormData;
  if (body && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  if (!response.ok) {
    let message = `שגיאת שרת (${response.status})`;
    try {
      const errData = await response.json();
      if (errData?.error) message = errData.error;
    } catch {
      // התעלמות אם התשובה אינה JSON
    }
    throw new Error(message);
  }

  if (response.status === 204) return null;

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }
  return null;
}

// --- כללי ---
export const getComplaintTypes = () =>
  apiRequest('/api/complaint-types', { requiresAuth: false });

// --- פרופיל וחסימות ---
export const getMyProfile = () => apiRequest('/api/me');
export const getMyReports = () => apiRequest('/api/me/reports');
export const getBlocklist = () => apiRequest('/api/blocklist');

export const blockUser = (username, platform = 'instagram') =>
  apiRequest('/api/blocklist', {
    method: 'POST',
    body: { username: username.replace(/^@/, '').toLowerCase(), platform },
  });

export const unblockUser = (profileId) =>
  apiRequest(`/api/blocklist/${profileId}`, { method: 'DELETE' });

// --- דיווחים ---
export const createReport = ({ username, platform = 'instagram', profileUrl, complaintType, description, isAnonymous }) =>
  apiRequest('/api/reports', {
    method: 'POST',
    body: {
      username: username.replace(/^@/, '').toLowerCase(),
      platform,
      profile_url: profileUrl || undefined,
      complaint_type: complaintType,
      description: description || undefined,
      is_anonymous: Boolean(isAnonymous),
    },
  });

export const deleteReport = (reportId) =>
  apiRequest(`/api/reports/${reportId}`, { method: 'DELETE' });

export const uploadReportEvidence = (reportId, file) => {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest(`/api/reports/${reportId}/evidence`, {
    method: 'POST',
    body: formData,
  });
};

// --- חיפוש ---
export const searchProfiles = (query, platform = 'instagram') => {
  const params = new URLSearchParams({ q: query.trim() });
  if (platform) params.append('platform', platform);
  return apiRequest(`/api/profiles/search?${params.toString()}`);
};

export const getProfileDetails = (profileId) =>
  apiRequest(`/api/profiles/${profileId}`);

// --- קהילה ---
export const getTemplates = () =>
  apiRequest('/api/templates', { requiresAuth: false });

export const getCommentOptions = () =>
  apiRequest('/api/comment-options', { requiresAuth: false });

export const getPosts = ({ template, page = 1 } = {}) => {
  const params = new URLSearchParams({ page: String(page) });
  if (template) params.append('template', template);
  return apiRequest(`/api/posts?${params.toString()}`);
};

export const createPost = ({ templateType, summary, profileUsername, isAnonymous }) =>
  apiRequest('/api/posts', {
    method: 'POST',
    body: {
      template_type: templateType,
      content: { summary },
      profile: profileUsername
        ? { username: profileUsername.replace(/^@/, '').toLowerCase(), platform: 'instagram' }
        : undefined,
      is_anonymous: Boolean(isAnonymous),
    },
  });

export const deletePost = (postId) =>
  apiRequest(`/api/posts/${postId}`, { method: 'DELETE' });

export const getPostComments = (postId) =>
  apiRequest(`/api/posts/${postId}/comments`);

export const addPostComment = (postId, { content, isAnonymous }) =>
  apiRequest(`/api/posts/${postId}/comments`, {
    method: 'POST',
    body: { content, is_anonymous: Boolean(isAnonymous) },
  });

// הוספה או הסרה של אימוג'י. מחזיר את הספירות המעודכנות של הפוסט
export const addPostReaction = (postId, emoji) =>
  apiRequest(`/api/posts/${postId}/reactions`, { method: 'POST', body: { emoji } });

export const removePostReaction = (postId, emoji) =>
  apiRequest(`/api/posts/${postId}/reactions?${new URLSearchParams({ emoji })}`, {
    method: 'DELETE',
  });
