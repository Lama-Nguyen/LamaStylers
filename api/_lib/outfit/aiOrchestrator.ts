import { runOutfitProviderChain } from '../aiProviderChain.js';
import { computeOutfitOccasion, computeOutfitSeason } from './resultParser.js';
import { logWarn } from '../logger.js';
import { runEditOutfitProviderChain } from '../aiProviderChain.js';

async function generateOutfitsWithAI(items: any, userText: any, context: any = {}) {
  const {
    userApiKey,
    isPremium,
    likedOutfits = [],
    recentOutfitSummaries = [],
    preferenceSummary = null,
  } = context

  const { outfits, providerUsed, attempted } = await runOutfitProviderChain({
    items,
    userText,
    bodyInfo: context.bodyInfo || 'Không có số đo',
    isPremium,
    userApiKey,
    likedOutfits,
    recentOutfitSummaries,
    preferenceSummary,
  })

  if (!Array.isArray(outfits) || outfits.length === 0) {
    throw new Error(`AI không tạo được outfit (provider: ${providerUsed ?? 'none'}, attempts: ${attempted?.length ?? 0})`)
  }

  return outfits
    .map((outfit: any, idx: any) => {
      const outfitItems = (outfit.items || [])
        .map((id: any) => items.find((i: any) => i.id === id))
        .filter(Boolean)

      // parseOutfitJson (đã fix #29) đảm bảo outfit.items là mảng non-empty,
      // nhưng không thể biết ID trong đó có khớp item THẬT nào trong tủ đồ
      // user hay không (AI hallucination — bịa ID không tồn tại). Nếu filter
      // ở trên loại sạch, outfit này bị coi là hallucinate hoàn toàn — loại
      // bỏ hẳn khỏi kết quả trả về (không lưu DB cũ, không tính quota)
      // thay vì chỉ log rồi vẫn trả outfit rỗng cho generateOutfits.js.
      if (outfitItems.length === 0) {
        logWarn('aiOrchestrator', null, 'Outfit rỗng sau khi map ID — AI có thể đã hallucinate ID không tồn tại, đã loại bỏ khỏi kết quả', {
          outfitIndex: idx, providerUsed, rawItemIds: outfit.items,
        })
        return null
      }

      return {
        ...outfit,
        occasion:           computeOutfitOccasion(outfitItems),
        recommended_season: computeOutfitSeason(outfitItems),
      }
    })
    .filter(Boolean)
}

async function editOutfitWithAI(allItems: any, { currentOutfit, lockedItemIds, candidateItemIds, styleShift, userApiKey, isPremium, preferenceSummary }: any) {
  

  const slim = (i: any) => ({
    id: i.id, type: i.type,
    color: typeof i.color === 'object' ? i.color.primary : (i.color || 'unknown'),
    fit: i.fit || 'regular',
  })
  const lockedItems    = allItems.filter((i: any) => lockedItemIds.includes(i.id)).map(slim)
  const candidateItems = allItems.filter((i: any) => candidateItemIds.includes(i.id)).map(slim)

  const { outfit, providerUsed, attempted } = await runEditOutfitProviderChain({
    isPremium, userApiKey, currentOutfit, lockedItems, candidateItems, styleShift, preferenceSummary,
  })

  if (!outfit) {
    throw new Error(`AI không chỉnh sửa được outfit (provider: ${providerUsed ?? 'none'}, attempts: ${attempted?.length ?? 0})`)
  }

  const outfitItems = (outfit.items || [])
    .map((id: any) => allItems.find((i: any) => i.id === id))
    .filter(Boolean)

  // Cùng lý do như generateOutfitsWithAI ở trên — runEditOutfitProviderChain
  // dùng chung tryProviderList/parseOutfitJson (đã fix #29) nên outfit.items
  // đảm bảo là mảng non-empty, nhưng có thể chứa ID AI hallucinate không
  // khớp item thật nào trong allItems/lockedItems/candidateItems.
  if (outfitItems.length === 0) {
    logWarn('aiOrchestrator', null, 'Edit outfit rỗng sau khi map ID — AI có thể đã hallucinate ID không tồn tại', {
      providerUsed, rawItemIds: outfit.items,
    })
  }

  return {
    ...outfit,
    occasion:           computeOutfitOccasion(outfitItems),
    recommended_season: computeOutfitSeason(outfitItems),
  }
}

export { generateOutfitsWithAI, editOutfitWithAI };
