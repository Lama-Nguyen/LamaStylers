import { supabase } from './supabase'

const MIN_INTERVAL_MS = 60 * 60 * 1000
let lastTouchedAtByUid = {}

export async function touchLastActive(uid) {
  if (!uid) return
  const now = Date.now()
  const lastTouched = lastTouchedAtByUid[uid] || 0
  if (now - lastTouched < MIN_INTERVAL_MS) return
  try {
    await supabase.from('profiles').update({ last_active_at: new Date().toISOString() }).eq('id', uid)
    lastTouchedAtByUid[uid] = now
  } catch (e) {
    console.error('touchLastActive: ghi lastActiveAt thất bại (không chặn luồng chính):', e.message)
  }
}
