import { useEffect, useMemo, useRef, useState } from 'react'
import { buildCategoryGroups } from './data/categories'
import { activitySources, getActivitySourceLabel } from './data/activitySources'
import {
  formatMoney,
  getCurrentMonthKey,
  getMonthLabel,
  getPreviousMonthKey,
  parseMoneyToCents,
  summarizeBudget,
} from './domain/budget'
import { getChaseChargeTotalCents } from './domain/chaseCharges'
import {
  createInitialBudgetData,
  exportBudgetBackup,
  importBudgetBackup,
  loadBudgetData,
  saveBudgetData,
} from './services/localBudgetStore'
import { loadHouseholdBudgetData, saveHouseholdBudgetData } from './services/firebaseBudgetStore'
import './App.css'
import './dark-theme.css'

const navigation = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Activity' },
  { id: 'budgets', label: 'Budgets' },
  { id: 'settings', label: 'Settings' },
]
const EMPTY_BUDGETS = Object.freeze({})
const EMPTY_ACTIVITIES = Object.freeze([])

function NavigationIcon({ id }) {
  const icons = {
    overview: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </>
    ),
    activity: <path d="M3 12h4l2.5-6 4.5 12 2.5-6H21" />,
    budgets: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M3 9h18M16 14h2" />
      </>
    ),
    settings: (
      <>
        <path d="M4 6h16M4 12h16M4 18h16" />
        <circle cx="8" cy="6" r="2" fill="currentColor" />
        <circle cx="15" cy="12" r="2" fill="currentColor" />
        <circle cx="10" cy="18" r="2" fill="currentColor" />
      </>
    ),
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[id]}
    </svg>
  )
}

function CashFlowIcon({ id }) {
  const icons = {
    income: <path d="M6 6 18 18m0 0h-6m6 0v-6" />,
    credits: (
      <>
        <path d="m9 15-5-5 5-5" />
        <path d="M4 10h8a7 7 0 0 1 7 7v1" />
      </>
    ),
    savings: <path d="m12 3.5 8.5 8.5-8.5 8.5L3.5 12z" />,
    expenses: <path d="M6 18 18 6m0 0h-6m6 0v6" />,
  }

  return (
    <svg
      data-icon={id}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[id]}
    </svg>
  )
}

