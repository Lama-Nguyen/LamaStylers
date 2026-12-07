import { useState, useRef, useEffect } from 'react'
import Cropper from 'react-easy-crop'

import { callApi } from '../../services/callApi'
import { useAuth } from '../../hooks/useAuth.jsx'
import { analyzeClothingImage, analyzeDeepImage, saveClothingItem, resizeImage, CLOTHING_TYPES, SEASONS, OCCASIONS } from '../../services/wardrobeService'
import { hasBodyMeasurements } from '../../services/userService'
import { toVietnameseErrorMessage } from '../../services/errorMessages'
import { useGenerationCredits } from '../ads/AdManager'
import { useRequireOnline } from '../../hooks/useOnlineStatus.jsx'
import { getGeminiApiKey } from '../../services/apiKeyService'
import { removeBackgroundLocal, isBackgroundRemovalSupported, BG_MODEL_DOWNLOAD_NOTE } from '../../services/backgroundRemovalService'
import BodyMeasurementsForm from './BodyMeasurementsForm'
import LiveCamera from './LiveCamera'
import MultiPicker, { matchMultiOptions } from './MultiPicker'

import CategoryClothingForm from './CategoryClothingForm'
import { CATEGORIES, CATEGORY_LABELS, normalizeCategory } from '../../lib/clothingCategory'

const STEPS = { SOURCE: 0, CAMERA: 4, ANALYZE: 1, BODY: 2, CATEGORY: 5, DETAILS: 3 }

