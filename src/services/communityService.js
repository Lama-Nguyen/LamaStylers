import { callApi } from './callApi'

// Cộng đồng (hub) — client gọi API Vercel, mọi kiểm tra quyền ở server.
// Link Mua không hardcode: server dựng từ env AFFILIATE_*_TEMPLATE qua /api/go.

// (v3.1.16) Server trả author_name/author_avatar (snake_case), client dùng
// authorName/authorAvatar (camelCase). Trước đây không map gì nên UI luôn
// đọc undefined → mọi bài/bình luận đều hiện "thành viên", không avatar.
const mapAuthor = (row) => row ? {
  ...row,
  authorName: row.author_name ?? row.authorName ?? '',
  authorAvatar: row.author_avatar ?? row.authorAvatar ?? '',
  authorHeight: row.author_height ?? row.authorHeight ?? null,
  authorWeight: row.author_weight ?? row.authorWeight ?? null,
} : row

export const getCommunityFeed = async ({ filter = 'latest', cursor = null, limit = 20 } = {}) => {
  const res = await callApi('communityFeed', { filter, cursor, limit })
  return { ...res, posts: (res.posts || []).map(mapAuthor) }
}

export const createCommunityPost = ({ outfitId, title, tags = [], items = [] }) =>
  callApi('communityPost', { outfitId, title, tags, items })

export const deleteCommunityPost = (postId) =>
  callApi('communityDelete', { postId })

export const toggleCommunityLike = (postId) =>
  callApi('communityLike', { postId })

export const toggleCommunitySave = (postId) =>
  callApi('communitySave', { postId })

export const getCommunityComments = async (postId, { cursor = null, limit = 20 } = {}) => {
  const res = await callApi('communityComment', { postId, action: 'list', cursor, limit })
  return { ...res, comments: (res.comments || []).map(mapAuthor) }
}

export const addCommunityComment = async (postId, content) => {
  const res = await callApi('communityComment', { postId, action: 'add', content })
  return { ...res, comment: mapAuthor(res.comment) }
}

export const reportCommunityPost = (postId, reason) =>
  callApi('communityReport', { postId, reason })

// Link mua affiliate: mở qua /api/go để server ghi log click (đối soát hoa hồng).
// market: 'shopee' | 'lazada'. Không tự ghép link sàn ở client.
export const buildBuyUrl = (market, keyword) =>
  `/api/go?market=${encodeURIComponent(market)}&q=${encodeURIComponent(keyword)}`
