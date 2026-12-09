import { CREDITS_CATEGORY_ID } from '../data/categories'

export function getChaseChargeTotalCents({
  groups,
  activities,
  asOfMonth,
  excludedActivityIds = [],
}) {
  const categoriesById = new Map(
    groups.flatMap((group) => group.categories.map((category) => [category.id, category])),
  )
  const excludedIds = new Set(excludedActivityIds)

  return activities.reduce((total, activity) => {
    if (
      asOfMonth &&
      (!activity.date || activity.date.slice(0, 7) > asOfMonth)
    ) {
      return total
    }
    if (excludedIds.has(activity.id)) return total

    const category = categoriesById.get(activity.categoryId)
    if (category?.isTransfer) return total - activity.amountCents
    if (activity.source !== 'chase') return total
    if (category?.type === 'expense') return total + activity.amountCents
    if (activity.categoryId === CREDITS_CATEGORY_ID) {
      return total - activity.amountCents
    }
    return total
  }, 0)
}