// Cắt ảnh bằng canvas (react-easy-crop chỉ tính vùng cắt, không xuất ảnh).
// Trả về Blob JPEG để thay thế file gốc trước khi phân tích/upload.
async function getCroppedImg(imageSrc, pixelCrop) {
  const image = new Image()
  await new Promise((resolve, reject) => {
    image.onload = resolve
    image.onerror = () => reject(new Error('Không đọc được ảnh để cắt'))
    image.src = imageSrc
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(pixelCrop.width))
  canvas.height = Math.max(1, Math.round(pixelCrop.height))
  const ctx = canvas.getContext('2d')
  ctx.drawImage(
    image,
    pixelCrop.x, pixelCrop.y, pixelCrop.width, pixelCrop.height,
    0, 0, canvas.width, canvas.height,
  )
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
  if (!blob) throw new Error('Không cắt được ảnh')
  return blob
}

const SHOE_SIZES = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', 'Không rõ']
const FREE_SIZE_ONLY = ['Free size', 'Không rõ']
const LETTER_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Không rõ']

const SIZE_BY_TYPE = {
  'Áo thun':    LETTER_SIZES,
  'Áo sơ mi':   LETTER_SIZES,
  'Áo polo':    LETTER_SIZES,
  'Áo khoác':   LETTER_SIZES,
  'Áo hoodie':  LETTER_SIZES,
  'Áo len':     LETTER_SIZES,
  'Áo ba lỗ':   LETTER_SIZES,
  'Áo blazer':  LETTER_SIZES,
  'Quần jeans': ['26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '36', '37', '38', '39', '40', '41', '42', 'XS', 'S', 'M', 'L', 'XL', 'Không rõ'],
  'Quần tây':   ['26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '36', '37', '38', '39', '40', '41', '42', 'XS', 'S', 'M', 'L', 'XL', 'Không rõ'],
  'Quần short': LETTER_SIZES,
  'Quần jogger':  LETTER_SIZES,
  'Quần legging': LETTER_SIZES,
  'Chân váy':   LETTER_SIZES,
  'Váy':        LETTER_SIZES,
  'Đầm':        LETTER_SIZES,
  'Đồ ngủ':       LETTER_SIZES,
  'Đồ bộ ở nhà':  LETTER_SIZES,

  'Giày':       SHOE_SIZES,
  'Dép/Sandal': SHOE_SIZES,

  'Túi xách':   FREE_SIZE_ONLY,
  'Mũ/Nón':     FREE_SIZE_ONLY,
  'Phụ kiện':   FREE_SIZE_ONLY,
}
// (v3.1.30) Phụ kiện/mũ dùng size riêng ở tab chi tiết (dài dây, cỡ nhẫn...)
// — form nhanh chỉ cần "Free size / Không rõ", không phải XS–XXL (trước đây
// type "Dây chuyền"/"Nhẫn"/"Tóc giả" không có trong bảng nên rơi về XS–XXL).
for (const t of ['Dây chuyền', 'Vòng tay', 'Nhẫn', 'Đồng hồ', 'Kính mát', 'Kính gọng', 'Thắt lưng', 'Balo', 'Khăn', 'Bông tai', 'Choker', 'Túi đeo chéo', 'Ví', 'Găng tay', 'Tất', 'Cà vạt', 'Cài áo', 'Tóc giả', 'Baseball cap', 'Bucket hat', 'Beanie', 'Snapback', 'Fedora', 'Mũ lưỡi trai', 'Beret', 'Mũ rộng vành', 'Mũ cói', 'Mũ phớt']) {
  if (!SIZE_BY_TYPE[t]) SIZE_BY_TYPE[t] = FREE_SIZE_ONLY
}
const DEFAULT_SIZES = LETTER_SIZES

export const SIZE_REFERENCE_CM = {
  'XS': { chest: '78-82', waist: '58-62' },
  'S':  { chest: '82-86', waist: '62-66' },
  'M':  { chest: '86-90', waist: '66-70' },
  'L':  { chest: '90-94', waist: '70-74' },
  'XL': { chest: '94-98', waist: '74-78' },
  'XXL':{ chest: '98-102', waist: '78-82' },
}

export default function AddClothingModal({ onClose, onSuccess }) {
  const { user, profile, isPremium } = useAuth()
  const { consume, add } = useGenerationCredits('analyzeClothing')

  const { isOnline, requireOnline } = useRequireOnline()

  const [step, setStep]           = useState(STEPS.SOURCE)

  const [aiData, setAiData]       = useState(null)
  const [categoryChoice, setCategoryChoice] = useState(null)
  const [measurements, setMeasurements] = useState(null)
  // (v3.1.30) Tên món đồ tuỳ chọn — để phân biệt các món giống nhau (VD: 2 tóc giả đều "Tóc giả — Nâu").
  const [customName, setCustomName] = useState('')
  const [imageFile, setImageFile] = useState(null)

  const [imageSource, setImageSource] = useState(null)
  const [preview, setPreview]     = useState(null)
  const [analysis, setAnalysis]   = useState(null)
  const [analysisType, setAnalysisType] = useState(null)
  const [enhancing, setEnhancing] = useState(false)
  // (v3.1.27) "Phân tích sâu" — chỉ Premium: gợi ý outfit từ chính tủ đồ.
  const [deepInsight, setDeepInsight] = useState(null)
  const [deepLoading, setDeepLoading] = useState(false)
  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState('')
  // Tách nền miễn phí ngay trên trình duyệt (@imgly/background-removal).
  const [bgStatus, setBgStatus]   = useState('idle') // idle | downloading | processing | done | error
  const [bgProgress, setBgProgress] = useState(null)
  const [bgError, setBgError]     = useState('')
  const [savedItemId, setSavedItemId] = useState(null)
  // (v3.1.13) Cắt ảnh — tính năng này trước đây KHÔNG tồn tại trong app
  // (không lib, không UI), user tưởng có mà không dùng được. Crop 1:1 khớp
  // lưới tủ đồ, chạy TRƯỚC tách nền để tách nền xử lý ảnh đã cắt.
  const [cropOpen, setCropOpen] = useState(false)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null)
  const [cropping, setCropping] = useState(false)
  const [itemData, setItemData]   = useState({
    type: '', color: '', pattern: 'Trơn', material: 'không rõ', fit: 'regular', size: '',

    season: 'Bất kỳ', occasion: 'Bất kỳ',
  })
  const fileRef   = useRef()
  const cameraRef = useRef()
  // File gốc trước khi tách nền — để nút "Giữ ảnh gốc" hoàn tác.
  const originalImageRef = useRef(null)

  const previewUrlRef = useRef(null)

  const processIncomingFile = async (file, source) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)

    let resizedFile = file
    try {
      resizedFile = await resizeImage(file)
    } catch {

      resizedFile = file
    }

    const url = URL.createObjectURL(resizedFile)
    previewUrlRef.current = url
    setImageFile(resizedFile)
    setImageSource(source)
    setPreview(url)
    setError('')
    setAnalysis(null)
    setAnalysisType(null)
    // Ảnh mới → reset gợi ý sâu (gắn với món cũ).
    setDeepInsight(null)
    setDeepLoading(false)
    setCustomName('')
    // Ảnh mới → reset trạng thái tách nền.
    setBgStatus('idle')
    setBgProgress(null)
    setBgError('')
    originalImageRef.current = null
    setStep(STEPS.ANALYZE)
  }

  // Tách nền miễn phí ngay trên trình duyệt. Lỗi → báo thân thiện và GIỮ
  // ẢNH GỐC, người dùng vẫn thêm đồ được bình thường.
  const bgBusy = bgStatus === 'downloading' || bgStatus === 'processing'
  const handleRemoveBackground = async () => {
    if (!imageFile || bgBusy || loading) return
    if (!isBackgroundRemovalSupported()) {
      setBgStatus('error')
      setBgError('Trình duyệt này không hỗ trợ tách nền (cần WebAssembly). Ảnh gốc vẫn được giữ nguyên.')
      return
    }
    setBgStatus('downloading')
    setBgProgress(0)
    setBgError('')
    setError('')
    const result = await removeBackgroundLocal(imageFile, {
      onProgress: ({ phase, percent }) => {
        setBgStatus(phase)
        setBgProgress(percent)
      },
    })
    if (!result.success) {
      setBgStatus('error')
      setBgError(result.error || 'Không tách được nền. Ảnh gốc vẫn được giữ nguyên.')
      setBgProgress(null)
      return
    }
    // Lưu file gốc để hoàn tác, rồi thay preview + file bằng ảnh đã tách nền
    // (PNG trong suốt). Ảnh này sẽ được upload lên Cloudinary như bình thường.
    if (!originalImageRef.current) originalImageRef.current = imageFile
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    const cutoutUrl = URL.createObjectURL(result.file)
    previewUrlRef.current = cutoutUrl
    setImageFile(result.file)
    setPreview(cutoutUrl)
    setBgStatus('done')
    setBgProgress(null)
  }

  const handleRestoreOriginal = () => {
    const original = originalImageRef.current
    if (!original) return
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    const url = URL.createObjectURL(original)
    previewUrlRef.current = url
    setImageFile(original)
    setPreview(url)
    originalImageRef.current = null
    setBgStatus('idle')
    setBgProgress(null)
    setBgError('')
  }

  const handleApplyCrop = async () => {
    if (!croppedAreaPixels || !preview) { setCropOpen(false); return }
    setCropping(true)
    try {
      const blob = await getCroppedImg(preview, croppedAreaPixels)
      const file = new File([blob], imageFile?.name || 'cropped.jpg', { type: 'image/jpeg' })
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
      const url = URL.createObjectURL(file)
      previewUrlRef.current = url
      setImageFile(file)
      setPreview(url)
      // Ảnh đã cắt → tách nền cũ không còn đúng nữa, reset để chạy lại trên ảnh mới.
      originalImageRef.current = null
      setBgStatus('idle')
      setBgProgress(null)
      setBgError('')
      setCropOpen(false)
    } catch (e) {
      setError(toVietnameseErrorMessage(e, 'Không cắt được ảnh. Vui lòng thử lại.'))
    } finally {
      setCropping(false)
    }
  }

  const renderCropButton = () => (
    <button
      type="button"
      onClick={() => { setCrop({ x: 0, y: 0 }); setZoom(1); setCroppedAreaPixels(null); setCropOpen(true) }}
      disabled={!imageFile || loading}
      style={{ ...s.skipBtn, borderColor: 'rgba(var(--accent-rgb),.35)', color: 'var(--accent-light)' }}
    >
      ✂️ Cắt ảnh (khung vuông 1:1)
    </button>
  )

  // Khối nút tách nền — dùng chung ở bước ANALYZE và DETAILS.
  const renderBgControls = () => (
    <div style={s.bgBox}>
      {bgStatus === 'done' ? (
        <>
          <span style={s.bgDoneBadge}>✂️ Đã tách nền</span>
          <button type="button" onClick={handleRestoreOriginal} disabled={bgBusy || loading} style={s.bgUndoBtn}>
            ↩ Giữ ảnh gốc
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={handleRemoveBackground}
            disabled={!imageFile || bgBusy || loading}
            style={{ ...s.bgBtn, opacity: (!imageFile || bgBusy || loading) ? 0.6 : 1 }}
          >
            {bgStatus === 'downloading'
              ? `⏳ Đang tải model lần đầu${bgProgress != null ? `... ${bgProgress}%` : '...'}`
              : bgStatus === 'processing'
                ? '⏳ Đang tách nền...'
                : '✂️ Tách nền (miễn phí)'}
          </button>
          {bgStatus === 'downloading' && (
            <p style={s.bgNote}>{BG_MODEL_DOWNLOAD_NOTE}</p>
          )}
          {bgStatus === 'error' && bgError && (
            <>
              <p style={s.bgErrorText}>{bgError}</p>
              <button type="button" onClick={handleRemoveBackground} disabled={bgBusy || loading} style={s.bgRetryBtn}>
                Thử tách nền lại
              </button>
            </>
          )}
          {bgStatus !== 'error' && (
            <p style={s.bgNote}>Tách nền chạy ngay trên máy bạn, không gửi ảnh đi đâu, không tốn phí.</p>
          )}
        </>
      )}
    </div>
  )

  const handleFile = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    await processIncomingFile(file, 'gallery')
    e.target.value = ''
  }

  const handleLiveCameraCapture = async (file) => {
    await processIncomingFile(file, 'camera-live')
  }

  const handleCameraFallbackFile = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    await processIncomingFile(file, 'camera-native')
    e.target.value = ''
  }

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    }
  }, [])

  // (v3.1.19) ĐÃ BỎ preload model khi mở modal: preload tải 76MB nền trong
  // khi user bấm "Tách nền" lại tải thêm 76MB nữa cùng lúc (~44 request
  // 4MB song song) — trên mạng yếu/proxy dễ làm chết cả 2 lượt tải.
  // Lần bấm đầu tự tải 1 lượt là đủ; các lần sau dùng cache trình duyệt.

  const handleQuickAnalyze = async () => {

    try {
      requireOnline()
    } catch (e) {
      setError(e.message)
      return
    }

    if (!consume()) {
      setError('⚠️ Đã hết lượt dùng AI hôm nay. Bạn vẫn có thể điền thông tin thủ công bên dưới.')
      setStep(hasBodyMeasurements(profile) ? STEPS.DETAILS : STEPS.BODY)
      return
    }

    setLoading(true)
    setError('')
    try {

      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        // Keep the MIME prefix; analyzeClothing extracts the payload and forwards
        // the original image/png or image/webp type to the vision provider.
        reader.onload  = (e) => resolve(e.target.result)
        reader.onerror = ()  => reject(new Error('Không đọc được file ảnh'))
        reader.readAsDataURL(imageFile)
      })
      const result = await analyzeClothingImage(base64)
      setAnalysis(result)
      const normalizedResult = { ...result }
      if (normalizedResult.type === 'Không xác định') {
        normalizedResult.type = ''
      }
      // (v3.1.16) AI điền mùa/dịp: lấy TẤT CẢ gợi ý (season_suggestion[] /
      // occasion_tags[] + occasion_primary) khớp với danh sách, nối dấu phẩy
      // — user sửa tay nếu sai.
      const aiSeasons = matchMultiOptions(normalizedResult.season_suggestion, SEASONS)
      const aiOccasions = matchMultiOptions(
        [...(normalizedResult.occasion_tags || []), normalizedResult.occasion_primary], OCCASIONS)
      setItemData(d => ({
        ...d,
        ...normalizedResult,
        ...(aiSeasons.length ? { season: aiSeasons.join(', ') } : {}),
        ...(aiOccasions.length ? { occasion: aiOccasions.join(', ') } : {}),
      }))

      setAiData(normalizedResult)
      setAnalysisType('quick')

      if (!hasBodyMeasurements(profile)) {
        setStep(STEPS.BODY)
      } else {
        setStep(STEPS.CATEGORY)
      }
    } catch (e) {

      add(1)
      setError(toVietnameseErrorMessage(e, 'Không thể phân tích ảnh. Vui lòng thử lại.') + ' (Lượt dùng đã được hoàn lại)')
    } finally {
      setLoading(false)
    }
  }

  const handleDetailedAnalyze = async () => {
    if (!isPremium) return

    try {
      requireOnline()
    } catch (e) {
      setError(e.message)
      return
    }

    if (!consume()) {
      setError('⚠️ Đã hết lượt dùng AI hôm nay.')
      return
    }

    let creditsConsumedThisRun = 1

    setLoading(true)
    setError('')
    try {

      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload  = (e) => resolve(e.target.result)
        reader.onerror = ()  => reject(new Error('Không đọc được file ảnh'))
        reader.readAsDataURL(imageFile)
      })

      const result = await analyzeClothingImage(base64)
      setAnalysis(result)

      const normalizedResult = { ...result }
      if (normalizedResult.type === 'Không xác định') {
        normalizedResult.type = ''
        setError('⚠️ AI chưa nhận diện được loại quần áo, vui lòng chọn tay ở mục "Loại" bên dưới.')
      }
      setItemData(d => ({ ...d, ...normalizedResult }))

      if (!consume()) {
        setError('⚠️ Hết lượt AI — dùng kết quả phân tích nhanh.')
        setAnalysisType('quick')
      } else {
        creditsConsumedThisRun = 2
        // doEnhance tự set analysisType ở CẢ 2 nhánh (thành công → 'detailed',
        // thất bại → 'quick' fallback) — không set lại ở đây nữa. Trước đây có
        // 1 dòng setAnalysisType('detailed') vô điều kiện ngay sau await, đè
        // mất kết quả 'quick' mà doEnhance vừa set khi enhance lỗi → UI hiển
        // thị nhầm là "Phân tích Chi tiết" thành công dù thực ra đã fallback.
        // (v3.1.16) refundOnFail: lượt enhance đã trừ ở trên được hoàn lại nếu
        // enhance lỗi (trước đây mất oan 2 lượt vì doEnhance nuốt lỗi trong).
        await doEnhance(normalizedResult, { refundOnFail: true })
      }
      setStep(hasBodyMeasurements(profile) ? STEPS.DETAILS : STEPS.BODY)
    } catch (e) {

      add(creditsConsumedThisRun)
      setError(toVietnameseErrorMessage(e, 'Không thể phân tích ảnh. Vui lòng thử lại.') + ' (Lượt dùng đã được hoàn lại)')
    } finally {
      setLoading(false)
    }
  }

  const doEnhance = async (baseAnalysis, { refundOnFail = false } = {}) => {

    try {
      requireOnline()
    } catch (e) {
      setError(e.message)
      return
    }

    setEnhancing(true)
    try {
      const result = await callApi('enhanceClothingAnalysis', {
        itemId:     savedItemId || '_preview',

        isPreview:  !savedItemId,
        type:     baseAnalysis.type     || itemData.type,
        color:    baseAnalysis.color    || itemData.color,
        pattern:  baseAnalysis.pattern  || itemData.pattern,
        material: baseAnalysis.material || itemData.material,
        fit:      baseAnalysis.fit      || itemData.fit,
        userApiKey: getGeminiApiKey() || undefined,
      }, { retry: false })
      if (result?.enhancedMetadata) {
        setAnalysis(prev => ({ ...prev, enhancedMetadata: result.enhancedMetadata }))
        setAnalysisType('detailed')

        // (v3.1.16) Mùa/dịp nhiều giá trị: season/occasion có thể là chuỗi nối
        // dấu phẩy hoặc mảng (season_suggestion/occasion_tags) — lấy tất cả
        // mục khớp thay vì chỉ 1 giá trị đầu như trước.
        const matchedSeasons = matchMultiOptions(
          [result.enhancedMetadata.season, ...(result.enhancedMetadata.season_suggestion || [])], SEASONS)
        const matchedOccasions = matchMultiOptions(
          [result.enhancedMetadata.occasion, ...(result.enhancedMetadata.occasion_tags || [])], OCCASIONS)
        setItemData(d => ({
          ...d,
          ...(matchedSeasons.length ? { season: matchedSeasons.join(', ') } : {}),
          ...(matchedOccasions.length ? { occasion: matchedOccasions.join(', ') } : {}),
        }))
      }
    } catch (e) {

      console.error('Enhance thất bại:', e.message)
      setAnalysisType('quick')
      if (refundOnFail) {
        // Hoàn lại lượt enhance đã trừ (đường Phân tích Chi tiết): trước đây
        // doEnhance nuốt lỗi bên trong nên catch ngoài — chỗ duy nhất hoàn
        // lượt — không bao giờ chạy, user mất oan 2 lượt.
        add(1)
        setError('⚠️ Phân tích Chi tiết thất bại, đã dùng kết quả Phân tích Nhanh thay thế. (Lượt dùng đã được hoàn lại)')
      } else {
        // Đường "Nâng cấp lên Chi tiết" ở bước DETAILS không trừ lượt nên
        // không ghi "có thể đã bị trừ" như trước (sai sự thật).
        setError('⚠️ Phân tích Chi tiết thất bại, đã dùng kết quả Phân tích Nhanh thay thế.')
      }
    } finally {
      setEnhancing(false)
    }
  }

  // (v3.1.27) "Phân tích sâu" — chỉ Premium: AI gợi ý 3 outfit hoàn chỉnh
  // dùng CHÍNH các món trong tủ đồ của user (server đọc tủ phía server).
  // Không consume lượt AI riêng — Premium không giới hạn lượt; Free bị
  // chặn ngay ở nút (và server trả 403 nếu gọi trực tiếp).
  const handleDeepAnalyze = async () => {
    if (!isPremium || deepLoading || loading) return
    if (!imageFile) {
      setError('Chưa có ảnh để phân tích sâu.')
      return
    }
    try {
      requireOnline()
    } catch (e) {
      setError(e.message)
      return
    }
    setDeepLoading(true)
    setError('')
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload  = (e) => resolve(e.target.result)
        reader.onerror = ()  => reject(new Error('Không đọc được file ảnh'))
        reader.readAsDataURL(imageFile)
      })
      const result = await analyzeDeepImage(base64, analysis || undefined)
      setDeepInsight(result?.deepInsight || null)
      if (!result?.deepInsight?.outfit_ideas?.length) {
        setError('⚠️ AI chưa gợi ý được outfit cho món này. Thử lại sau nhé.')
      }
    } catch (e) {
      setError(toVietnameseErrorMessage(e, 'Không thể phân tích sâu lúc này. Vui lòng thử lại.'))
    } finally {
      setDeepLoading(false)
    }
  }

  // Danh mục AI nhận dạng (đã chuẩn hoá: "shoes" → "footwear", ...) hoặc người dùng tự chọn.
  // Không còn mặc định "tops": nếu chưa biết thì bắt người dùng chọn.
  const aiCategory = normalizeCategory(aiData?.category, aiData?.type, aiData?.custom_type)
  const activeCategory = categoryChoice || aiCategory || null

  const handleCategorySave = (measurementsData) => {
    setMeasurements(measurementsData)

    if (measurementsData.type) setItemData(d => ({ ...d, type: measurementsData.type }))
    if (measurementsData.color) setItemData(d => ({ ...d, color: measurementsData.color }))
    setStep(STEPS.DETAILS)
  }

  const handleSave = async () => {
    if (!itemData.type || !itemData.color) {
      setError('Vui lòng điền ít nhất Loại và Màu sắc')
      return
    }
    // (v3.1.16) Không cho lưu khi chưa có nhóm đồ: trước đây đường tắt "Bỏ qua,
    // tự điền thủ công" bỏ qua bước chọn nhóm → category null → món không hiện
    // ở tab Quần/Áo... mà chỉ thấy ở "Tất cả". Lưới an toàn: suy ra nhóm từ
    // loại đồ (vd. "Quần cargo" → pants) nếu form chưa gán.
    const resolvedCategory = measurements?.category || activeCategory
      || normalizeCategory(null, itemData.type, itemData.custom_type)
    if (!resolvedCategory) {
      setError('Vui lòng chọn nhóm đồ (Áo / Quần / Đầm / ...) ở bước chọn nhóm trước khi lưu.')
      setStep(STEPS.CATEGORY)
      return
    }
    if (loading) return

    try {
      requireOnline()
    } catch (e) {
      setError(e.message)
      return
    }
    setLoading(true)
    try {
      // Lưu cả chi tiết phân tích mới (silhouette, fabric_weight, care_notes,
      // colour_harmony, style_tags...) vào enhanced_metadata để lần sau mở tủ
      // vẫn còn — trước đây chỉ lưu enhancedMetadata của bước enhance, các
      // field phân tích nhanh (pattern/material/fit/...) bị rơi mất khi lưu.
      const analysisDetail = analysis ? {
        pattern: analysis.pattern || null,
        material: analysis.material || null,
        fit: analysis.fit || null,
        silhouette: analysis.silhouette || null,
        fabric_weight: analysis.fabric_weight || null,
        care_notes: analysis.care_notes || null,
        colour_harmony: analysis.colour_harmony || null,
        style_tags: Array.isArray(analysis.style_tags) ? analysis.style_tags : [],
        versatility_score: analysis.versatility_score ?? null,
        confidence: analysis.confidence ?? null,
        season_suggestion: Array.isArray(analysis.season_suggestion) ? analysis.season_suggestion : [],
        occasion_tags: Array.isArray(analysis.occasion_tags) ? analysis.occasion_tags : [],
      } : null
      const id = await saveClothingItem(user.uid, {
        ...itemData,
        analysisType: analysisType || 'manual',
        enhancedMetadata: analysisDetail || analysis?.enhancedMetadata
          ? { ...analysisDetail, ...(analysis?.enhancedMetadata || {}) }
          : null,

        // (v3.1.31) Size ở form nhanh trước đây không được lưu (bảng
        // clothing_items không có cột size) → gộp vào measurements.size để
        // trang Phân tích Style nhận ra món đã có size. Size chi tiết của
        // form đo (dài dây/cỡ nhẫn...) được ưu tiên hơn "Free size".
        measurements: measurements
          ? { ...measurements, size: measurements.size || itemData.size || null }
          : (itemData.size ? { size: itemData.size } : null),
        category: resolvedCategory,
        display_name: customName.trim() || measurements?.display_name || itemData.type || null,
        custom_type: measurements?.custom_type || null,
      }, imageFile)
      setSavedItemId(id)
      if (onSuccess) onSuccess()
      else onClose()
    } catch (e) {

      setError(toVietnameseErrorMessage(e, 'Không thể lưu món đồ. Vui lòng thử lại.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={s.overlay}>
      <div style={s.modal}>
        <div style={s.header}>
          <h3 style={{ margin:0, fontSize:17 }}>Thêm món đồ</h3>
          <button onClick={onClose} style={s.closeBtn}>✕</button>
        </div>

        {error && <div style={s.errorBox}>{error}</div>}

        {}
        {step === STEPS.SOURCE && (
          <div style={s.body}>
            <p style={s.hint}>Chọn ảnh món đồ của bạn</p>
            <div style={s.srcRow}>
              <button onClick={() => fileRef.current.click()} style={s.srcBtn}>📁 Thư viện</button>
              {}
              <button onClick={() => { setError(''); setStep(STEPS.CAMERA) }} style={{ ...s.srcBtn, position: 'relative' }}>
                📷 Camera
                <span style={s.accuracyBadge}>✓ Chuẩn màu</span>
              </button>
            </div>
            <input ref={fileRef} type="file" accept="image/*" onChange={handleFile} style={{ display: 'none' }} />
            {}
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={handleCameraFallbackFile} style={{ display: 'none' }} />
          </div>
        )}

        {}
        {step === STEPS.CAMERA && (
          <div style={s.body}>
            <LiveCamera
              onCapture={handleLiveCameraCapture}
              onFallbackToFileInput={() => { setStep(STEPS.SOURCE); cameraRef.current?.click() }}
              onClose={() => setStep(STEPS.SOURCE)}
            />
          </div>
        )}

        {}
        {step === STEPS.ANALYZE && (
          <div style={s.body}>
            {preview && <img src={preview} alt="" style={s.preview}
              onError={e => { e.target.style.display='none' }}/>}
            {}
            {imageSource && imageSource !== 'camera-live' && (
              <p style={s.galleryHint}>
                💡 Ảnh này chưa qua kiểm tra ánh sáng — màu sắc AI đọc được
                có thể không chính xác nếu ảnh chụp dưới đèn vàng hoặc thiếu sáng.
              </p>
            )}
            {renderBgControls()}
            {renderCropButton()}
            <p style={s.hint}>Chọn chế độ phân tích:</p>

            <div style={s.analyzeRow}>
              {}
              {}
              <button
                onClick={handleQuickAnalyze}
                disabled={loading || !isOnline}
                style={{
                  ...s.analyzeBtn,
                  background: isOnline ? 'linear-gradient(135deg,var(--btn-primary),var(--btn-primary-dark))' : 'var(--surface-subtle)',
                  opacity: isOnline ? 1 : 0.6,
                  cursor: isOnline ? 'pointer' : 'not-allowed',
                }}
              >
                {!isOnline ? '📡 Mất mạng' : loading ? '⏳ Đang phân tích...' : '⚡ Phân tích Nhanh'}
                <span style={s.analyzeSub}>5 trường cơ bản • Miễn phí</span>
              </button>

              {}
              {}
              <div style={{ position:'relative' }}>
                <button
                  onClick={handleDetailedAnalyze}
                  disabled={loading || !isPremium || !isOnline}
                  style={{
                    ...s.analyzeBtn,
                    background: (isPremium && isOnline)
                      ? 'linear-gradient(135deg,var(--gold),#EF4444)'
                      : 'var(--surface-subtle)',
                    opacity: (isPremium && isOnline) ? 1 : 0.6,
                    cursor: (isPremium && isOnline) ? 'pointer' : 'not-allowed',
                  }}
                >
                  {!isOnline ? '📡 Mất mạng' : loading && isPremium ? '⏳ Đang phân tích...' : '🔬 Phân tích Chi tiết'}
                  <span style={s.analyzeSub}>
                    {!isOnline ? '' : isPremium ? 'Style · Dịp · Mùa · Tags' : '🔒 Chỉ Premium'}
                  </span>
                </button>
                {!isPremium && (
                  <div style={s.premiumTooltip}>Nâng cấp Premium để dùng</div>
                )}
              </div>
            </div>

            <button onClick={() => { setError(''); setStep(hasBodyMeasurements(profile) ? STEPS.DETAILS : STEPS.BODY) }} style={s.skipBtn}>
              Bỏ qua, tự điền thủ công →
            </button>
          </div>
        )}

        {}
        {step === STEPS.BODY && (
          <div style={s.body}>
            <BodyMeasurementsForm
              profile={profile}
              onSaved={() => { setError(''); setStep(STEPS.CATEGORY) }}
              onSkip={() => { setError(''); setStep(STEPS.CATEGORY) }}
            />
          </div>
        )}

        {}
        {step === STEPS.CATEGORY && (
          <div style={{ ...s.body, gap: 0 }}>
            <div role="radiogroup" aria-label="Loại đồ" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {CATEGORIES.map(c => {
                const on = activeCategory === c
                return (
                  <button
                    key={c} type="button" role="radio" aria-checked={on}
                    onClick={() => setCategoryChoice(c)}
                    style={{
                      padding: '8px 14px', borderRadius: 999, fontSize: 14, fontWeight: 600, cursor: 'pointer',
                      border: on ? '1px solid var(--accent)' : '1px solid rgba(var(--accent-rgb),0.35)',
                      background: on ? 'var(--btn-primary-dark)' : 'var(--bg-elevated)', color: on ? '#fff' : 'var(--accent-light)',
                    }}
                  >
                    {CATEGORY_LABELS[c]}
                  </button>
                )
              })}
            </div>
            {!activeCategory && (
              <p style={{ color: 'var(--accent-light)', fontSize: 13, margin: '0 0 12px' }}>
                Chọn loại đồ để nhập đúng thông số (áo, quần, giày, mũ, phụ kiện).
              </p>
            )}
            {activeCategory && (
              <CategoryClothingForm
                key={activeCategory}
                category={activeCategory}
                initialData={
                  activeCategory === aiCategory
                    ? (aiData || {})
                    : { color: aiData?.color, material: aiData?.material, pattern: aiData?.pattern }
                }
                onSave={handleCategorySave}
                onCancel={() => setStep(STEPS.DETAILS)}
              />
            )}
          </div>
        )}

        {}
        {step === STEPS.DETAILS && (
          <div style={s.body}>
            {preview && (
              <div style={{ position:'relative', marginBottom:12 }}>
                <img src={preview} alt="" style={{ ...s.preview, marginBottom:0 }}
                  onError={e => { e.target.style.display='none' }}/>
                {}
                {analysisType && (
                  <span style={{
                    ...s.badge,
                    background: analysisType === 'detailed' ? 'rgba(var(--gold-rgb),0.9)' : 'rgba(var(--accent-rgb),0.9)',
                  }}>
                    {analysisType === 'detailed' ? '🔬 Chi tiết' : '⚡ Nhanh'}
                    {enhancing && ' (đang nâng cấp...)'}
                  </span>
                )}
              </div>
            )}

            {renderBgControls()}
            {renderCropButton()}

            {}
            {analysisType === 'quick' && isPremium && !enhancing && (
              <button
                onClick={() => { if (!enhancing && !loading) doEnhance(analysis || {}) }}
                style={{ ...s.skipBtn, color:'var(--gold)', borderColor:'rgba(var(--gold-rgb),.3)', marginBottom:8 }}
              >
                🔬 Nâng cấp lên Chi tiết →
              </button>
            )}
            {enhancing && <p style={{ color:'var(--gold)', fontSize:13, textAlign:'center' }}>🔬 Đang phân tích chi tiết...</p>}

            {}
            <div style={{ position:'relative', marginBottom:8 }}>
              <button
                onClick={handleDeepAnalyze}
                disabled={deepLoading || loading || !isPremium || !isOnline}
                style={{
                  ...s.skipBtn, width:'100%', color: (isPremium && isOnline) ? 'var(--gold)' : 'var(--text-muted)',
                  borderColor:'rgba(var(--gold-rgb),.4)', marginBottom:0,
                  background: (isPremium && isOnline) ? 'rgba(var(--gold-rgb),0.08)' : 'transparent',
                  cursor: (isPremium && isOnline && !deepLoading) ? 'pointer' : 'not-allowed',
                  opacity: deepLoading ? 0.7 : 1,
                }}
              >
                {deepLoading ? '✨ Đang gợi ý outfit từ tủ đồ của bạn...' : isPremium ? '✨ Gợi ý outfit từ tủ đồ của bạn' : '✨ Gợi ý outfit từ tủ đồ — 🔒 Chỉ Premium'}
              </button>
              {!isPremium && (
                <div style={s.premiumTooltip}>Nâng cấp Premium để dùng</div>
              )}
            </div>
            {deepInsight && (
              <div style={{ background:'rgba(var(--gold-rgb),0.07)', border:'1px solid rgba(var(--gold-rgb),0.3)', borderRadius:12, padding:12, marginBottom:12 }}>
                <p style={{ color:'var(--gold)', fontWeight:700, fontSize:14, margin:'0 0 8px' }}>✨ Phân tích sâu — mặc món này với gì trong tủ của bạn</p>
                {(deepInsight.outfit_ideas || []).map((idea, i) => (
                  <div key={i} style={{ background:'var(--surface-subtle)', borderRadius:10, padding:10, marginBottom:8 }}>
                    <p style={{ fontWeight:600, fontSize:13, margin:'0 0 2px', color:'var(--text-primary)' }}>{idea.title}{idea.occasion ? <span style={{ color:'var(--text-muted)', fontWeight:400 }}> · {idea.occasion}</span> : null}</p>
                    <p style={{ fontSize:13, color:'var(--accent-light)', margin:'0 0 2px' }}>{(idea.items || []).join(' + ')}</p>
                    {idea.note && <p style={{ fontSize:12, color:'var(--text-muted)', margin:0, fontStyle:'italic' }}>{idea.note}</p>}
                  </div>
                ))}
                {(deepInsight.color_matches?.length > 0) && (
                  <p style={{ fontSize:13, color:'var(--text-primary)', margin:'0 0 6px' }}>🎨 Hợp màu: <span style={{ color:'var(--accent-light)' }}>{deepInsight.color_matches.join(', ')}</span></p>
                )}
                {(deepInsight.care_tips?.length > 0) && (
                  <div style={{ margin:'0 0 6px' }}>
                    {deepInsight.care_tips.map((tip, i) => (
                      <p key={i} style={{ fontSize:13, color:'var(--accent-light)', margin:'0 0 2px' }}>🧺 {tip}</p>
                    ))}
                  </div>
                )}
                {deepInsight.style_note && (
                  <p style={{ fontSize:13, color:'var(--text-muted)', margin:0, fontStyle:'italic' }}>{deepInsight.style_note}</p>
                )}
              </div>
            )}

            {}
            {[
              { label:'Loại', key:'type', type:'combo', opts:CLOTHING_TYPES.filter(t => t !== 'Tất cả') },
              { label:'Màu sắc', key:'color', type:'text', placeholder:'VD: Xanh navy, Đen, Trắng...' },
              { label:'Họa tiết', key:'pattern', type:'text', placeholder:'VD: Trơn, Sọc caro...' },
              { label:'Chất liệu', key:'material', type:'text', placeholder:'VD: cotton, len, da, kim loại, nhựa...' },
              { label:'Form dáng', key:'fit', type:'text', placeholder:'VD: regular, relaxed, oversized, ôm...' },
              { label:'Kích cỡ', key:'size', type:'select',
                opts: SIZE_BY_TYPE[itemData.type] || DEFAULT_SIZES },

              { label:'Mùa', key:'season', type:'multi', opts: SEASONS,
                hint:'Chọn được nhiều mùa — VD: hoodie mặc Thu, Đông.' },
              { label:'Dịp sử dụng', key:'occasion', type:'multi', opts: OCCASIONS,
                hint:'Chọn được nhiều dịp — VD: quần kaki be đi du lịch, đi tiệc.' },
            ].map(field => field.type === 'multi' ? (
              <MultiPicker key={field.key} label={field.label} value={itemData[field.key] || ''}
                onChange={v => setItemData(d => ({ ...d, [field.key]: v }))}
                options={field.opts} hint={field.hint} />
            ) : (
              <div key={field.key} style={s.field}>
                <label style={s.label}>{field.label}</label>
                {field.type === 'select' ? (
                  <select value={itemData[field.key]} onChange={e => setItemData(d=>({...d,[field.key]:e.target.value}))} style={s.input}>
                    <option value="">-- Chọn --</option>
                    {(field.opts||[]).map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : field.type === 'combo' ? (

                  <>
                    <input
                      type="text"
                      list={`${field.key}-suggestions`}
                      value={itemData[field.key] || ''}
                      onChange={e => setItemData(d=>({...d,[field.key]:e.target.value}))}
                      placeholder="Chọn hoặc tự nhập loại khác..."
                      style={s.input}
                    />
                    <datalist id={`${field.key}-suggestions`}>
                      {(field.opts||[]).map(o => <option key={o} value={o} />)}
                    </datalist>
                  </>
                ) : (
                  <input type="text" value={itemData[field.key] || ''} onChange={e => setItemData(d=>({...d,[field.key]:e.target.value}))} placeholder={field.placeholder || ''} style={s.input}/>
                )}

                {}
                {field.key === 'size' && SIZE_REFERENCE_CM[itemData.size] && (
                  <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                    📏 Tham khảo: ngực {SIZE_REFERENCE_CM[itemData.size].chest}cm ·
                    eo {SIZE_REFERENCE_CM[itemData.size].waist}cm
                    <span style={{ display: 'block', marginTop: 2, fontStyle: 'italic' }}>
                      (số liệu ước lượng chung — mỗi shop có thể may lệch 5-6cm,
                      nếu biết số đo thật của món đồ, ghi vào ô "Số đo nhanh" bên dưới)
                    </span>
                  </p>
                )}
              </div>
            ))}

            {}
            <div style={s.field}>
              <label style={s.label}>
                Tên món đồ <span style={{ color:'var(--text-muted)', fontWeight:400 }}>— tuỳ chọn, để phân biệt các món giống nhau</span>
              </label>
              <input
                type="text"
                value={customName}
                onChange={e => setCustomName(e.target.value)}
                placeholder="VD: Tóc giả bob nâu, Nhẫn bạc chữ A"
                style={s.input}
              />
            </div>

            {}
            <div style={s.field}>
              <label style={s.label}>
                Số đo nhanh (cm) <span style={{ color:'var(--text-muted)', fontWeight:400 }}>— tuỳ chọn, ghi nhanh số đo bạn tự đo (số đo chi tiết điền ở tab Thông số chi tiết)</span>
              </label>
              <input
                type="text"
                value={itemData.actualMeasurementCm || ''}
                onChange={e => setItemData(d=>({...d, actualMeasurementCm: e.target.value}))}
                placeholder="vd: ngực 92cm, dài 68cm"
                style={s.input}
              />
            </div>

            {}
            {analysis?.enhancedMetadata && (
              <div style={s.enhancedBox}>
                <p style={{ color:'var(--gold)', fontWeight:600, marginBottom:8, fontSize:13 }}>🔬 Kết quả phân tích chi tiết</p>
                {analysis.enhancedMetadata.style    && <p style={s.enhancedRow}>✦ Phong cách: {analysis.enhancedMetadata.style}</p>}
                {analysis.enhancedMetadata.occasion && <p style={s.enhancedRow}>✦ Dịp: {analysis.enhancedMetadata.occasion}</p>}
                {analysis.enhancedMetadata.season   && <p style={s.enhancedRow}>✦ Mùa: {analysis.enhancedMetadata.season}</p>}
                {analysis.enhancedMetadata.tags?.length > 0 && (
                  <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginTop:6 }}>
                    {analysis.enhancedMetadata.tags.map(tag => (
                      <span key={tag} style={s.tag}>{tag}</span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {}
            <button onClick={handleSave} disabled={loading || !isOnline} className="btn-primary" style={{ marginTop:16, opacity: !isOnline ? 0.6 : 1, cursor: !isOnline ? 'not-allowed' : 'pointer' }}>
              {!isOnline ? '📡 Mất kết nối mạng' : loading ? '⏳ Đang lưu...' : '💾 Lưu món đồ'}
            </button>
          </div>
        )}
      </div>

      {}
      {cropOpen && preview && (
        <div style={s.cropOverlay}>
          <div style={s.cropBox}>
            <div style={s.cropArea}>
              <Cropper
                image={preview}
                crop={crop}
                zoom={zoom}
                aspect={1}
                onCropChange={setCrop}
                onCropComplete={(_, pixels) => setCroppedAreaPixels(pixels)}
                onZoomChange={setZoom}
              />
            </div>
            <div style={s.cropControls}>
              <label style={{ fontSize: 12, color: 'var(--text-muted)', flex: 1 }}>
                Phóng to
                <input type="range" min={1} max={3} step={0.1} value={zoom} onChange={e => setZoom(Number(e.target.value))} style={{ width: '100%' }} />
              </label>
              <button type="button" onClick={() => setCropOpen(false)} style={s.cropCancelBtn}>Hủy</button>
              <button type="button" onClick={handleApplyCrop} disabled={cropping} style={s.cropApplyBtn}>
                {cropping ? 'Đang cắt…' : '✓ Áp dụng'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const s = {
  overlay:   { position:'fixed', inset:0, background:'rgba(0,0,0,.7)', backdropFilter:'blur(4px)', zIndex:3000, display:'flex', alignItems:'flex-end', justifyContent:'center', padding:'0 0 80px' },
  modal:     { background:'var(--bg-primary)', border:'1px solid rgba(var(--accent-rgb),.25)', borderRadius:20, width:'100%', maxWidth:420, maxHeight:'80vh', overflow:'hidden', display:'flex', flexDirection:'column' },
  header:    { display:'flex', justifyContent:'space-between', alignItems:'center', padding:'14px 16px', borderBottom:'1px solid rgba(var(--accent-rgb),.12)' },
  closeBtn:  { background:'none', border:'none', color:'var(--text-muted)', fontSize:20, cursor:'pointer' },
  body:      { flex:1, overflowY:'auto', padding:'16px', display:'flex', flexDirection:'column', gap:12, scrollbarWidth:'none' },
  errorBox:  { background:'rgba(244,63,94,.1)', border:'1px solid rgba(244,63,94,.3)', borderRadius:10, padding:'10px 14px', margin:'0 16px', fontSize:13, color:'#F43F5E' },
  hint:      { color:'var(--text-muted)', fontSize:14, margin:0, textAlign:'center' },
  srcRow:    { display:'flex', gap:10 },
  srcBtn:    { flex:1, background:'var(--surface-subtle)', border:'1px solid rgba(var(--accent-rgb),.2)', borderRadius:12, padding:'14px 10px', color:'var(--text-primary)', fontSize:14, cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'center', gap:6 },

  accuracyBadge: { position:'absolute', top:-8, right:-6, background:'#10B981', color:'#fff', fontSize:9, fontWeight:700, padding:'2px 7px', borderRadius:50, whiteSpace:'nowrap' },

  galleryHint: { background:'rgba(var(--gold-rgb),.08)', border:'1px solid rgba(var(--gold-rgb),.2)', borderRadius:10, padding:'8px 12px', color:'var(--gold)', fontSize:12, margin:0, lineHeight:1.4 },
  preview:   { width:'100%', height:180, objectFit:'contain', borderRadius:12, background:'var(--surface-subtle)', marginBottom:4 },
  analyzeRow:{ display:'flex', flexDirection:'column', gap:10 },
  analyzeBtn:{ border:'none', borderRadius:14, padding:'14px 16px', color:'#fff', fontWeight:600, cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'center', gap:4, width:'100%' },
  analyzeSub:{ fontSize:11, opacity:.8, fontWeight:400 },
  skipBtn:   { background:'none', border:'1px solid rgba(var(--accent-rgb),.2)', borderRadius:10, padding:'8px 14px', color:'var(--text-muted)', fontSize:12, cursor:'pointer', textAlign:'center' },
  bgBox:     { background:'rgba(var(--accent-rgb),.07)', border:'1px solid rgba(var(--accent-rgb),.2)', borderRadius:12, padding:'10px 12px', display:'flex', flexDirection:'column', gap:8, alignItems:'stretch' },
  bgBtn:     { background:'linear-gradient(135deg,var(--btn-primary),var(--btn-primary-dark))', border:'none', borderRadius:10, padding:'10px 14px', color:'#fff', fontSize:13, fontWeight:600, cursor:'pointer', width:'100%' },
  bgUndoBtn: { background:'none', border:'1px solid rgba(var(--accent-rgb),.35)', borderRadius:10, padding:'8px 14px', color:'var(--accent-light)', fontSize:12, cursor:'pointer', width:'100%' },
  bgRetryBtn:{ background:'none', border:'1px solid rgba(244,63,94,.4)', borderRadius:10, padding:'8px 14px', color:'#F87171', fontSize:12, cursor:'pointer', width:'100%' },
  bgDoneBadge:{ background:'rgba(16,185,129,.15)', border:'1px solid rgba(16,185,129,.35)', borderRadius:10, padding:'8px 14px', color:'#34D399', fontSize:12, fontWeight:600, textAlign:'center' },
  bgNote:    { color:'var(--text-muted)', fontSize:11, margin:0, textAlign:'center', lineHeight:1.4 },
  bgErrorText:{ color:'#F87171', fontSize:12, margin:0, textAlign:'center', lineHeight:1.4 },
  badge:     { position:'absolute', top:8, right:8, fontSize:11, fontWeight:700, color:'#fff', padding:'3px 10px', borderRadius:50, backdropFilter:'blur(4px)' },
  premiumTooltip: { position:'absolute', top:'calc(100% + 6px)', left:'50%', transform:'translateX(-50%)', background:'var(--bg-elevated)', border:'1px solid rgba(var(--gold-rgb),.3)', borderRadius:8, padding:'6px 12px', fontSize:11, color:'var(--gold)', whiteSpace:'nowrap', zIndex:10, pointerEvents:'none' },
  field:     { display:'flex', flexDirection:'column', gap:4 },
  label:     { fontSize:12, color:'var(--text-muted)' },
  input:     { background:'var(--surface-subtle)', border:'1px solid rgba(var(--accent-rgb),.2)', borderRadius:10, padding:'10px 13px', color:'var(--text-primary)', fontSize:14, outline:'none', fontFamily:'inherit' },
  enhancedBox:{ background:'rgba(var(--gold-rgb),.07)', border:'1px solid rgba(var(--gold-rgb),.25)', borderRadius:12, padding:'12px 14px' },
  enhancedRow:{ color:'var(--text-muted)', fontSize:13, margin:'3px 0' },
  tag:       { background:'rgba(var(--accent-rgb),.2)', border:'1px solid rgba(var(--accent-rgb),.3)', borderRadius:50, padding:'3px 10px', fontSize:11, color:'var(--accent-light)' },
  // (v3.1.13) Overlay cắt ảnh — phủ trên cả modal (zIndex 4000 > modal 3000).
  cropOverlay: { position:'fixed', inset:0, background:'rgba(0,0,0,.85)', zIndex:4000, display:'flex', alignItems:'center', justifyContent:'center', padding:16 },
  cropBox:   { width:'100%', maxWidth:420 },
  cropArea:  { position:'relative', height:'55vh', borderRadius:12, overflow:'hidden', background:'#000' },
  cropControls: { display:'flex', gap:8, marginTop:12, alignItems:'center' },
  cropCancelBtn: { background:'transparent', border:'1px solid var(--accent)', color:'var(--accent-light)', borderRadius:10, padding:'10px 16px', cursor:'pointer', fontSize:14 },
  cropApplyBtn: { background:'linear-gradient(135deg,var(--btn-primary),var(--btn-primary-dark))', border:'none', color:'#fff', borderRadius:10, padding:'10px 16px', cursor:'pointer', fontSize:14, fontWeight:600 },
}
