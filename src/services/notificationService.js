// ============================================================
// Lama Stylers — Thông báo bằng Supabase (THAY src/services/notificationService.js)
// Field names: userId → user_id, isRead → is_read, createdAt → created_at
// (created_at là timestamptz, UI format bằng new Date(created_at)).
// ============================================================
import { supabase } from './supabase'

export const createNotification = async (userId, data) => {
  const { data: row, error } = await supabase.from('notifications').insert({
    user_id: userId,
    title: data.title || '',
    message: data.message || '',
    type: data.type || 'info',
    link: data.link || null,
    image: data.image || null,
    is_read: false,
  }).select().single()
  if (error) throw new Error(error.message || 'Không thể tạo thông báo. Vui lòng thử lại.')
  return row
}

export const getUserNotifications = async (userId, limitCount = 50) => {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limitCount)
  if (error) throw new Error(error.message || 'Không thể tải thông báo. Vui lòng thử lại.')
  return (data || []).map((d) => ({ ...d, createdAt: d.created_at }))
}

export const markAsRead = async (notificationId) => {
  await supabase.from('notifications').update({ is_read: true }).eq('id', notificationId)
}

export const markAllAsRead = async (userId) => {
  await supabase.from('notifications').update({ is_read: true }).eq('user_id', userId).eq('is_read', false)
}

export const countUnreadNotifications = async (userId) => {
  const { count, error } = await supabase
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_read', false)
  if (error) throw new Error(error.message || 'Không thể đếm thông báo chưa đọc. Vui lòng thử lại.')
  return count || 0
}

export const deleteNotification = async (notificationId) => {
  await supabase.from('notifications').delete().eq('id', notificationId)
}

export const clearAllNotifications = async (userId) => {
  await supabase.from('notifications').delete().eq('user_id', userId)
}

export const checkDailySuggestion = async (userId) => {
  const HOUR = 7
  const key = `lama_stylers_daily_notif_${userId}`
  const lastSent = localStorage.getItem(key)
  const today = new Date().toDateString()
  const now = new Date()
  if (lastSent === today) return
  if (now.getHours() < HOUR) return
  await createNotification(userId, {
    title: 'Gợi ý trang phục hôm nay',
    message: 'Lama Stylers đã sẵn sàng gợi ý outfit cho ngày mới của bạn!',
    type: 'info',
    link: '/outfits',
  })
  localStorage.setItem(key, today)
}