function createId() {
  return globalThis.crypto?.randomUUID?.() ??
    `activity-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function downloadFile(filename, contents, type) {
  const blob = new Blob([contents], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function omitActualOnlyBudgetEntries(budgetValues, categoryById) {
  return Object.fromEntries(
    Object.entries(budgetValues).filter(
      ([categoryId]) => !categoryById[categoryId]?.isActualOnly,
    ),
  )
}

export function App({
  initialData = null,
  shared = false,
  householdId = '',
  householdName = 'Household',
  userEmail = '',
  canCreateInvite = false,
  invite = null,
  inviteError = '',
  isCreatingInvite = false,
  onCreateInvite = () => {},
  onClearInvite = () => {},
  onSignOut = () => {},
}) {
  const [initialBudgetState] = useState(() => {
    if (shared) return { data: initialData, error: '' }
    const month = getCurrentMonthKey()
    try {
      return { data: loadBudgetData(month), error: '' }
    } catch (loadError) {
      return {
        data: createInitialBudgetData(month),
        error: loadError.message,
      }
    }
  })
  const [data, setData] = useState(initialBudgetState.data)
  const dataRef = useRef(initialBudgetState.data)
  const pendingSavesRef = useRef(0)
  const saveQueueRef = useRef(Promise.resolve())
  const [isSaving, setIsSaving] = useState(false)
  const [activePage, setActivePage] = useState('overview')
  const [editingActivity, setEditingActivity] = useState(null)
  const [showActivityForm, setShowActivityForm] = useState(false)
  const [editingCategory, setEditingCategory] = useState(null)
  const [categoryFormGroupId, setCategoryFormGroupId] = useState(null)
  const [budgetFormRevision, setBudgetFormRevision] = useState(0)
  const [error, setError] = useState(initialBudgetState.error)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!shared || !initialData) return
    const nextData = {
      ...initialData,
      month: dataRef.current?.month ?? initialData.month,
    }
    dataRef.current = nextData
    setData(nextData)
  }, [initialData, shared])

  const month = data?.month ?? getCurrentMonthKey()
  const budgets =
    data?.budgetsByMonth?.[month] ?? data?.budgetTemplate ?? EMPTY_BUDGETS
  const activities = data?.activities ?? EMPTY_ACTIVITIES
  const groups = useMemo(
    () => buildCategoryGroups(
      data?.customCategories ?? [],
      data?.categoryNameOverrides ?? {},
    ),
    [data?.customCategories, data?.categoryNameOverrides],
  )
  const categories = useMemo(
    () => groups.flatMap((group) => group.categories),
    [groups],
  )
  const categoryById = useMemo(
    () => Object.fromEntries(categories.map((category) => [category.id, category])),
    [categories],
  )

  const monthActivities = useMemo(
    () => activities.filter((activity) => activity.date?.slice(0, 7) === month),
    [activities, month],
  )

  const summary = useMemo(
    () => summarizeBudget({ groups, budgets, activities: monthActivities }),
    [groups, budgets, monthActivities],
  )
  const chaseTotalCents = useMemo(
    () => getChaseChargeTotalCents({
      groups,
      activities: monthActivities,
      excludedActivityIds: data?.chaseResetActivityIdsByMonth?.[month] ?? [],
    }),
    [groups, monthActivities, data?.chaseResetActivityIdsByMonth, month],
  )
  const hasChaseResetCheckpoint =
    (data?.chaseResetActivityIdsByMonth?.[month]?.length ?? 0) > 0

  function persist(nextData) {
    if (shared) {
      const previousData = dataRef.current
      dataRef.current = nextData
      setData(nextData)
      setError('')
      setNotice('')
      pendingSavesRef.current += 1
      setIsSaving(true)

      const saveOperation = saveQueueRef.current.then(() =>
        saveHouseholdBudgetData(householdId, previousData, nextData),
      )
      saveQueueRef.current = saveOperation.catch(() => undefined)
      saveOperation.then(
        () => {
          pendingSavesRef.current -= 1
          if (pendingSavesRef.current === 0) setIsSaving(false)
        },
        async (saveError) => {
          pendingSavesRef.current -= 1
          if (pendingSavesRef.current === 0) setIsSaving(false)
          setNotice('')
          try {
            const refreshed = await loadHouseholdBudgetData(householdId)
            const currentMonth = dataRef.current?.month ?? refreshed.month
            const latestData = { ...refreshed, month: currentMonth }
            dataRef.current = latestData
            setData(latestData)
            setError(`Changes could not be saved to the shared budget: ${saveError.message}`)
          } catch (refreshError) {
            setError(
              `Changes could not be saved: ${saveError.message}. The latest shared data could not be reloaded: ${refreshError.message}`,
            )
          }
        },
      )
      return true
    }

    try {
      saveBudgetData(nextData)
      dataRef.current = nextData
      setData(nextData)
      setError('')
      return true
    } catch (saveError) {
      setError(saveError.message)
      return false
    }
  }

  function changeMonth(nextMonth) {
    if (!/^\d{4}-\d{2}$/.test(nextMonth)) return
    persist({ ...data, month: nextMonth })
    setNotice('')
  }

  function saveActivity(formValues) {
    const amountCents = parseMoneyToCents(formValues.amount)
    const category = categoryById[formValues.categoryId]
    if (!formValues.description.trim()) {
      setError('Enter a description for this activity.')
      return false
    }
    if (amountCents === null || amountCents <= 0) {
      setError('Enter an amount greater than zero with no more than two decimal places.')
      return false
    }
    if (!category || !formValues.date) {
      setError('Choose a category and date.')
      return false
    }
    if (!activitySources.some((source) => source.id === formValues.source)) {
      setError('Choose a source for this activity.')
      return false
    }

    const activity = {
      id: editingActivity?.id ?? createId(),
      description: formValues.description.trim(),
      amountCents,
      categoryId: category.id,
      date: formValues.date,
      source: formValues.source,
      note: formValues.note.trim(),
    }
    const nextActivities = editingActivity
      ? activities.map((item) => item.id === activity.id ? activity : item)
      : [...activities, activity]

    if (!persist({ ...data, activities: nextActivities })) return false
    setEditingActivity(null)
    setShowActivityForm(false)
    setNotice(editingActivity ? 'Activity updated.' : 'Activity added.')
    return true
  }

  async function saveChaseResetCheckpoint(activityIds, successMessage, errorAction) {
    const previousData = dataRef.current
    const selectedMonth = previousData?.month ?? month
    const chaseResetActivityIdsByMonth = {
      ...(previousData.chaseResetActivityIdsByMonth ?? {}),
    }
    if (activityIds.length) {
      chaseResetActivityIdsByMonth[selectedMonth] = activityIds
    } else {
      delete chaseResetActivityIdsByMonth[selectedMonth]
    }
    const nextData = {
      ...previousData,
      chaseResetActivityIdsByMonth,
    }

    setError('')
    setNotice('')
    dataRef.current = nextData
    setData(nextData)

    if (!shared) {
      try {
        saveBudgetData(nextData)
        setNotice(successMessage(selectedMonth))
      } catch (saveError) {
        dataRef.current = previousData
        setData(previousData)
        setError(saveError.message)
      }
      return
    }

    pendingSavesRef.current += 1
    setIsSaving(true)
    const saveOperation = saveQueueRef.current.then(() =>
      saveHouseholdBudgetData(householdId, previousData, nextData),
    )
    saveQueueRef.current = saveOperation.catch(() => undefined)
    try {
      await saveOperation
      setNotice(successMessage(selectedMonth))
    } catch (saveError) {
      setNotice('')
      try {
        const refreshed = await loadHouseholdBudgetData(householdId)
        const latestData = { ...refreshed, month: selectedMonth }
        dataRef.current = latestData
        setData(latestData)
        setError(`Chase charges could not be ${errorAction}: ${saveError.message}`)
      } catch (refreshError) {
        setError(
          `Chase charges could not be ${errorAction}: ${saveError.message}. Latest shared data could not be reloaded: ${refreshError.message}`,
        )
      }
    } finally {
      pendingSavesRef.current -= 1
      if (pendingSavesRef.current === 0) setIsSaving(false)
    }
  }

  async function resetChaseTotal() {
    if (!window.confirm(
      `Reset the Chase running total for ${getMonthLabel(month)}? Existing activities will stay in your budget history and will no longer count toward the Chase total. Newly added Chase charges will count.`,
    )) {
      return
    }

    const selectedMonth = dataRef.current?.month ?? month
    const activityIds = (dataRef.current?.activities ?? [])
      .filter((activity) => activity.date?.slice(0, 7) === selectedMonth)
      .map((activity) => activity.id)
    await saveChaseResetCheckpoint(
      activityIds,
      (savedMonth) => `Chase running total reset for ${getMonthLabel(savedMonth)}.`,
      'reset',
    )
  }

  async function includePriorChaseCharges() {
    if (!window.confirm(
      `Include all previously recorded Chase charges for ${getMonthLabel(month)} again? This removes the current reset point but keeps all activity history.`,
    )) {
      return
    }

    await saveChaseResetCheckpoint(
      [],
      (savedMonth) => `Previously recorded Chase charges are included for ${getMonthLabel(savedMonth)}.`,
      'restored',
    )
  }

  function deleteActivity(activity) {
    if (!window.confirm(`Delete “${activity.description}”? This cannot be undone.`)) {
      return
    }
    if (persist({
      ...data,
      activities: activities.filter((item) => item.id !== activity.id),
    })) {
      setNotice('Activity deleted.')
    }
  }

  function saveBudgets(event) {
    event.preventDefault()
    const nextMonthBudgets = {}
    const formData = new FormData(event.currentTarget)

    for (const category of categories) {
      if (category.type === 'allocation' || category.isActualOnly) continue
      const cents = parseMoneyToCents(formData.get(category.id))
      if (cents === null || cents < 0) {
        setError(`Enter a valid non-negative budget for ${category.name}.`)
        return
      }
      nextMonthBudgets[category.id] = cents
    }

    const nextData = {
      ...data,
      budgetTemplate: nextMonthBudgets,
      budgetsByMonth: {
        ...data.budgetsByMonth,
        [month]: nextMonthBudgets,
      },
    }
    if (persist(nextData)) setNotice('Monthly budgets saved.')
  }

  function copyPreviousMonthBudget() {
    const previousMonth = getPreviousMonthKey(month)
    const previousMonthBudgets = omitActualOnlyBudgetEntries(
      data.budgetsByMonth[previousMonth] ?? data.budgetTemplate ?? EMPTY_BUDGETS,
      categoryById,
    )
    if (!Object.keys(previousMonthBudgets).length) {
      setError(`There is no saved budget plan for ${getMonthLabel(previousMonth)} to copy.`)
      return
    }

    if (
      data.budgetsByMonth[month] &&
      !window.confirm(
        `Replace ${getMonthLabel(month)}'s plan with ${getMonthLabel(previousMonth)}'s plan?`,
      )
    ) {
      return
    }

    if (persist({
      ...data,
      budgetsByMonth: {
        ...data.budgetsByMonth,
        [month]: { ...previousMonthBudgets },
      },
    })) {
      setBudgetFormRevision((revision) => revision + 1)
      setNotice(
        `Copied ${getMonthLabel(previousMonth)}'s plan to ${getMonthLabel(month)}.`,
      )
    }
  }

  function openCategoryForm(groupId, category = null) {
    setCategoryFormGroupId(groupId)
    setEditingCategory(category)
    setError('')
  }

  function saveCategory({ name }) {
    const trimmedName = name.trim()
    const group = groups.find((item) => item.id === categoryFormGroupId)
    if (!trimmedName || trimmedName.length > 60) {
      setError('Enter a category name between 1 and 60 characters.')
      return false
    }
    if (!group || group.type === 'allocation') {
      setError('Choose a group that supports custom categories.')
      return false
    }
    if (
      group.categories.some((category) =>
        category.id !== editingCategory?.id &&
        category.name.trim().toLowerCase() === trimmedName.toLowerCase(),
      )
    ) {
      setError(`A category named “${trimmedName}” already exists in ${group.name}.`)
      return false
    }

    let nextData
    if (editingCategory) {
      const customCategory = data.customCategories.some(
        (category) => category.id === editingCategory.id,
      )
      nextData = customCategory
        ? {
            ...data,
            customCategories: data.customCategories.map((category) =>
              category.id === editingCategory.id
                ? { ...category, name: trimmedName }
                : category,
            ),
          }
        : {
            ...data,
            categoryNameOverrides: {
              ...data.categoryNameOverrides,
              [editingCategory.id]: trimmedName,
            },
          }
    } else {
      nextData = {
        ...data,
        customCategories: [
          ...data.customCategories,
          {
            id: `custom-category-${createId()}`,
            groupId: group.id,
            name: trimmedName,
            type: group.type,
          },
        ],
      }
    }

    if (!persist(nextData)) return false
    setEditingCategory(null)
    setCategoryFormGroupId(null)
    setNotice(editingCategory ? 'Category updated.' : 'Category added.')
    return true
  }

  async function restoreBackupFile(event) {
    const file = event.target.files?.[0]
    if (!file) return

    try {
      const restored = importBudgetBackup(await file.text())
      const prompt = shared
        ? 'Replace the shared household budget and activity with the selected backup? This affects both members.'
        : 'Replace this browser’s budget and activity with the selected backup?'
      if (!window.confirm(prompt)) {
        return
      }
      if (persist(restored)) {
        setNotice(shared ? 'Shared budget backup restored.' : 'Budget backup restored in this browser.')
      }
    } catch (restoreError) {
      setError(restoreError.message)
    } finally {
      event.target.value = ''
    }
  }

  function clearSelectedMonthActivity() {
    const activityCount = monthActivities.length
    if (activityCount === 0) return

    const monthLabel = getMonthLabel(month)
    const entryLabel = activityCount === 1 ? 'entry' : 'entries'
    const prompt = `Delete ${activityCount} activity ${entryLabel} for ${monthLabel}? This removes income, expenses, and savings for this month only. The monthly plan and other months' activity will remain. This cannot be undone.`
    if (!window.confirm(prompt)) return

    const nextActivities = activities.filter(
      (activity) => activity.date?.slice(0, 7) !== month,
    )
    if (persist({ ...data, activities: nextActivities })) {
      setNotice(
        `Cleared ${activityCount} activity ${entryLabel} for ${monthLabel}. The monthly plan and other months were kept.`,
      )
    }
  }

  if (!data) {
    return <main className="loading-screen" aria-live="polite">Loading your budget…</main>
  }

  const sortedActivities = [...monthActivities].sort((a, b) =>
    b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
  )

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" onClick={() => setActivePage('overview')}>
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32">
              <path d="M5 13.5 16 5l11 8.5v13H5z" />
              <path d="M12 26.5v-8h8v8M10 13h12" />
            </svg>
          </span>
          <span>
            <strong>The Andersons</strong>
            <small>HOUSEHOLD BUDGET</small>
          </span>
        </a>

        <div className="sidebar-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <button
              className={`nav-item ${activePage === item.id ? 'active' : ''}`}
              key={item.id}
              onClick={() => {
                setActivePage(item.id)
                setNotice('')
              }}
              aria-current={activePage === item.id ? 'page' : undefined}
            >
              <span className="nav-icon" aria-hidden="true">
                <NavigationIcon id={item.id} />
              </span>
              <span className="nav-label">{item.label}</span>
              {item.id === 'activity' && monthActivities.length > 0 && (
                <span className="nav-count">{monthActivities.length}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          {!shared && (
            <div className="local-card">
              <span className="local-indicator" />
              <div>
                <strong>On this device</strong>
                <p>Syncing arrives in Phase 2</p>
              </div>
            </div>
          )}
          {!shared && (
            <p className="sidebar-footnote">Saved only in this browser’s storage.</p>
          )}
        </div>
      </aside>

      <main className="main-pane">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>{shared ? householdName : 'Household'}</span>
            <span aria-hidden="true">/</span>
            <strong>{navigation.find((item) => item.id === activePage)?.label}</strong>
          </div>
          <div className="topbar-actions">
            <label className="month-picker">
              <span className="sr-only">Budget month</span>
              <input
                type="month"
                value={month}
                onChange={(event) => changeMonth(event.target.value)}
              />
            </label>
            {activePage !== 'activity' && (
              <button
                className="button button-primary top-add"
                onClick={() => {
                  setEditingActivity(null)
                  setShowActivityForm(true)
                  setError('')
                }}
              >
                <span className="add-activity-icon" aria-hidden="true" />
                <span>Add activity</span>
              </button>
            )}
          </div>
        </header>

        <div className="page-content">
          {!shared && (
            <div className="phase-banner" role="status">
              <span className="phase-badge">PHASE 1</span>
              <span>This browser only. Live sharing between devices is planned for Phase 2.</span>
            </div>
          )}

          {(error || notice) && !categoryFormGroupId && !showActivityForm && (
            <div className={`message ${error ? 'message-error' : 'message-success'}`} role={error ? 'alert' : 'status'}>
              <span>{error || notice}</span>
              <button
                className="message-dismiss"
                aria-label="Dismiss message"
                onClick={() => {
                  setError('')
                  setNotice('')
                }}
              >
                ×
              </button>
            </div>
          )}

          {activePage === 'overview' && (
            <OverviewPage
              month={month}
              summary={summary}
              groups={summary.byGroup}
              categoryById={categoryById}
              activities={sortedActivities}
              onOpenBudgets={() => setActivePage('budgets')}
              onOpenActivity={(activity) => {
                setEditingActivity(activity)
                setShowActivityForm(true)
              }}
              onDeleteActivity={deleteActivity}
            />
          )}

          {activePage === 'activity' && (
            <ActivityPage
              month={month}
              activities={sortedActivities}
              groups={groups}
              categoryById={categoryById}
              chaseTotalCents={chaseTotalCents}
              hasChaseResetCheckpoint={hasChaseResetCheckpoint}
              isSaving={isSaving}
              onResetChaseTotal={resetChaseTotal}
              onIncludePriorChaseCharges={includePriorChaseCharges}
              onEdit={(activity) => {
                setEditingActivity(activity)
                setShowActivityForm(true)
                setError('')
              }}
              onDelete={deleteActivity}
              onAdd={() => {
                setEditingActivity(null)
                setShowActivityForm(true)
              }}
            />
          )}

          {activePage === 'budgets' && (
            <BudgetsPage
              month={month}
              shared={shared}
              groups={summary.byGroup}
              summary={summary}
              budgetFormRevision={budgetFormRevision}
              onSave={saveBudgets}
              onCopyPrevious={copyPreviousMonthBudget}
              onAddCategory={(groupId) => openCategoryForm(groupId)}
              onEditCategory={(category) => openCategoryForm(category.groupId, category)}
            />
          )}

          {activePage === 'settings' && (
            <SettingsPage
              month={month}
              monthActivityCount={monthActivities.length}
              isSaving={isSaving}
              shared={shared}
              householdName={householdName}
              userEmail={userEmail}
              canCreateInvite={canCreateInvite}
              invite={invite}
              inviteError={inviteError}
              isCreatingInvite={isCreatingInvite}
              onCreateInvite={onCreateInvite}
              onClearInvite={onClearInvite}
              onSignOut={onSignOut}
              onRestoreBackup={restoreBackupFile}
              onExportBackup={() =>
                downloadFile(
                  'household-budget-backup.json',
                  exportBudgetBackup(data),
                  'application/json',
                )
              }
              onClearMonthActivity={clearSelectedMonthActivity}
            />
          )}
        </div>
      </main>

      {showActivityForm && (
        <ActivityForm
          activity={editingActivity}
          groups={groups}
          error={error}
          onClose={() => {
            setShowActivityForm(false)
            setEditingActivity(null)
            setError('')
          }}
          onSubmit={saveActivity}
        />
      )}

      {categoryFormGroupId && (
        <CategoryForm
          category={editingCategory}
          group={groups.find((item) => item.id === categoryFormGroupId)}
          error={error}
          onClose={() => {
            setCategoryFormGroupId(null)
            setEditingCategory(null)
            setError('')
          }}
          onSubmit={saveCategory}
        />
      )}

      <nav className="mobile-nav" aria-label="Main navigation">
        {navigation.map((item) => (
          <button
            className={activePage === item.id ? 'active' : ''}
            key={item.id}
            onClick={() => setActivePage(item.id)}
            aria-current={activePage === item.id ? 'page' : undefined}
          >
            <span className="nav-icon" aria-hidden="true">
              <NavigationIcon id={item.id} />
            </span>
            <span className="nav-label">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action}
    </div>
  )
}

function BudgetReviewSummary({ groups }) {
  const categories = groups.flatMap((group) => group.categories)
  const overBudgetCount = categories.filter((category) => category.isOverBudget).length
  const missingRequiredCount = categories.filter(
    (category) => category.isMissingRequiredEntry,
  ).length
  const funMoneyGroup = groups.find((group) => group.id === 'fun-money')
  const incompleteFunMoneyCount = funMoneyGroup
    ? funMoneyGroup.categories.filter(
      (category) => category.plannedCents > 0 && category.actualCents < category.plannedCents,
    ).length
    : 0
  const incompleteEntryCount = missingRequiredCount + incompleteFunMoneyCount

  if (overBudgetCount === 0 && incompleteEntryCount === 0) return null

  return (
    <aside className="budget-review-summary" aria-label="Budget review" role="status">
      {overBudgetCount > 0 && (
        <span className="budget-review-item budget-review-over">
          {overBudgetCount} {overBudgetCount === 1 ? 'category' : 'categories'} over plan
        </span>
      )}
      {incompleteEntryCount > 0 && (
        <span className="budget-review-item budget-review-required">
          {incompleteEntryCount} {incompleteEntryCount === 1 ? 'entry' : 'entries'} not fully recorded
        </span>
      )}
    </aside>
  )
}

function OverviewPage({
  month,
  summary,
  groups,
  categoryById,
  activities,
  onOpenBudgets,
  onOpenActivity,
  onDeleteActivity,
}) {
  const hasBudgets = summary.byGroup.some((group) => group.plannedCents !== 0)
  const expenseProgress = summary.plannedExpensesCents > 0
    ? Math.min(100, Math.round(summary.actualExpensesCents / summary.plannedExpensesCents * 100))
    : 0
  const funMoneyGroup = summary.byGroup.find((group) => group.id === 'fun-money')
  const actualBudgetedIncomeCents = summary.actualIncomeCents - summary.actualCreditsCents

  return (
    <>
      <PageHeading
        eyebrow={getMonthLabel(month).toUpperCase()}
        title="Your money, in view."
        description="A clear picture of what came in, where it went, and what’s left."
        action={
          <button className="button button-secondary desktop-budget-button" onClick={onOpenBudgets}>
            Edit monthly plan
          </button>
        }
      />

      <BudgetReviewSummary groups={groups} />

      {!hasBudgets && (
        <div className="setup-callout">
          <div>
            <strong>Start with your monthly plan</strong>
            <p>Import the budget sheet as a CSV or add planned amounts in Budgets.</p>
          </div>
          <button className="button button-primary" onClick={onOpenBudgets}>Set up budgets</button>
        </div>
      )}

      <section
        className="panel cashflow-summary"
        aria-labelledby="cashflow-summary-heading"
      >
        <div className="cashflow-summary-heading">
          <div>
            <p className="eyebrow">CASH FLOW</p>
            <h2 id="cashflow-summary-heading">Monthly cash flow</h2>
          </div>
          <p>Planned income and savings, adjusted for credits and recorded expenses.</p>
        </div>
        <div className="cashflow-summary-grid">
          <div className="cashflow-summary-item cashflow-summary-income">
            <div className="cashflow-summary-item-heading">
              <span>Budgeted Monthly Income</span>
              <span className="cashflow-summary-icon" aria-hidden="true">
                <CashFlowIcon id="income" />
              </span>
            </div>
            <strong>{formatMoney(summary.plannedIncomeCents)}</strong>
            <small className="cashflow-summary-detail">
              Actual {formatMoney(actualBudgetedIncomeCents)} received
            </small>
          </div>
          <div className="cashflow-summary-item cashflow-summary-credits">
            <div className="cashflow-summary-item-heading">
              <span>Credits</span>
              <span className="cashflow-summary-icon" aria-hidden="true">
                <CashFlowIcon id="credits" />
              </span>
            </div>
            <strong>{formatMoney(summary.actualCreditsCents)}</strong>
            <small className="cashflow-summary-detail">Actual only</small>
          </div>
          <div className="cashflow-summary-item cashflow-summary-savings">
            <div className="cashflow-summary-item-heading">
              <span>Budgeted Savings</span>
              <span className="cashflow-summary-icon" aria-hidden="true">
                <CashFlowIcon id="savings" />
              </span>
            </div>
            <strong>{formatMoney(summary.plannedSavingsCents)}</strong>
            <small className="cashflow-summary-detail">
              Actual {formatMoney(summary.actualSavingsCents)} saved
            </small>
          </div>
          <div className="cashflow-summary-item cashflow-summary-expenses">
            <div className="cashflow-summary-item-heading">
              <span>Actual Expenses + Debt</span>
              <span className="cashflow-summary-icon" aria-hidden="true">
                <CashFlowIcon id="expenses" />
              </span>
            </div>
            <strong>{formatMoney(summary.actualExpensesCents)}</strong>
            <small className="cashflow-summary-detail">
              of {formatMoney(summary.plannedExpensesCents)} planned
            </small>
          </div>
        </div>
        <div className="cashflow-summary-total">
          <span>Cash flow remaining</span>
          <strong className={summary.cashFlowRemainingCents < 0 ? 'is-negative' : 'is-positive'}>
            {formatMoney(summary.cashFlowRemainingCents)}
          </strong>
        </div>
      </section>

      <section className="overview-lower">
        <article className="panel budget-overview-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">YOUR PLAN</p>
              <h2>Budget by category</h2>
            </div>
            <button className="text-button" onClick={onOpenBudgets}>View all <span aria-hidden="true">→</span></button>
          </div>
          <div className="overall-progress">
            <div className="progress-copy">
              <span>Spending progress</span>
              <strong>{expenseProgress}%</strong>
            </div>
            <div className={`progress-track${summary.actualExpensesCents > summary.plannedExpensesCents ? ' over-budget-track' : ''}`} role="progressbar" aria-label="Spending progress" aria-valuenow={expenseProgress} aria-valuemin="0" aria-valuemax="100">
              <span style={{ width: `${expenseProgress}%` }} />
            </div>
          </div>
          <div className="group-summary-list">
            {groups.filter((group) => group.type !== 'allocation').map((group) => {
              const progress = group.plannedCents > 0
                ? Math.min(100, Math.round(group.actualCents / group.plannedCents * 100))
                : 0
              return (
                <details
                  className={`group-summary${group.isOverBudget ? ' over-budget' : ''}${group.hasMissingRequiredEntry ? ' required-entry-missing' : ''}`}
                  key={group.id}
                >
                  <summary>
                    <span className={`group-dot dot-${group.type}`} />
                    <span className="group-summary-name">{group.name}</span>
                    <span className="group-summary-amount">
                      {formatMoney(group.actualCents)}{' '}
                      <small>
                        of {formatMoney(group.plannedCents)}
                        {group.isOverBudget && (
                          <span className="over-budget-inline"> · Over plan</span>
                        )}
                        {group.hasMissingRequiredEntry && (
                          <span className="required-entry-inline"> · Missing</span>
                        )}
                      </small>
                    </span>
                    <span className="group-progress-mini" aria-hidden="true"><span style={{ width: `${progress}%` }} /></span>
                    <span className="group-chevron" aria-hidden="true" />
                  </summary>
                  <div className="group-detail-list">
                    {group.categories.map((category) => (
                      <div
                        className={`group-detail-row${category.isOverBudget ? ' over-budget' : ''}${category.isMissingRequiredEntry ? ' missing-required-row' : ''}`}
                        key={category.id}
                      >
                        <span>{category.name}</span>
                        <span className={category.isOverBudget ? 'over-budget-amount' : ''}>
                          {formatMoney(category.actualCents)}{' '}
                          <small>
                            {category.isActualOnly
                              ? 'actual only'
                              : `/ ${formatMoney(category.plannedCents)}`}
                          </small>
                          {category.isMissingRequiredEntry && (
                            <small className="required-entry-status">Not fully funded</small>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              )
            })}
          </div>
        </article>

        <article className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">RECENT</p>
              <h2>Latest activity</h2>
            </div>
          </div>
          {activities.length ? (
            <ActivityList
              activities={activities.slice(0, 10)}
              categoryById={categoryById}
              groups={groups}
              onEdit={onOpenActivity}
              onDelete={onDeleteActivity}
              compact
            />
          ) : (
            <EmptyState
              title="Nothing here yet"
              description="Add your first income or expense to start seeing the month take shape."
            />
          )}
        </article>
      </section>

      <section className="panel fun-money-checkin" aria-label="Fun money activity check-in">
        <div className="fun-money-checkin-heading">
          <div>
            <p className="eyebrow">FUN MONEY</p>
            <h2>Activity check-in</h2>
          </div>
          <p>Recorded spending compared with each person's allocation.</p>
        </div>
        <div className="fun-money-checkin-grid">
          {funMoneyGroup.categories.map((category) => {
            const hasPositiveAllocation = category.plannedCents > 0
            const recordedCents = Math.max(0, category.actualCents)
            const status = !hasPositiveAllocation
              ? 'inactive'
              : recordedCents <= 0
                ? 'pending'
                : recordedCents < category.plannedCents
                  ? 'partial'
                  : 'recorded'
            const statusLabel = {
              inactive: 'No allocation',
              pending: 'Not recorded',
              partial: 'Partially recorded',
              recorded: 'Recorded',
            }[status]
            const detail = hasPositiveAllocation
              ? `${formatMoney(recordedCents)} of ${formatMoney(category.plannedCents)} recorded`
              : 'No positive allocation this month'

            return (
              <article className={`fun-money-person-card is-${status}`} key={category.id}>
                <div className="fun-money-person-heading">
                  <strong>{category.name.replace(/ Fun Money$/, '')}</strong>
                  <span className={`fun-money-status-label is-${status}`}>{statusLabel}</span>
                </div>
                <div className="fun-money-person-detail">
                  <strong className={`fun-money-allocation is-${status}`}>
                    {formatMoney(category.plannedCents)}
                  </strong>
                  <span>{detail}</span>
                </div>
              </article>
            )
          })}
        </div>
      </section>

    </>
  )
}

function EmptyState({ title, description, action }) {
  return (
    <div className="empty-state">
      <span className="empty-mark" aria-hidden="true">+</span>
      <strong>{title}</strong>
      <p>{description}</p>
      {action}
    </div>
  )
}

function ActivityList({
  activities,
  categoryById,
  groups,
  onEdit,
  onDelete,
  compact = false,
}) {
  const [openMenuActivityId, setOpenMenuActivityId] = useState(null)

  return (
    <div className={`activity-list ${compact ? 'activity-list-compact' : ''}`}>
      {activities.map((activity) => {
        const category = categoryById[activity.categoryId]
        const group = groups.find((item) => item.id === category?.groupId)
        const sign = category?.type === 'income' ? '+' : '−'
        const iconId = category?.isActualOnly
          ? 'credits'
          : category?.type === 'income'
            ? 'income'
            : category?.type === 'savings'
              ? 'savings'
              : 'expenses'
        const avatarType = iconId === 'credits' ? 'credits' : category?.type ?? 'expense'
        return (
          <article className="activity-row" key={activity.id}>
            <div className={`activity-avatar avatar-${avatarType}`} aria-hidden="true">
              <CashFlowIcon id={iconId} />
            </div>
            <div className="activity-main">
              <strong>{activity.description}</strong>
              <span>
                {category?.name ?? 'Unknown category'}
                {group ? ` · ${group.name}` : ''}
                {` · ${getActivitySourceLabel(activity.source)}`}
              </span>
            </div>
            <time className="activity-date" dateTime={activity.date}>{formatActivityDate(activity.date)}</time>
            <strong className={`activity-amount ${category?.type === 'income' ? 'amount-income' : ''}`}>
              {sign}{formatMoney(activity.amountCents)}
            </strong>
            {!compact && (
              <div className="activity-actions">
                <button className="text-button" onClick={() => onEdit(activity)}>Edit</button>
                <button className="text-button danger-text" onClick={() => onDelete(activity)}>Delete</button>
              </div>
            )}
            {compact && (onEdit || onDelete) && (
              <div
                className="activity-row-menu"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) {
                    setOpenMenuActivityId(null)
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setOpenMenuActivityId(null)
                    event.currentTarget.querySelector('.activity-row-menu-trigger')?.focus()
                  }
                }}
              >
                <button
                  className="activity-row-menu-trigger"
                  type="button"
                  aria-label={`More actions for ${activity.description}`}
                  aria-expanded={openMenuActivityId === activity.id}
                  aria-controls={openMenuActivityId === activity.id
                    ? `activity-row-menu-${activity.id}`
                    : undefined}
                  onClick={() => setOpenMenuActivityId(
                    openMenuActivityId === activity.id ? null : activity.id,
                  )}
                >
                  <span aria-hidden="true">···</span>
                </button>
                {openMenuActivityId === activity.id && (
                  <div
                    className="activity-row-menu-options"
                    id={`activity-row-menu-${activity.id}`}
                  >
                    {onEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuActivityId(null)
                          onEdit(activity)
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {onDelete && (
                      <button
                        className="danger-text"
                        type="button"
                        onClick={() => {
                          setOpenMenuActivityId(null)
                          onDelete(activity)
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}

function formatActivityDate(date) {
  const value = new Date(`${date}T12:00:00`)
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(value)
}

function ActivityPage({
  month,
  activities,
  groups,
  categoryById,
  chaseTotalCents,
  hasChaseResetCheckpoint,
  isSaving,
  onResetChaseTotal,
  onIncludePriorChaseCharges,
  onEdit,
  onDelete,
  onAdd,
}) {
  const [query, setQuery] = useState('')
  const filtered = activities.filter((activity) => {
    const category = categoryById[activity.categoryId]
    const searchText = `${activity.description} ${category?.name ?? ''} ${activity.note ?? ''}`.toLowerCase()
    return searchText.includes(query.toLowerCase())
  })

  return (
    <>
      <PageHeading
        eyebrow={getMonthLabel(month).toUpperCase()}
        title="Activity"
        description="Income, expenses, savings, and fun-money activity for this month."
        action={
          <button className="button button-primary button-add-activity" onClick={onAdd}>
            <span className="add-activity-icon" aria-hidden="true" />
            <span>Add activity</span>
          </button>
        }
      />
      <ChaseTotalPanel
        chaseTotalCents={chaseTotalCents}
        hasResetCheckpoint={hasChaseResetCheckpoint}
        isSaving={isSaving}
        onReset={onResetChaseTotal}
        onIncludePriorCharges={onIncludePriorChaseCharges}
      />
      <section className="panel activity-panel">
        <div className="panel-toolbar">
          <div>
            <h2>All activity</h2>
            <span className="muted-copy">{activities.length} {activities.length === 1 ? 'entry' : 'entries'}</span>
          </div>
          <label className="search-field">
            <span aria-hidden="true">⌕</span>
            <span className="sr-only">Search activity</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search activity" />
          </label>
        </div>
        {filtered.length ? (
          <ActivityList
            activities={filtered}
            categoryById={categoryById}
            groups={groups}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ) : (
          <EmptyState
            title={query ? 'No matching activity' : 'No activity this month'}
            description={query ? 'Try another description or category.' : 'When you add an activity, it will appear here.'}
          />
        )}
      </section>
    </>
  )
}

function ChaseTotalPanel({
  chaseTotalCents,
  hasResetCheckpoint,
  isSaving,
  onReset,
  onIncludePriorCharges,
}) {
  return (
    <section className="panel chase-total-panel" aria-label="Chase credit card running total">
      <div className="chase-total-copy">
        <p className="eyebrow">CHASE CREDIT CARD</p>
        <h2>Running charge total</h2>
        <p>
          Chase expenses minus Chase credits since the last reset. Card payments,
          Huntington, and Other activities are excluded.
        </p>
      </div>
      <strong className="chase-total-amount">{formatMoney(chaseTotalCents)}</strong>
      <div className="chase-total-actions">
        <button
          className="button button-secondary"
          type="button"
          disabled={isSaving}
          onClick={onReset}
        >
          {isSaving ? 'Saving…' : 'Reset Chase total'}
        </button>
        {hasResetCheckpoint && (
          <button
            className="button button-secondary"
            type="button"
            disabled={isSaving}
            onClick={onIncludePriorCharges}
          >
            Include prior charges
          </button>
        )}
      </div>
    </section>
  )
}

function BudgetsPage({
  month,
  shared,
  groups,
  summary,
  budgetFormRevision,
  onSave,
  onCopyPrevious,
  onAddCategory,
  onEditCategory,
}) {
  return (
    <>
      <PageHeading
        eyebrow={getMonthLabel(month).toUpperCase()}
        title="Monthly plan"
        description="Set a plan for each category. Copy the previous month to start from that plan; activity is not copied."
        action={
          <div className="page-heading-actions budget-heading-actions">
            <button
              className="button button-secondary"
              onClick={onCopyPrevious}
              title={`Copy ${getMonthLabel(getPreviousMonthKey(month))} plan to ${getMonthLabel(month)}`}
            >
              Copy previous month
            </button>
          </div>
        }
      />
      <div className="budget-topline">
        <div className="cashflow-summary-item cashflow-summary-income">
          <div className="cashflow-summary-item-heading">
            <span>Income planned</span>
            <span className="cashflow-summary-icon" aria-hidden="true">
              <CashFlowIcon id="income" />
            </span>
          </div>
          <strong>{formatMoney(summary.plannedIncomeCents)}</strong>
        </div>
        <div className="cashflow-summary-item cashflow-summary-expenses">
          <div className="cashflow-summary-item-heading">
            <span>Expenses + debt</span>
            <span className="cashflow-summary-icon" aria-hidden="true">
              <CashFlowIcon id="expenses" />
            </span>
          </div>
          <strong>{formatMoney(summary.plannedExpensesCents)}</strong>
        </div>
        <div className="cashflow-summary-item cashflow-summary-savings">
          <div className="cashflow-summary-item-heading">
            <span>Savings planned</span>
            <span className="cashflow-summary-icon" aria-hidden="true">
              <CashFlowIcon id="savings" />
            </span>
          </div>
          <strong>{formatMoney(summary.plannedSavingsCents)}</strong>
        </div>
      </div>
      <form className="budget-groups" key={`${month}-${budgetFormRevision}`} onSubmit={onSave}>
        {groups.map((group) => (
          <section className="panel budget-group-panel" key={group.id}>
            <div
              className={`budget-group-heading${group.isOverBudget ? ' over-budget' : ''}${group.hasMissingRequiredEntry ? ' required-entry-missing' : ''}`}
            >
              <div>
                <span className={`group-dot dot-${group.type}`} />
                <h2>{group.name}</h2>
                {group.isOverBudget && (
                  <span className="over-budget-badge">Over plan</span>
                )}
                {group.hasMissingRequiredEntry && (
                  <span className="required-entry-badge">Missing entries</span>
                )}
              </div>
              <div className="budget-group-controls">
                {group.type !== 'allocation' && (
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => onAddCategory(group.id)}
                  >
                    + Add category
                  </button>
                )}
                <div className="budget-group-totals">
                  <span className={group.isOverBudget ? 'over-budget-amount' : ''}>
                    <span>Actual</span>
                    <strong>{formatMoney(group.actualCents)}</strong>
                  </span>
                  <span>
                    <span>Plan</span>
                    <strong>{formatMoney(group.plannedCents)}</strong>
                  </span>
                </div>
              </div>
            </div>
            <div className="budget-category-grid">
              {group.categories.map((category) => (
                <div
                  className={`budget-category-row${category.isOverBudget ? ' over-budget-row' : ''}${category.isMissingRequiredEntry ? ' missing-required-row' : ''}`}
                  key={category.id}
                >
                  <div className="budget-category-label">
                    <strong>{category.name}</strong>
                    <small className={[
                      category.isOverBudget ? 'over-budget-amount' : '',
                      category.isMissingRequiredEntry ? 'required-entry-status' : '',
                    ].filter(Boolean).join(' ')}>
                      <strong className="budget-category-actual">
                        {formatMoney(category.actualCents)} actual
                      </strong>
                      {category.isOverBudget && (
                        <span className="over-budget-inline"> · Over plan</span>
                      )}
                      {category.isMissingRequiredEntry ? ' · Not fully funded' : ''}
                    </small>
                  </div>
                  {category.type === 'allocation' ? (
                    <span className="derived-amount">{formatMoney(category.plannedCents)} <small>calculated</small></span>
                  ) : category.isActualOnly ? (
                    <span className="derived-amount actual-only-budget">Actual only</span>
                  ) : (
                    <span className="currency-input">
                      <span>$</span>
                      <input
                        aria-label={`${category.name} planned amount`}
                        inputMode="decimal"
                        type="number"
                        min="0"
                        step="0.01"
                        name={category.id}
                        defaultValue={(category.plannedCents / 100).toFixed(2)}
                      />
                    </span>
                  )}
                  {category.type !== 'allocation' && (
                    <button
                      className="text-button category-edit-button"
                      type="button"
                      aria-label={`Rename ${category.name}`}
                      onClick={() => onEditCategory(category)}
                    >
                      Edit
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
        <div className="form-footer sticky-form-footer">
          <span>{shared ? 'Changes sync to the shared household.' : 'Changes are saved only in this browser.'}</span>
          <button className="button button-primary" type="submit">Save monthly plan</button>
        </div>
      </form>
    </>
  )
}

function SettingsPage({
  month,
  monthActivityCount,
  isSaving,
  shared,
  householdName,
  userEmail,
  canCreateInvite,
  invite,
  inviteError,
  isCreatingInvite,
  onCreateInvite,
  onClearInvite,
  onSignOut,
  onRestoreBackup,
  onExportBackup,
  onClearMonthActivity,
}) {
  return (
    <>
      <PageHeading
        eyebrow="PREFERENCES"
        title="Settings"
        description={shared
          ? 'Manage household access and keep a safe copy of your shared data.'
          : 'Keep a safe copy of this browser’s budget data.'}
      />
      <div className="settings-grid">
        {shared && (
          <section className="panel settings-card household-access-card">
            <p className="eyebrow">HOUSEHOLD ACCESS</p>
            <h2>{householdName}</h2>
            <p>Signed in as {userEmail}. Both household members can view and update the same live budget.</p>
            {canCreateInvite ? (
              <>
                <button
                  className="button button-primary"
                  onClick={onCreateInvite}
                  disabled={isCreatingInvite}
                >
                  {isCreatingInvite ? 'Creating code…' : 'Create one-time invite code'}
                </button>
                {invite && (
                  <div className="invite-code-panel" role="status">
                    <p>Share this code privately. It can be used once and expires in 24 hours.</p>
                    <code>{invite.code}</code>
                    <small>Expires {new Date(invite.expiresAt).toLocaleString()}</small>
                    <button className="text-button" onClick={onClearInvite}>Hide code</button>
                  </div>
                )}
              </>
            ) : (
              <p className="privacy-caption">Only the household owner can create an invitation.</p>
            )}
            {inviteError && <p className="auth-error" role="alert">{inviteError}</p>}
            <button className="button button-secondary sign-out-button" onClick={onSignOut}>Sign out</button>
          </section>
        )}

        <section className="panel settings-card">
          <p className="eyebrow">BACKUP & RESTORE</p>
          <h2>Full backup</h2>
          <p>{shared
            ? 'Download a full JSON backup of the shared budget and activity before replacing data or changing projects.'
            : 'Download a full JSON backup before clearing site data or switching browsers. Browser storage is not encrypted, so keep your device profile private.'}</p>
          <div className="settings-actions">
            <button className="button button-secondary" onClick={onExportBackup}>Download full backup</button>
            <label className="button button-secondary file-button">
              Restore full backup
              <input type="file" accept=".json,application/json" onChange={onRestoreBackup} />
            </label>
          </div>
        </section>

        <section className="panel settings-card settings-warning">
          <p className="eyebrow">MONTHLY ACTIVITY</p>
          <h2>Clear activity for {getMonthLabel(month)}</h2>
          <p>{monthActivityCount
            ? `This deletes ${monthActivityCount} income, expense, and savings ${monthActivityCount === 1 ? 'entry' : 'entries'} for this month only. The monthly plan and activity in other months stay unchanged. Download a backup first if you may need these entries later.`
            : `There is no activity to clear for ${getMonthLabel(month)}. Your monthly plan is unchanged.`}</p>
          <button
            className="button button-danger"
            onClick={onClearMonthActivity}
            disabled={monthActivityCount === 0 || isSaving}
          >
            {isSaving
              ? 'Saving changes…'
              : monthActivityCount
                ? `Clear ${monthActivityCount} ${monthActivityCount === 1 ? 'entry' : 'entries'}`
                : 'No activity to clear'}
          </button>
        </section>
      </div>
    </>
  )
}

function CategoryForm({ category, group, error, onClose, onSubmit }) {
  const [name, setName] = useState(category?.name ?? '')

  function submit(event) {
    event.preventDefault()
    onSubmit({ name })
  }

  function handleDialogKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }

    if (event.key !== 'Tab') return
    const focusable = event.currentTarget.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
    )
    const first = focusable[0]
    const last = focusable[focusable.length - 1]

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section
        className="activity-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="category-dialog-title"
        onKeyDown={handleDialogKeyDown}
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">{category ? 'EDIT CATEGORY' : 'NEW CATEGORY'}</p>
            <h2 id="category-dialog-title">
              {category ? 'Rename category' : 'Add budget category'}
            </h2>
          </div>
          <button className="dialog-close" onClick={onClose} aria-label="Close form">×</button>
        </div>
        <form className="activity-form" onSubmit={submit}>
          <label>
            <span>Category name</span>
            <input
              autoFocus
              required
              maxLength="60"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Pet care"
            />
          </label>
          <p className="category-group-note">
            Group: <strong>{group.name}</strong>.{' '}
            {category
              ? 'Existing budgets and activity stay with this category when renamed.'
              : 'This category uses the group’s budget type.'}
          </p>
          {error && <p className="category-form-error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button className="button button-secondary" type="button" onClick={onClose}>Cancel</button>
            <button className="button button-primary" type="submit">
              {category ? 'Save name' : 'Add category'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function ActivityForm({ activity, groups, error, onClose, onSubmit }) {
  const [description, setDescription] = useState(activity?.description ?? '')
  const [amount, setAmount] = useState(
    activity ? (activity.amountCents / 100).toFixed(2) : '',
  )
  const [categoryId, setCategoryId] = useState(
    activity?.categoryId ?? groups.flatMap((group) => group.categories)[0].id,
  )
  const [date, setDate] = useState(activity?.date ?? getTodayDate())
  const [source, setSource] = useState(
    activity?.source && activity.source !== 'unassigned' ? activity.source : '',
  )
  const [note, setNote] = useState(activity?.note ?? '')

  function submit(event) {
    event.preventDefault()
    const saved = onSubmit({ description, amount, categoryId, date, source, note })
    if (saved) {
      setDescription('')
      setAmount('')
    }
  }

  function handleDialogKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }

    if (event.key !== 'Tab') return
    const focusable = event.currentTarget.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
    )
    const first = focusable[0]
    const last = focusable[focusable.length - 1]

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section
        className="activity-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-dialog-title"
        onKeyDown={handleDialogKeyDown}
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">{activity ? 'UPDATE ENTRY' : 'NEW ENTRY'}</p>
            <h2 id="activity-dialog-title">{activity ? 'Edit activity' : 'Add activity'}</h2>
          </div>
          <button className="dialog-close" onClick={onClose} aria-label="Close form">×</button>
        </div>
        <form className="activity-form" onSubmit={submit}>
          {error && <p className="activity-form-error" role="alert">{error}</p>}
          <label>
            <span>Description</span>
            <input
              autoFocus
              required
              maxLength="100"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="e.g. Grocery run"
            />
          </label>
          <div className="form-row">
            <label>
              <span>Amount</span>
              <div className="form-currency-input">
                <span>$</span>
                <input
                  required
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0.00"
                />
              </div>
            </label>
            <label>
              <span>Date</span>
              <input
                required
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
          </div>
          <label>
            <span>Category</span>
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              {groups.map((group) => (
                <optgroup label={group.name} key={group.id}>
                  {group.categories.map((category) => (
                    <option value={category.id} key={category.id}>{category.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            <span>Source</span>
            <select
              value={source}
              onChange={(event) => setSource(event.target.value)}
            >
              <option value="">Choose a source</option>
              {activitySources.map((item) => (
                <option value={item.id} key={item.id}>{item.name}</option>
              ))}
            </select>
            {activity?.source === 'unassigned' && (
              <small>This older activity needs a source before you can save it.</small>
            )}
          </label>
          <label>
            <span>Note <small>(optional)</small></span>
            <textarea
              rows="2"
              maxLength="300"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Add a note"
            />
          </label>
          <div className="dialog-actions">
            <button className="button button-secondary" type="button" onClick={onClose}>Cancel</button>
            <button className="button button-primary" type="submit">{activity ? 'Save changes' : 'Add activity'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

function getTodayDate() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

export default App
