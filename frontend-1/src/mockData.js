export const mockReportCategories = [
  { id: 'harassment', label: 'הטרדה / הצקה' },
  { id: 'impersonation', label: 'התחזות לפרופיל אחר' },
  { id: 'threats', label: 'איומים / סחיטה' },
  { id: 'fake_account', label: 'פרופיל מזויף' },
];

export const mockReportedProfile = {
  username: 'toxic_user_99',
  platform: 'Instagram',
  riskLevel: 'גבוה',
  reportsCount: 14,
  tags: ['הטרדה', 'התחזות'],
  blockedByUsers: 32,
};