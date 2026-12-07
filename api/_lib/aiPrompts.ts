import { SEASONS, OCCASIONS, STYLE_TAGS, FITS, PATTERNS, MATERIALS, COLORS } from './constants.js';

const SEASONS_LIST    = Object.values(SEASONS)
const OCCASIONS_LIST  = Object.values(OCCASIONS)
const STYLE_TAGS_LIST = Object.values(STYLE_TAGS)
const FITS_LIST       = Object.values(FITS)
const PATTERNS_LIST   = Object.values(PATTERNS)
const MATERIALS_LIST  = Object.values(MATERIALS)
const COLORS_LIST     = Object.values(COLORS)

function buildAnalyzeClothingPrompt() {
  return `You are a professional fashion analyst. Analyze the clothing item in the image and respond with ONLY valid JSON (no markdown, no code blocks, no explanation).

Respond with this EXACT JSON structure (ALL fields required):
{
  "category": "tops|pants|dresses|outerwear|footwear|accessories|headwear",
  "type": "specific type e.g. t-shirt, jeans, blazer",
  "custom_type": "detailed variant e.g. Boxy oversized t-shirt",
  "sub_type": "loại chi tiết của phụ kiện — chỉ khi nhìn rõ: Dây chuyền → Mặt ngôi sao|Mặt tròn|Mặt chữ|Mặt đá|Dây xích|Dây mảnh; Nhẫn → Nhẫn trơn|Nhẫn mặt đá|Nhẫn chữ|Nhẫn đôi; Vòng tay → Dây da|Dây kim loại|Hạt đá|Vòng cứng; Bông tai → Dáng dài|Dáng tròn|Nụ đinh|Kẹp; Đồng hồ → Dây da|Dây kim loại|Dây cao su; Thắt lưng → Da|Vải|Kim loại; Khăn → Khăn quàng|Khăn bandana|Khăn lụa; không phải phụ kiện thì null",
  "display_name": "user-friendly Vietnamese name",
  "color": { "primary": "one of: ${COLORS_LIST.join(', ')}", "secondary": "one of the same list, or null" },
  "material": "one of: ${MATERIALS_LIST.join(', ')}",
  "fit": "${FITS_LIST.join('|')}",
  "pattern": "${PATTERNS_LIST.join('|')}",
  "season_suggestion": ["array of at most 2 seasons — pick only the best-fitting ones"],
  "season_flexibility": "note about wearing outside suggested season",
  "occasion_tags": ["array of at most 2 occasions from: ${OCCASIONS_LIST.join(', ')}"],
  "occasion_primary": "one of occasion_tags",
  "measurements": { "length_cm": null, "chest_cm": null },
  "description": {
    "overall": "2-3 sentence summary",
    "strengths": ["advantage 1", "advantage 2"],
    "limitations": ["limitation 1"],
    "style_tags": ["from: ${STYLE_TAGS_LIST.join(', ')}"],
    "sizing_note": "fit & size guidance",
    "fabric_care": "washing instructions"
  },
  "versatility_score": 7,
  "confidence": 0.85,
  "silhouette": "a-line|straight|fitted|relaxed|oversized|flared|bodycon|trapeze",
  "fabric_weight": "light|medium|heavy",
  "care_notes": "short washing/ironing guidance in Vietnamese, max 200 chars",
  "colour_harmony": { "primary_colors": ["color1"], "harmony_type": "complementary|analogous|monochromatic|neutral|contrast" },
  "style_tags": ["from: ${STYLE_TAGS_LIST.join(', ')}"]
}

CRITICAL RULES:
0. category MUST be exactly one of: tops (shirts, hoodies, sweaters, cardigans), pants (trousers, jeans, shorts, joggers), dresses (dresses, skirts — ĐẦM/VÁY ĐI RIÊNG, không gộp vào pants), outerwear (jackets, coats, blazers, trench, parka — ÁO KHOÁC ĐI RIÊNG, không gộp vào tops), footwear (shoes, sneakers, boots, sandals), accessories (bags, belts, watches, glasses, jewelry, scarves), headwear (hats, caps, beanies). Decide from the MAIN item in the photo — never default to "tops".
8. silhouette/fabric_weight/care_notes/colour_harmony/style_tags: điền đúng thực tế nhìn thấy; không biết thì để null (silhouette/fabric_weight) hoặc [] (style_tags), không bịa. style_tags chỉ dùng các tag đã liệt kê.
1. season_suggestion MUST be an array of at most 2 seasons — light jackets → ["Xuân","Thu"], t-shirts → ["Hè","Xuân"]
2. occasion_tags must use only: ${OCCASIONS_LIST.join(', ')} — at most 2 occasions
9. sub_type chỉ dùng đúng các giá trị đã liệt kê cho loại phụ kiện đó, không bịa; không rõ thì null
3. color.primary and color.secondary MUST be exactly one of the listed color names — pick the CLOSEST match, never invent a new color name
4. material MUST be exactly one of the listed material names — pick the CLOSEST match, never invent a new material name
5. confidence range 0.7-0.95 typical
6. versatility_score MUST be an integer from 1-10 (no decimals)
7. Return ONLY the JSON object — zero markdown, zero prose

JSON only:`
}

