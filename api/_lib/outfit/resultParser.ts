function findDominantItem(items: any) {
  const priority: Record<string, number> = { tops: 3, shoes: 2, pants: 1, accessories: 0, headwear: 0 }
  return items.reduce((prev: any, curr: any) =>
    (priority[curr.category] || 0) > (priority[prev.category] || 0) ? curr : prev
  )
}

function computeOutfitOccasion(items: any) {
  if (!items?.length) return []
  let set = new Set(items[0].occasion_tags || [])
  for (let i = 1; i < items.length; i++) {
    const s2 = new Set(items[i].occasion_tags || [])
    set = new Set([...set].filter((x: any) => s2.has(x)))
  }
  if (set.size === 0) return [findDominantItem(items).occasion_primary].filter(Boolean)
  return Array.from(set)
}

function computeOutfitSeason(items: any) {
  if (!items?.length) return []
  let set = new Set(items[0].season_suggestion || [])
  for (let i = 1; i < items.length; i++) {
    const s2 = new Set(items[i].season_suggestion || [])
    set = new Set([...set].filter((x: any) => s2.has(x)))
  }
  if (set.size === 0) return findDominantItem(items).season_suggestion || []
  return Array.from(set)
}

export { computeOutfitOccasion, computeOutfitSeason, findDominantItem };
