// [route].ts — single Vercel Serverless Function cho toàn bộ API.
//
// Vercel Hobby chỉ cho tối đa 12 Serverless Functions / deployment, mà
// project có 39 endpoint. Trước đây mỗi file api/*.ts là 1 function nên
// deploy GjGb6kYfw build xong vẫn lỗi ở bước deploy. Nay toàn bộ handler
// nằm trong api/_handlers/ (thư mục gạch dưới nên Vercel không route),
// file này là function duy nhất, dispatch theo req.query.route.
//
// Quy tắc giữ nguyên cho từng handler:
// - Handler nhận đúng req/res gốc, không đọc/consume body, không sửa
//   req.url hay req.query (sepayWebhook tự đọc raw body; parseVercelRequest
//   trong api/_lib/http.ts đọc query từ req.url nên key `route` Vercel thêm
//   vào req.query không lọt vào handler).
// - KHÔNG export config bodyParser:false ở đây: 35 handler dùng withAuth
//   đọc req.body đã parse sẵn (Vercel parse JSON mặc định). Tắt body parser
//   sẽ làm toàn bộ POST mất body. sepayWebhook dùng nhánh fallback của
//   readRawBody (JSON.stringify(req.body)) khi body đã được parse — xem
//   ghi chú §18 trong docs/BAO-CAO-KIEM-CHUNG.md.
//
// Thêm endpoint mới: tạo file trong api/_handlers/ + thêm 1 import và 1
// dòng vào `routes` dưới đây. Không tạo thêm file trực tiếp dưới api/.

import affiliateClick from './_handlers/affiliateClick.js'
import analyzeClothing from './_handlers/analyzeClothing.js'
import analyzeDeep from './_handlers/analyzeDeep.js'
import backfillUpstash from './_handlers/backfillUpstash.js'
import cancelOutfitJob from './_handlers/cancelOutfitJob.js'
import cleanupTrigger from './_handlers/cleanupTrigger.js'
import clearSiteData from './_handlers/clearSiteData.js'
import communityComment from './_handlers/communityComment.js'
import communityDelete from './_handlers/communityDelete.js'
import communityFeed from './_handlers/communityFeed.js'
import communityLike from './_handlers/communityLike.js'
import communityPost from './_handlers/communityPost.js'
import communityReport from './_handlers/communityReport.js'
import communitySave from './_handlers/communitySave.js'
import deleteAccountData from './_handlers/deleteAccountData.js'
import deleteClothing from './_handlers/deleteClothing.js'
import deleteImage from './_handlers/deleteImage.js'
import deleteImages from './_handlers/deleteImages.js'
import deleteOutfit from './_handlers/deleteOutfit.js'
import editOutfit from './_handlers/editOutfit.js'
import enhanceClothingAnalysis from './_handlers/enhanceClothingAnalysis.js'
import exportUserData from './_handlers/exportUserData.js'
import generateOutfitsBackground from './_handlers/generateOutfits-background.js'
import generateOutfits from './_handlers/generateOutfits.js'
import generateStyleInsight from './_handlers/generateStyleInsight.js'
import getAccountStatus from './_handlers/getAccountStatus.js'
import getAffiliateSuggestions from './_handlers/getAffiliateSuggestions.js'
import getCloudinarySignature from './_handlers/getCloudinarySignature.js'
import getGenerationCreditsStatus from './_handlers/getGenerationCreditsStatus.js'
import getNotifications from './_handlers/getNotifications.js'
import getOutfitGenerationJob from './_handlers/getOutfitGenerationJob.js'
import getWardrobe from './_handlers/getWardrobe.js'
import getWeather from './_handlers/getWeather.js'
import getWeatherByLocation from './_handlers/getWeatherByLocation.js'
import go from './_handlers/go.js'
import grantBonusGeneration from './_handlers/grantBonusGeneration.js'
import grantCredits from './_handlers/grantCredits.js'
import havySuggestOutfit from './_handlers/havySuggestOutfit.js'
import health from './_handlers/health.js'
import logClientError from './_handlers/logClientError.js'
import missions from './_handlers/missions.js'
import notifyDeletionRequest from './_handlers/notifyDeletionRequest.js'
import redeemGiftCode from './_handlers/redeemGiftCode.js'
import sendFeedback from './_handlers/sendFeedback.js'
import sepayWebhook from './_handlers/sepayWebhook.js'
import submitOutfitFeedback from './_handlers/submitOutfitFeedback.js'

type Handler = (req: any, res: any) => any

const routes: Record<string, Handler> = {
  affiliateClick,
  analyzeClothing,
  analyzeDeep,
  backfillUpstash,
  cancelOutfitJob,
  cleanupTrigger,
  clearSiteData,
  communityComment,
  communityDelete,
  communityFeed,
  communityLike,
  communityPost,
  communityReport,
  communitySave,
  deleteAccountData,
  deleteClothing,
  deleteImage,
  deleteImages,
  deleteOutfit,
  editOutfit,
  enhanceClothingAnalysis,
  exportUserData,
  'generateOutfits-background': generateOutfitsBackground,
  generateOutfits,
  generateStyleInsight,
  getAccountStatus,
  getAffiliateSuggestions,
  getCloudinarySignature,
  getGenerationCreditsStatus,
  getNotifications,
  getOutfitGenerationJob,
  getWardrobe,
  getWeather,
  getWeatherByLocation,
  go,
  grantBonusGeneration,
  grantCredits,
  havySuggestOutfit,
  health,
  logClientError,
  missions,
  notifyDeletionRequest,
  redeemGiftCode,
  sendFeedback,
  sepayWebhook,
  submitOutfitFeedback,
}

export default async function handler(req: any, res: any) {
  const raw = req.query?.route
  const route = Array.isArray(raw) ? raw[0] : raw
  const fn = route ? routes[route] : undefined
  if (!fn) {
    return res.status(404).json({ error: 'Not found' })
  }
  return fn(req, res)
}