function buildGenerateOutfitsPrompt(items: any, userText: any = null) {
  const slim = items.map((i: any) => ({
    id: i.id,
    type: i.type,
    color: typeof i.color === 'object' ? i.color.primary : (i.color || 'unknown'),
    fit: i.fit || 'regular',
    occasion_tags: i.occasion_tags || [],
    season_suggestion: i.season_suggestion || [],
  }))

  return `You are a professional fashion stylist.
Wardrobe: ${JSON.stringify(slim)}
${userText ? `User request: "${userText}". Create exactly 3 outfits, each with 4-5 items.` : 'Create 3-5 coordinated outfits.'}

Respond with ONLY valid JSON (no markdown):
{
  "outfits": [
    {
      "items": ["item_id_1","item_id_2"],
      "title": "outfit name",
      "description": "why these items work together",
      "occasion": ["${OCCASIONS_LIST.slice(0,3).join('","')}"],
      "recommended_season": ["${SEASONS_LIST.slice(0,2).join('","')}"],
      "color_harmony": { "primary_colors": ["color1"], "harmony_type": "complementary|analogous|monochromatic|neutral" },
      "styling_notes": "accessory or adjustment tips",
      "fit_adjustments": { "item_id": "specific tailoring note" },
      "versatility": "how to adapt for different occasions",
      "overall_rating": 8,
      "confidence": 0.9
    }
  ]
}

RULES:
1. occasion = intersection of all item occasion_tags; if empty → use primary occasion of dominant item
2. fit_adjustments must be specific with measurements when possible
3. Return ONLY JSON, no markdown
4. DIVERSITY — bắt buộc cho cả lô: không hai outfit nào được trùng cùng cặp
   món lõi (áo + quần/váy + giày); mỗi outfit phải khác nhau ít nhất 1 trong
   3 thứ: dịp (occasion), tông màu chính, hoặc món statement (món nổi bật).
5. Không dùng cùng một món đồ trong quá 2 outfit của lô này; ưu tiên món
   chưa từng xuất hiện trong các outfit gần đây (xem recentOutfitSummaries
   nếu có) và món ít được phối nhất.
6. Luân phiên phong cách: nếu lô có 3+ outfit thì ít nhất 2 outfit phải
   khác dịp nhau (vd. 1 công sở + 1 dạo phố + 1 tiệc), không dồn hết vào
   cùng 1 dịp.
7. Ưu tiên dùng đủ nhóm: có đầm/váy hoặc áo khoác trong tủ thì ít nhất 1
   outfit phải dùng chúng, đừng chỉ phối áo + quần + giày mãi.
8. COMPOSITION — mỗi outfit 4–5 món, KHÔNG dưới 3 món: 1 quần/váy +
   1–2 áo (được layer t-shirt + hoodie/sweater) + 1 giày (nếu có giày
   trong tủ). Mũ tối đa 1, phụ kiện tối đa 2 — và CHỈ thêm mũ/phụ kiện khi
   user yêu cầu trong User request (có chữ "phụ kiện" hoặc "mũ"); không
   yêu cầu thì đừng thêm mũ/phụ kiện.

JSON only:`
}

function buildGenerateStyleInsightPrompt(items: any, outfits: any) {
  const wardrobeSummary = items.map((i: any) => ({
    type: i.type,
    color: typeof i.color === 'object' ? i.color.primary : i.color,
    style_tags: i.description?.style_tags || [],
  }))
  const outfitSummary = outfits.map((o: any) => ({
    title: o.title,
    colors: o.color_harmony?.primary_colors || [],
  }))

  return `You are a professional style analyst.
Wardrobe: ${JSON.stringify(wardrobeSummary)}
Recent outfits: ${JSON.stringify(outfitSummary)}

Respond with ONLY valid JSON:
{
  "style_conclusion": "ONE of: Streetwear|Minimal|Smart Casual|Preppy|Workwear|Techwear|Vintage|Athleisure|Bohemian|Classic|Streetwear + Minimal",
  "description": "paragraph explaining the style",
  "color_palette": ["dominant colors"],
  "key_characteristics": ["trait 1","trait 2","trait 3"],
  "recommendations": { "strengths": "what works well", "improvement_areas": "what to develop" },
  "metadata_flexibility": "Phân tích chỉ mang tính đại khái, không chính xác tuyệt đối đâu :^)"
}

CRITICAL: style_conclusion must be EXACTLY one of the listed values. Return ONLY JSON.`
}

