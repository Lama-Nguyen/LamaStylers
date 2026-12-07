// Analytics: chỉ đếm lượt dùng cục bộ, không dùng dịch vụ analytics bên ngoài.
// Giữ nguyên API track* để code cũ không lỗi; hiện tại là no-op.
// Nếu cần analytics sau này, dùng Supabase / Plausible / GA4 qua script tag.
export const EVENTS = {
  UPLOAD_ITEM: 'upload_item',
  GENERATE_OUTFIT: 'generate_outfit',
  UPGRADE_PREMIUM: 'upgrade_premium',
  CHAT_HAVY: 'chat_havy',
  FEEDBACK_SENT: 'feedback_sent',
  CREDIT_GRANTED: 'credit_granted',
  CREDIT_DEDUCTED: 'credit_deducted',
}

export function trackEvent(eventName, params = {}) {
  if (!import.meta.env.PROD) console.debug('[analytics]', eventName, params)
}
export const trackSignup = (method) => trackEvent('sign_up', { method })
export const trackLogin = (method) => trackEvent('login', { method })
export const trackFirstUpload = (itemType) => trackEvent(EVENTS.UPLOAD_ITEM, { is_first: true, item_type: itemType })
export const trackUploadItem = (itemType) => trackEvent(EVENTS.UPLOAD_ITEM, { is_first: false, item_type: itemType })
export const trackGenerateOutfit = (isPremium) => trackEvent(EVENTS.GENERATE_OUTFIT, { is_premium: isPremium })
export const trackUpgradePremium = () => trackEvent(EVENTS.UPGRADE_PREMIUM)
export const trackChatHavy = (msgCount) => trackEvent(EVENTS.CHAT_HAVY, { message_count: msgCount })
export const trackFeedbackSent = () => trackEvent(EVENTS.FEEDBACK_SENT)
