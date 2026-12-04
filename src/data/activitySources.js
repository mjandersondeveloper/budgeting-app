export const activitySources = [
  { id: 'chase', name: 'Chase Credit Card' },
  { id: 'huntington', name: 'Huntington' },
  { id: 'other', name: 'Other' },
]

export const activitySourceIds = new Set([
  ...activitySources.map((source) => source.id),
  'unassigned',
])

export function getActivitySourceLabel(sourceId) {
  if (sourceId === 'unassigned') return 'Unassigned'
  return activitySources.find((source) => source.id === sourceId)?.name ?? 'Unassigned'
}