function buildEditOutfitPrompt({ currentOutfit, lockedItems, candidateItems, styleShift, preferenceSummary }: any) {
  return `Bạn là stylist AI chuyên nghiệp người Việt Nam, đang CHỈNH SỬA lại 1 outfit có sẵn — không phải tạo mới từ đầu.

Outfit hiện tại: "${currentOutfit.routeName || currentOutfit.title || 'Outfit'}" — ${currentOutfit.description || ''}

CÁC MÓN BẮT BUỘC GIỮ NGUYÊN (không được bỏ, không được thay):
${JSON.stringify(lockedItems)}

CÁC MÓN CÓ THỂ CHỌN để lấp vào phần còn lại (chỉ được chọn trong danh sách này):
${JSON.stringify(candidateItems)}

${styleShift ? `YÊU CẦU ĐIỀU CHỈNH: ${styleShift}` : 'Giữ nguyên tinh thần chung của outfit — chỉ làm mới phần chưa khoá cho hài hoà hơn.'}
${preferenceSummary ? `\n${preferenceSummary}\n` : ''}

TRẢ VỀ JSON THUẦN (không markdown, không backtick, không text ngoài JSON) — dạng mảng chỉ có đúng 1 phần tử:
[
  {
    "items": ["itemId1", "itemId2"],
    "routeName": "Tên phong cách",
    "description": "1-2 câu: đã đổi gì, vì sao vẫn hợp",
    "scores": {"color": 85, "proportion": 80, "material": 75, "style": 88}
  }
]

QUY TẮC BẮT BUỘC:
1. MỌI id trong danh sách "giữ nguyên" PHẢI xuất hiện trong "items" — tuyệt đối không bỏ, không thay.
2. Mọi id KHÁC trong "items" phải lấy từ danh sách "có thể chọn" — không được bịa id không có trong 2 danh sách trên.
3. Chỉ trả về mảng JSON, không kèm gì khác.`
}

export { buildAnalyzeClothingPrompt, buildGenerateOutfitsPrompt, buildGenerateStyleInsightPrompt, buildEditOutfitPrompt, buildDeepAnalysisPrompt, SEASONS_LIST, OCCASIONS_LIST };

// (v3.1.27) Prompt cho "Phân tích sâu" — tính năng Premium: gợi ý outfit
// từ chính tủ đồ của user. Khác với "Phân tích Chi tiết" (mô tả sâu về
// BẢN THÂN món đồ: form/chất liệu/mùa/dịp), prompt này trả về những gì
// LÀM ĐƯỢC với món đồ: phối với món nào trong tủ, hợp màu nào, chăm sóc
// ra sao. wardrobeItems là danh sách gọn (tên + loại + màu) do server đọc
// từ Supabase — AI chỉ được gợi ý những món CÓ trong danh sách này, không
// được bịa thêm món user không có.
function buildDeepAnalysisPrompt(analysis: any, wardrobeItems: any[]) {
  const itemName = analysis?.display_name || analysis?.type || 'món đồ trong ảnh'
  const itemLine = [
    `Loại: ${analysis?.type || 'không rõ'}`,
    `Màu chính: ${analysis?.color || 'không rõ'}`,
    analysis?.secondaryColor ? `Màu phụ: ${analysis.secondaryColor}` : null,
    `Chất liệu: ${analysis?.material || 'không rõ'}`,
    `Form dáng: ${analysis?.fit || 'không rõ'}`,
    `Họa tiết: ${analysis?.pattern || 'không rõ'}`,
  ].filter(Boolean).join(' · ')
  const wardrobeLine = (wardrobeItems || [])
    .slice(0, 40)
    .map((w: any) => `${w.display_name || w.type || 'món đồ'} (${w.type || ''}${w.color ? `, ${w.color}` : ''})`)
    .join('; ') || '(tủ đồ đang trống)'

  return `You are a professional Vietnamese fashion stylist. The user shows you ONE clothing item (photo + basic analysis below) and their wardrobe list. Suggest how to wear this item using ONLY items from their wardrobe. Respond with ONLY valid JSON (no markdown, no code blocks, no explanation). All text in Vietnamese.

Item: ${itemName}
${itemLine}

User wardrobe (suggest ONLY from this list, never invent items the user does not own):
${wardrobeLine}

Respond with this EXACT JSON structure:
{
  "outfit_ideas": [
    { "title": "tên outfit, VD: Dạo phố cuối tuần", "occasion": "dịp mặc", "items": ["tên món trong tủ, đúng như danh sách trên", "tên món khác"], "note": "1 câu vì sao hợp" },
    { "title": "...", "occasion": "...", "items": ["..."], "note": "..." },
    { "title": "...", "occasion": "...", "items": ["..."], "note": "..." }
  ],
  "color_matches": ["màu hợp với món này", "màu hợp khác", "màu nên tránh"],
  "care_tips": ["1 mẹo giặt/bảo quản", "1 mẹo giữ form/màu"],
  "style_note": "1-2 câu nhận xét phong cách tổng thể của món này"
}

Rules: exactly 3 outfit_ideas (fewer only if the wardrobe is empty — then use the item alone with generic basics and say so in note). Each idea uses 2-4 items INCLUDING the shown item. color_matches: max 4 entries. care_tips: max 3 entries. Keep every string short (under 25 words).`
}
