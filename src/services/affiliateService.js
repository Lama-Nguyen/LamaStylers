import { callApi } from './callApi'

// Thẻ gợi ý món còn thiếu — server tính từ tủ đồ thật (không tốn lượt chat/outfit).
export const fetchAffiliateSuggestions = () =>
  callApi('getAffiliateSuggestions', {}, { retry: false })

// Ghi nhận lượt bấm (không chờ, không chặn việc mở link).
export const trackAffiliateClick = ({ market, category, keyword, source }) => {
  callApi('affiliateClick', { market, category, keyword, source }, { retry: false })
    .catch(() => {})
}
