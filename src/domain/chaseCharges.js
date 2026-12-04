const CHASE_CREDITS_CATEGORY_ID = 'income:credits'

export function getChaseChargeTotalCents({
  groups,
  activities,
  excludedActivityIds = [],
}) {
  const categoriesById = new Map(
    groups.flatMap((group) => group.categories.map((category) => [category.id, category])),
  )
  const excludedIds = new Set(excludedActivityIds)

  return activities.reduce((total, activity) => {
    if (activity.source !== 'chase' || excludedIds.has(activity.id)) return total

    const category = categoriesById.get(activity.categoryId)
    if (category?.type === 'expense') return total + activity.amountCents
    if (activity.categoryId === CHASE_CREDITS_CATEGORY_ID) {
      return total - activity.amountCents
    }
    return total
  }, 0)
}
