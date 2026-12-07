export const MB_BANK_CONFIG = {
  accountNumber: '0856042868',
  accountName: 'NGUYEN GIA LAM',
  bankName: 'MB Bank',
  bankCode: 'MB',
  bankShortName: 'MB'
}

function generateOrderCode() {
  const ts  = Date.now().toString(36).toUpperCase().slice(-6).padStart(6, '0')
  const rnd = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0')
  return `LS-${ts}${rnd}`
}

export const generateMBQR = (amount, packageName, orderCode) => {
  const { accountNumber, bankCode } = MB_BANK_CONFIG
  const content = `${orderCode} LamaStylers ${packageName}`.slice(0, 50)
  const qrUrl   = `https://img.vietqr.io/image/${bankCode}-${accountNumber}-compact.png?amount=${amount}&addInfo=${encodeURIComponent(content)}`
  return {
    ...MB_BANK_CONFIG,
    amount,
    orderCode,
    orderInfo: content,
    qrUrl,
    copyText: `STK: ${accountNumber}\nNgân hàng: MB Bank\nChủ TK: ${MB_BANK_CONFIG.accountName}\nSố tiền: ${amount.toLocaleString('vi-VN')}đ\nNội dung: ${content}`
  }
}

const PENDING_REUSE_WINDOW_MS = 15 * 60 * 1000

export const createPendingTransaction = async (userId, transactionData) => {
  const { supabase } = await import('./supabase')
  try {
    const { data: existing } = await supabase.from('transactions')
      .select('id, order_code, created_at')
      .eq('user_id', userId)
      .eq('package_id', transactionData.packageId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (existing) {
      const ageMs = Date.now() - new Date(existing.created_at).getTime()
      if (ageMs >= 0 && ageMs < PENDING_REUSE_WINDOW_MS) {
        return { id: existing.id, orderCode: existing.order_code }
      }
    }
  } catch (e) {
    console.warn('createPendingTransaction: không kiểm tra pending cũ, tạo mới:', e)
  }
  const orderCode = generateOrderCode()
  // id là uuid tự sinh trong Postgres (không dùng orderCode làm id —
  // orderCode là text 'LS-...', không phải uuid). Tra cứu bằng order_code.
  const { data, error } = await supabase.from('transactions').insert({
    user_id: userId,
    order_code: orderCode,
    amount: transactionData.amount,
    package_id: transactionData.packageId,
    package_name: transactionData.packageName,
    status: 'pending',
    payment_method: 'MB_Bank',
    account_number: MB_BANK_CONFIG.accountNumber,
    account_name: MB_BANK_CONFIG.accountName,
    user_email: transactionData.userEmail || '',
    user_name: transactionData.userName || '',
  }).select().single()
  if (error) throw error
  return { id: data.id, orderCode }
}

export const cancelTransaction = async (orderCode) => {
  if (!orderCode) return
  try {
    const { supabase } = await import('./supabase')
    // Chỉ hủy khi còn pending (RLS + check ở client, server webhook không đổi completed).
    const { data: txn } = await supabase.from('transactions').select('status').eq('order_code', orderCode).single()
    if (!txn || txn.status !== 'pending') return
    await supabase.from('transactions').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('order_code', orderCode)
  } catch (e) {
    console.warn('[mbBankService] cancelTransaction lỗi:', e.message)
  }
}
