import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { sanitizeText } from '../_lib/inputSanitizer.js';

// communityComment — thêm + list comment. Body:
//   Thêm: { postId, action?: 'add', content }
//   List: { postId, action: 'list', cursor?: string }
// Chỉ comment / đọc comment của bài status='approved' (hoặc bài của chính
// user). Nội dung 1–500 ký tự, đã sanitize. Số đếm comments_count chỉ
// server cập nhật (đếm lại từ bảng rồi ghi vào posts).

const PAGE_SIZE = 20

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { postId, action, content, cursor } = request.data || {}
  if (!postId || typeof postId !== 'string') {
    throw new HttpsError('invalid-argument', 'Thiếu postId')
  }
  const { data: post, error } = await supabase
    .from('community_posts')
    .select('id, user_id, status')
    .eq('id', postId)
    .maybeSingle()
  if (error) throw new HttpsError('internal', 'Không thể kiểm tra bài viết lúc này.')
  if (!post) throw new HttpsError('not-found', 'Không tìm thấy bài viết')
  const isOwner = post.user_id === uid
  if (post.status !== 'approved' && !isOwner) {
    throw new HttpsError('failed-precondition', 'Bài viết chưa được duyệt')
  }

  if (action === 'list' || !content) {
    let query = supabase
      .from('community_comments')
      .select('id, user_id, content, created_at')
      .eq('post_id', postId)
      .order('created_at', { ascending: true })
    if (cursor && typeof cursor === 'string') query = query.gt('created_at', cursor)
    query = query.limit(PAGE_SIZE + 1)
    const { data: rows, error: listErr } = await query
    if (listErr) throw new HttpsError('internal', 'Không thể tải bình luận lúc này.')
    const page = (rows || []).slice(0, PAGE_SIZE)
    const hasMore = (rows || []).length > PAGE_SIZE
    const authorIds = [...new Set(page.map((c: any) => c.user_id))]
    const authorNames: Record<string, string> = {}
    const authorAvatars: Record<string, string> = {}
    if (authorIds.length) {
      const { data: profiles } = await supabase.from('profiles').select('id, name, avatar_url').in('id', authorIds)
      for (const pr of profiles || []) {
        authorNames[pr.id] = pr.name || ''
        authorAvatars[pr.id] = (pr as any).avatar_url || ''
      }
    }
    return {
      comments: page.map((c: any) => ({ ...c, author_name: authorNames[c.user_id] || '', author_avatar: authorAvatars[c.user_id] || '' })),
      nextCursor: hasMore ? page[page.length - 1].created_at : null,
    }
  }

  const cleanContent = sanitizeText(String(content), 500).trim()
  if (cleanContent.length < 1) {
    throw new HttpsError('invalid-argument', 'Nội dung bình luận không được để trống')
  }
  const { data: comment, error: insErr } = await supabase
    .from('community_comments')
    .insert({ post_id: postId, user_id: uid, content: cleanContent })
    .select('id, user_id, content, created_at')
    .single()
  if (insErr || !comment) throw new HttpsError('internal', 'Không thể đăng bình luận lúc này.')

  const { count } = await supabase
    .from('community_comments')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId)
  await supabase.from('community_posts').update({ comments_count: count ?? 0 }).eq('id', postId)

  // (v3.1.16) Trả kèm tên + avatar của người vừa bình luận để client hiển thị
  // ngay, không phải chờ tải lại (trước đây comment mới luôn hiện "thành viên").
  const { data: myProfile } = await supabase.from('profiles').select('name, avatar_url').eq('id', uid).maybeSingle()
  return {
    comment: {
      ...comment,
      author_name: (myProfile as any)?.name || '',
      author_avatar: (myProfile as any)?.avatar_url || '',
    },
    comments_count: count ?? 0,
  }
})

export default handler
