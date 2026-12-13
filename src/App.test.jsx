import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { buildCategoryGroups } from './data/categories'
import { getCurrentMonthKey, getMonthLabel, getPreviousMonthKey } from './domain/budget'
import { createInitialBudgetData, saveBudgetData } from './services/localBudgetStore'

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('budget app phase 1', () => {
  it.each([
    { mortgageCents: 30000, expectedAmount: '$500.00', expectedTone: 'is-positive' },
    { mortgageCents: 90000, expectedAmount: '-$100.00', expectedTone: 'is-negative' },
  ])('shows the running monthly cash flow using actual credits and expenses', ({
    mortgageCents,
    expectedAmount,
    expectedTone,
  }) => {
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.budgetTemplate = {
      'income:marcus-after-tax-income': 100000,
      'income:credits': 40000,
      'home-bills:mortgage': 50000,
      'debt:debt': 10000,
      'savings:joint-savings': 20000,
    }
    data.budgetsByMonth[month] = data.budgetTemplate
    data.activities = [
      {
        id: 'paycheck',
        date: `${month}-01`,
        description: 'Paycheck',
        categoryId: 'income:marcus-after-tax-income',
        amountCents: 80000,
      },
      {
        id: 'credit',
        date: `${month}-02`,
        description: 'Card refund',
        categoryId: 'income:credits',
        amountCents: 5000,
      },
      {
        id: 'mortgage',
        date: `${month}-03`,
        description: 'Mortgage payment',
        categoryId: 'home-bills:mortgage',
        amountCents: mortgageCents,
      },
      {
        id: 'debt-payment',
        date: `${month}-04`,
        description: 'Debt payment',
        categoryId: 'debt:debt',
        amountCents: 5000,
      },
    ]
    saveBudgetData(data)

    render(<App />)

    const cashFlow = screen.getByRole('region', { name: 'Monthly cash flow' })
    const getLine = (label) => {
      const line = [...cashFlow.querySelectorAll('.cashflow-summary-item')]
        .find((item) => item.querySelector('span').textContent.trim().startsWith(label))
      return within(line)
    }
    const planHeading = screen.getByRole('heading', { name: 'Budget by category' })
    expect(
      cashFlow.compareDocumentPosition(planHeading) &
      document.defaultView.Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    const summaryIcons = [...cashFlow.querySelectorAll('.cashflow-summary-icon')]
    expect(
      summaryIcons.map((icon) => icon.querySelector('svg')?.dataset.icon),
    ).toEqual(['income', 'credits', 'savings', 'expenses'])
    expect(
      summaryIcons.map((icon) => icon.querySelector('svg')?.getAttribute('stroke-width')),
    ).toEqual(['1.8', '1.8', '1.8', '1.8'])
    expect(
      summaryIcons.every((icon) => icon.getAttribute('aria-hidden') === 'true'),
    ).toBe(true)
    const getActivityIcon = (description) =>
      screen.getByText(description).closest('.activity-row')
        .querySelector('.activity-avatar svg')?.dataset.icon
    expect(getActivityIcon('Paycheck')).toBe('income')
    expect(getActivityIcon('Card refund')).toBe('credits')
    expect(getActivityIcon('Mortgage payment')).toBe('expenses')
    expect(screen.queryByRole('region', { name: 'Monthly budget summary' }))
      .not.toBeInTheDocument()
    expect(getLine('Budgeted Monthly Income').getByText('$1,000.00'))
      .toBeInTheDocument()
    expect(getLine('Budgeted Monthly Income').getByText('Actual $800.00 received'))
      .toBeInTheDocument()
    expect(getLine('Credits').getByText('$50.00')).toBeInTheDocument()
    expect(getLine('Credits').getByText('Actual only')).toBeInTheDocument()
    expect(getLine('Budgeted Savings').getByText('$200.00')).toBeInTheDocument()
    expect(getLine('Budgeted Savings').getByText('Actual $0.00 saved'))
      .toBeInTheDocument()
    expect(getLine('Actual Expenses + Debt').getByText(
      `$${((mortgageCents + 5000) / 100).toFixed(2)}`,
    )).toBeInTheDocument()
    expect(getLine('Actual Expenses + Debt').getByText('of $600.00 planned'))
      .toBeInTheDocument()
    const result = within(cashFlow).getByText(expectedAmount)
    expect(result.closest('strong')).toHaveClass(expectedTone)
    const helpButton = within(cashFlow).getByRole('button', {
      name: 'How cash flow remaining is calculated',
    })
    expect(within(cashFlow).getByRole('tooltip')).toHaveTextContent(
      'Budgeted monthly income + actual credits − budgeted savings − actual expenses and debt.',
    )
    expect(helpButton).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(helpButton)
    expect(helpButton).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(helpButton)
    expect(helpButton).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(helpButton)
    fireEvent.pointerDown(document.body)
    expect(helpButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows one add activity action on the empty Activity page', async () => {
    const user = userEvent.setup()

    render(<App />)
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Activity' })[0])

    expect(screen.getAllByRole('button', { name: /add.*activity/i })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add activity' }))
    const dialog = screen.getByRole('dialog', { name: 'Add activity' })
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.documentElement.style.overflow).toBe('hidden')
    await user.click(within(dialog).getByRole('button', { name: 'Close form' }))
    expect(document.body.style.overflow).toBe('')
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('hides shared status badges and the cloud-saved message', async () => {
    const user = userEvent.setup()
    const data = createInitialBudgetData(getCurrentMonthKey())

    render(
      <App
        shared
        householdId="test-household"
        initialData={data}
        canCreateInvite
      />,
    )

    expect(document.querySelector('.phase-banner')).not.toBeInTheDocument()
    expect(document.querySelector('.local-card')).not.toBeInTheDocument()
    expect(document.querySelector('.sidebar-footnote')).not.toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])
    expect(screen.getByText('Expenses + Debt planned')).toBeInTheDocument()
    expect(
      screen.queryByText('Changes sync to the shared household.'),
    ).not.toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Settings' })[0])
    const settingsGrid = document.querySelector('.shared-settings-grid')
    const householdCard = settingsGrid.querySelector('.household-access-card')
    expect(householdCard).toBeInTheDocument()
    expect(settingsGrid.querySelector('.backup-restore-card')).toBeInTheDocument()
    expect(householdCard.nextElementSibling).toBe(
      settingsGrid.querySelector('.backup-restore-card'),
    )
    const householdActions = householdCard.querySelector('.household-access-actions')
    expect(householdActions).toHaveClass('settings-actions')
    expect(householdActions).toHaveTextContent('Create one-time invite code')
    expect(householdActions).toHaveTextContent('Sign out')
  })

  it('shows the ten latest activities with their dates in Recent', () => {
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.activities = Array.from({ length: 12 }, (_, index) => {
      const day = index + 1
      return {
        id: `recent-${day}`,
        date: `${month}-${String(day).padStart(2, '0')}`,
        description: `Recent activity ${day}`,
        categoryId: 'home-bills:mortgage',
        amountCents: 12000,
        source: 'other',
        note: '',
      }
    })
    saveBudgetData(data)

    render(<App />)

    const recent = screen.getByRole('heading', { name: 'Latest activity' })
      .closest('.recent-panel')
    expect(recent.querySelectorAll('.activity-row')).toHaveLength(10)
    expect(within(recent).getByText('Recent activity 12')).toBeInTheDocument()
    expect(within(recent).getByText('Recent activity 3')).toBeInTheDocument()
    expect(within(recent).queryByText('Recent activity 2')).not.toBeInTheDocument()
    const latestDate = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
    }).format(new Date(`${month}-12T12:00:00`))
    expect(within(recent).getByText(latestDate)).toBeInTheDocument()
  })

  it('keeps editing available from the Recent activity actions', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.activities.push({
      id: 'recent-groceries',
      date: `${month}-03`,
      description: 'Recent groceries',
      categoryId: 'home-bills:mortgage',
      amountCents: 12000,
      source: 'other',
      note: '',
    })
    saveBudgetData(data)

    render(<App />)
    await user.click(screen.getByRole('button', {
      name: 'More actions for Recent groceries',
    }))
    await user.click(screen.getByRole('button', { name: 'Edit' }))

    expect(screen.getByRole('dialog', { name: 'Edit activity' })).toBeInTheDocument()
  })

  it('deletes a Recent activity after confirmation and preserves it when cancelled', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.activities.push({
      id: 'recent-groceries',
      date: `${month}-03`,
      description: 'Recent groceries',
      categoryId: 'home-bills:mortgage',
      amountCents: 12000,
      source: 'other',
      note: '',
    })
    saveBudgetData(data)
    const confirm = vi.spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)

    render(<App />)
    const actions = screen.getByRole('button', {
      name: 'More actions for Recent groceries',
    })
    await user.click(actions)
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(confirm).toHaveBeenCalledWith(
      'Delete “Recent groceries”? This cannot be undone.',
    )
    expect(screen.getByText('Recent groceries')).toBeInTheDocument()
    expect(
      JSON.parse(window.localStorage.getItem('household-budget-phase1-v1')).activities,
    ).toHaveLength(1)

    await user.click(actions)
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    expect(confirm).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Recent groceries')).not.toBeInTheDocument()
    expect(
      JSON.parse(window.localStorage.getItem('household-budget-phase1-v1')).activities,
    ).toHaveLength(0)
    expect(screen.getByText('Activity deleted.')).toBeInTheDocument()
  })

  it('shows colored income, expense, and savings tiles on the Budgets page', async () => {
    const user = userEvent.setup()

    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])

    const topline = document.querySelector('.budget-topline')
    const tiles = [...topline.children]
    expect(tiles).toHaveLength(3)
    expect(tiles[0]).toHaveClass('cashflow-summary-income')
    expect(tiles[1]).toHaveClass('cashflow-summary-expenses')
    expect(tiles[2]).toHaveClass('cashflow-summary-savings')
    expect(
      [...topline.querySelectorAll('.cashflow-summary-icon')]
        .map((icon) => icon.querySelector('svg')?.dataset.icon),
    ).toEqual(['income', 'expenses', 'savings'])
    expect(within(topline).queryByText('Fun money available each'))
      .not.toBeInTheDocument()
  })

  it('keeps only full backup actions and removes CSV options', async () => {
    const user = userEvent.setup()

    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Settings' })[0])

    const backupSection = screen.getByRole('heading', { name: 'Full backup' })
      .closest('section')
    const actions = backupSection.querySelector('.settings-actions')

    expect(within(actions).getByRole('button', { name: 'Download full backup' })).toBeInTheDocument()
    expect(within(actions).getByLabelText('Restore full backup')).toBeInTheDocument()
    expect(screen.queryByLabelText('Import budget CSV')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /CSV/ })).not.toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])
    expect(screen.queryByRole('button', { name: /CSV/ })).not.toBeInTheDocument()
  })

  it('copies the previous month budget without copying activity or changing the template', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const previousMonth = getPreviousMonthKey(month)
    const data = createInitialBudgetData(month)
    data.budgetTemplate = { 'home-bills:mortgage': 80000 }
    data.budgetsByMonth[previousMonth] = {
      'home-bills:mortgage': 120000,
      'income:credits': 4000,
    }
    data.activities.push({
      id: 'previous-month-entry',
      date: `${previousMonth}-18`,
      description: 'Previous month activity',
      categoryId: 'home-bills:mortgage',
      amountCents: 50000,
    })
    saveBudgetData(data)

    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])
    expect(screen.getByLabelText('Mortgage planned amount')).toHaveValue(800)

    await user.click(screen.getByRole('button', { name: 'Copy previous month' }))

    expect(screen.getByLabelText('Mortgage planned amount')).toHaveValue(1200)
    expect(screen.getByText(/copied .* plan to/i)).toBeInTheDocument()
    const saved = JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
    expect(saved.budgetsByMonth[month]['home-bills:mortgage']).toBe(120000)
    expect(saved.budgetsByMonth[month]).not.toHaveProperty('income:credits')
    expect(saved.budgetTemplate['home-bills:mortgage']).toBe(80000)
    expect(saved.activities).toHaveLength(1)
  })

  it('keeps Credits actual-only when saving a monthly plan', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.budgetTemplate = { 'income:credits': 2500 }
    data.budgetsByMonth[month] = { 'income:credits': 2500 }
    saveBudgetData(data)

    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])
    const creditsRow = screen.getByText('Credits').closest('.budget-category-row')
    expect(within(creditsRow).getByText('Actual only')).toBeInTheDocument()
    expect(within(creditsRow).queryByLabelText('Credits planned amount'))
      .not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save monthly plan' }))

    const saved = JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
    expect(saved.budgetTemplate).not.toHaveProperty('income:credits')
    expect(saved.budgetsByMonth[month]).not.toHaveProperty('income:credits')
  })

  it('asks before replacing a plan already saved for the selected month', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const previousMonth = getPreviousMonthKey(month)
    const data = createInitialBudgetData(month)
    data.budgetTemplate = { 'home-bills:mortgage': 80000 }
    data.budgetsByMonth[previousMonth] = { 'home-bills:mortgage': 120000 }
    data.budgetsByMonth[month] = { 'home-bills:mortgage': 90000 }
    saveBudgetData(data)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)

    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])
    await user.click(screen.getByRole('button', { name: 'Copy previous month' }))

    expect(confirm).toHaveBeenCalledOnce()
    expect(screen.getByLabelText('Mortgage planned amount')).toHaveValue(900)
    const saved = JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
    expect(saved.budgetsByMonth[month]['home-bills:mortgage']).toBe(90000)
  })

  it('adds and renames a category while preserving its budget and activity', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])

    const petsGroup = screen.getByRole('heading', { name: 'Pets' })
      .closest('.budget-group-panel')
    await user.click(within(petsGroup).getByRole('button', { name: '+ Add category' }))
    const categoryDialog = screen.getByRole('dialog', { name: 'Add budget category' })
    await user.type(within(categoryDialog).getByLabelText('Category name'), 'Bird Supplies')
    await user.click(within(categoryDialog).getByRole('button', { name: 'Add category' }))

    const categoryBudget = screen.getByLabelText('Bird Supplies planned amount')
    await user.clear(categoryBudget)
    await user.type(categoryBudget, '75')
    await user.click(screen.getByRole('button', { name: /save monthly plan/i }))

    await user.click(screen.getAllByRole('button', { name: /add activity/i })[0])
    const activityDialog = screen.getByRole('dialog', { name: /add activity/i })
    await user.type(within(activityDialog).getByLabelText(/description/i), 'Pet store')
    await user.type(within(activityDialog).getByLabelText(/amount/i), '40')
    await user.selectOptions(within(activityDialog).getByLabelText('Source'), 'other')
    const saved = JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
    const customCategory = saved.customCategories[0]
    await user.selectOptions(
      within(activityDialog).getByLabelText(/category/i),
      customCategory.id,
    )
    await user.click(within(activityDialog).getByRole('button', { name: /add activity/i }))
    await user.click(screen.getAllByRole('button', { name: 'Activity' })[0])
    expect(screen.getByText('Bird Supplies · Pets · Other')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])
    const updatedGroup = screen.getByRole('heading', { name: 'Pets' })
      .closest('.budget-group-panel')
    await user.click(within(updatedGroup).getByRole('button', { name: 'Rename Bird Supplies' }))
    const editDialog = screen.getByRole('dialog', { name: 'Rename category' })
    const categoryName = within(editDialog).getByLabelText('Category name')
    await user.clear(categoryName)
    await user.type(categoryName, 'Bird Supplies & Pet Care')
    await user.click(within(editDialog).getByRole('button', { name: 'Save name' }))

    expect(screen.getByLabelText('Bird Supplies & Pet Care planned amount')).toHaveValue(75)
    const updated = JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
    expect(updated.customCategories[0].name).toBe('Bird Supplies & Pet Care')
    expect(updated.budgetTemplate[customCategory.id]).toBe(7500)
    expect(updated.activities[0].categoryId).toBe(customCategory.id)
  })

  it('renames a built-in category without changing its identifier', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])

    const homeBills = screen.getByRole('heading', { name: 'Home / Bills' })
      .closest('.budget-group-panel')
    await user.click(within(homeBills).getByRole('button', { name: 'Rename Mortgage' }))
    const dialog = screen.getByRole('dialog', { name: 'Rename category' })
    const nameInput = within(dialog).getByLabelText('Category name')
    await user.clear(nameInput)
    await user.type(nameInput, 'Home Payment')
    await user.click(within(dialog).getByRole('button', { name: 'Save name' }))

    expect(screen.getByLabelText('Home Payment planned amount')).toBeInTheDocument()
    expect(screen.queryByLabelText('Mortgage planned amount')).not.toBeInTheDocument()
    const saved = JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
    expect(saved.categoryNameOverrides['home-bills:mortgage']).toBe('Home Payment')
  })

  it('shows an error when a category name already exists in its group', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])

    const foodGroup = screen.getByRole('heading', { name: 'Food & Dining' })
      .closest('.budget-group-panel')
    await user.click(within(foodGroup).getByRole('button', { name: '+ Add category' }))
    const dialog = screen.getByRole('dialog', { name: 'Add budget category' })
    await user.type(within(dialog).getByLabelText('Category name'), 'Costco')
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }))

    expect(within(dialog).getByRole('alert'))
      .toHaveTextContent(/already exists in food & dining/i)
    expect(window.localStorage.getItem('household-budget-phase1-v1')).toBeNull()
  })

  it('uses the household name and highlights overspending but not income', () => {
    const month = getCurrentMonthKey()
    const groceryCategory = 'monthly-misc:kroger-giant-eagle'
    const incomeCategory = 'income:marcus-after-tax-income'
    const data = createInitialBudgetData(month)
    data.budgetTemplate = { [groceryCategory]: 1000, [incomeCategory]: 1000 }
    data.budgetsByMonth[month] = data.budgetTemplate
    data.activities = [
      {
        id: 'grocery',
        date: `${month}-01`,
        description: 'Grocery run',
        categoryId: groceryCategory,
        amountCents: 1500,
      },
      {
        id: 'pay',
        date: `${month}-02`,
        description: 'Paycheck',
        categoryId: incomeCategory,
        amountCents: 150000,
      },
    ]
    saveBudgetData(data)

    render(<App />)

    expect(screen.getByText('The Andersons')).toBeInTheDocument()
    const foodSummary = screen.getByText('Food & Dining').closest('.group-summary')
    expect(foodSummary).toHaveClass('over-budget')
    expect(within(foodSummary).getByText(/Over plan/)).toHaveClass('over-budget-inline')

    fireEvent.click(screen.getAllByRole('button', { name: 'Budgets' })[0])
    const groceryRow = screen.getByLabelText('Kroger/Giant Eagle planned amount')
      .closest('.budget-category-row')
    expect(groceryRow).toHaveClass('over-budget-row')
    expect(within(groceryRow).getByText('$15.00 actual')).toHaveClass('budget-category-actual')
    expect(within(groceryRow).getByText(/Over plan/)).toHaveClass('over-budget-inline')
    const foodGroup = screen.getByRole('heading', { name: 'Food & Dining' })
      .closest('.budget-group-panel')
    expect(within(foodGroup).getByText('Over plan')).toHaveClass('over-budget-badge')
    expect(screen.getByLabelText('Marcus After-Tax Income planned amount').closest('.budget-category-row'))
      .not.toHaveClass('over-budget-row')
    const creditsRow = screen.getByText('Credits').closest('.budget-category-row')
    expect(within(creditsRow).getByText('Actual only')).toBeInTheDocument()
    expect(within(creditsRow).queryByLabelText('Credits planned amount'))
      .not.toBeInTheDocument()
  })

  it('highlights missing required entries and summarizes budget issues', () => {
    const month = getCurrentMonthKey()
    const groceryCategory = 'monthly-misc:kroger-giant-eagle'
    const unpaidCategory = 'home-bills:mortgage'
    const requiredCategories = buildCategoryGroups()
      .flatMap((group) => group.categories)
      .filter((category) => category.requiresMonthlyEntry && category.type !== 'allocation')
    const data = createInitialBudgetData(month)
    data.budgetTemplate = {
      ...Object.fromEntries(requiredCategories.map((category) => [
        category.id,
        category.id === unpaidCategory ? 10000 : 100,
      ])),
      [groceryCategory]: 1000,
    }
    data.budgetsByMonth[month] = data.budgetTemplate
    data.activities = requiredCategories.map((category, index) => ({
      id: `payment-${index}`,
      date: `${month}-01`,
      description: `${category.name} payment`,
      categoryId: category.id,
      amountCents: category.id === unpaidCategory ? 5000 : 100,
    }))
    data.activities.push({
      id: 'grocery',
      date: `${month}-02`,
      description: 'Grocery run',
      categoryId: groceryCategory,
      amountCents: 1500,
    })
    saveBudgetData(data)

    render(<App />)

    const review = screen.getByRole('status', { name: 'Budget review' })
    expect(review).toHaveTextContent('1 category over plan')
    expect(review).toHaveTextContent('1 entry not fully recorded')
    expect(screen.getByText('Food & Dining').closest('.group-summary')).toHaveClass('over-budget')
    expect(screen.getByText('Home / Bills').closest('.group-summary'))
      .toHaveClass('required-entry-missing')
    expect(screen.getByText('Mortgage').closest('.group-detail-row'))
      .toHaveClass('missing-required-row')
    expect(screen.getByText('Mortgage').closest('.group-detail-row'))
      .toHaveTextContent('$50.00')

    fireEvent.click(screen.getAllByRole('button', { name: 'Budgets' })[0])

    const mortgageRow = screen.getByLabelText('Mortgage planned amount')
      .closest('.budget-category-row')
    expect(mortgageRow).toHaveClass('missing-required-row')
    expect(mortgageRow).toHaveTextContent('Not fully funded')
    expect(mortgageRow).toHaveTextContent('$50.00 actual')
    expect(screen.getByRole('heading', { name: 'Home / Bills' })
      .closest('.budget-group-heading')).toHaveClass('required-entry-missing')
    expect(screen.getByLabelText('Kroger/Giant Eagle planned amount')
      .closest('.budget-category-row')).toHaveClass('over-budget-row')
  })

  it.each([
    {
      name: 'positive allocations without activity',
      actualExpensesCents: 0,
      marcusFunMoneyCents: 0,
      expectedAmounts: ['$50.00', '$50.00'],
      expectedStates: ['pending', 'pending'],
      expectedLabels: ['Not recorded', 'Not recorded'],
      expectedIncompleteCount: 2,
    },
    {
      name: 'activity recorded for one person',
      actualExpensesCents: 0,
      marcusFunMoneyCents: 1000,
      expectedAmounts: ['$50.00', '$50.00'],
      expectedStates: ['partial', 'pending'],
      expectedLabels: ['Partially recorded', 'Not recorded'],
      expectedIncompleteCount: 2,
    },
    {
      name: 'allocation fully recorded for one person',
      actualExpensesCents: 0,
      marcusFunMoneyCents: 5000,
      expectedAmounts: ['$50.00', '$50.00'],
      expectedStates: ['recorded', 'pending'],
      expectedLabels: ['Recorded', 'Not recorded'],
      expectedIncompleteCount: 1,
    },
    {
      name: 'zero allocations',
      actualExpensesCents: 10000,
      marcusFunMoneyCents: 0,
      expectedAmounts: ['$0.00', '$0.00'],
      expectedStates: ['inactive', 'inactive'],
      expectedLabels: ['No allocation', 'No allocation'],
      expectedIncompleteCount: 0,
    },
    {
      name: 'negative allocations',
      actualExpensesCents: 12000,
      marcusFunMoneyCents: 0,
      expectedAmounts: ['-$10.00', '-$10.00'],
      expectedStates: ['inactive', 'inactive'],
      expectedLabels: ['No allocation', 'No allocation'],
      expectedIncompleteCount: 0,
    },
  ])('shows fun-money amounts and activity status in the overview: $name', ({
    actualExpensesCents,
    marcusFunMoneyCents,
    expectedAmounts,
    expectedStates,
    expectedLabels,
    expectedIncompleteCount,
  }) => {
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.budgetTemplate = {
      'income:marcus-after-tax-income': 10000,
      'home-bills:mortgage': actualExpensesCents,
    }
    data.activities = [
      {
        id: 'paycheck',
        date: `${month}-01`,
        description: 'Paycheck',
        categoryId: 'income:marcus-after-tax-income',
        amountCents: 10000,
      },
    ]
    if (actualExpensesCents > 0) {
      data.activities.push({
        id: 'mortgage',
        date: `${month}-02`,
        description: 'Mortgage payment',
        categoryId: 'home-bills:mortgage',
        amountCents: actualExpensesCents,
      })
    }
    if (marcusFunMoneyCents > 0) {
      data.activities.push({
        id: 'marcus-fun-money',
        date: `${month}-03`,
        description: 'Personal purchase',
        categoryId: 'fun-money:marcus-fun-money',
        amountCents: marcusFunMoneyCents,
      })
    }
    saveBudgetData(data)

    render(<App />)

    expect(screen.getByText('Activity check-in')).toBeInTheDocument()
    const funMoneyCheckin = screen.getByRole('region', {
      name: 'Fun money activity check-in',
    })
    expect(within(funMoneyCheckin).getByRole('button', {
      name: 'How fun money is allocated',
    })).toBeInTheDocument()
    expect(within(funMoneyCheckin).getByRole('tooltip')).toHaveTextContent(
      "Each person's planned allocation is half of cash flow remaining. Any extra cent goes to the first person listed.",
    )
    expect(screen.getByRole('region', { name: 'Monthly cash flow' }))
      .toBeInTheDocument()
    for (const [index, person] of ['Marcus', 'Alexa'].entries()) {
      const item = screen.getByText(person).closest('.fun-money-person-card')
      expect(item).toHaveClass(`is-${expectedStates[index]}`)
      expect(within(item).getByText(expectedAmounts[index]))
        .toHaveClass('fun-money-allocation', `is-${expectedStates[index]}`)
      expect(within(item).getByText(expectedLabels[index]))
        .toHaveClass('fun-money-status-label')
    }
    const review = screen.queryByRole('status', { name: 'Budget review' })
    if (expectedIncompleteCount > 0) {
      expect(review).toHaveTextContent(
        `${expectedIncompleteCount} ${expectedIncompleteCount === 1 ? 'entry' : 'entries'} not fully recorded`,
      )
    } else {
      expect(review).not.toBeInTheDocument()
    }

    fireEvent.click(screen.getAllByRole('button', { name: 'Budgets' })[0])
    const funMoneyPanel = screen.getByRole('heading', { name: 'Fun Money' })
      .closest('.budget-group-panel')
    expect(funMoneyPanel.querySelector('.budget-group-heading'))
      .not.toHaveClass('required-entry-missing')
    expect(within(funMoneyPanel).queryByText('Missing entries')).not.toBeInTheDocument()
  })

  it('hides the budget review summary when required entries are recorded and plans are within limits', () => {
    const month = getCurrentMonthKey()
    const requiredCategories = buildCategoryGroups()
      .flatMap((group) => group.categories)
      .filter((category) => category.requiresMonthlyEntry && category.type !== 'allocation')
    const data = createInitialBudgetData(month)
    data.budgetTemplate = Object.fromEntries(
      requiredCategories.map((category) => [category.id, 100]),
    )
    data.budgetsByMonth[month] = data.budgetTemplate
    data.activities = requiredCategories.map((category, index) => ({
      id: `payment-${index}`,
      date: `${month}-01`,
      description: `${category.name} payment`,
      categoryId: category.id,
      amountCents: 100,
    }))
    saveBudgetData(data)

    render(<App />)

    expect(screen.queryByRole('status', { name: 'Budget review' })).not.toBeInTheDocument()
  })

  it('clearly explains device-local storage and adds activity to the month', async () => {
    const user = userEvent.setup()
    render(<App />)

    expect(screen.getByText(/this browser only/i)).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /add activity/i })[0])

    const dialog = screen.getByRole('dialog', { name: /add activity/i })
    await user.type(within(dialog).getByLabelText(/description/i), 'Grocery run')
    await user.type(within(dialog).getByLabelText(/amount/i), '42.15')
    await user.selectOptions(within(dialog).getByLabelText('Source'), 'chase')
    await user.selectOptions(
      within(dialog).getByLabelText(/category/i),
      'monthly-misc:kroger-giant-eagle',
    )
    await user.click(within(dialog).getByRole('button', { name: /add activity/i }))

    expect(screen.getByText('Grocery run')).toBeInTheDocument()
    expect(screen.getAllByText('-$42.15')).not.toHaveLength(0)
    expect(
      JSON.parse(window.localStorage.getItem('household-budget-phase1-v1')).activities,
    ).toMatchObject([{ source: 'chase' }])
  })

  it('requires a source and correctly updates an existing legacy activity', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.activities.push({
      id: 'legacy-activity',
      description: 'Old grocery entry',
      amountCents: 2500,
      categoryId: 'monthly-misc:kroger-giant-eagle',
      date: `${month}-10`,
    })
    saveBudgetData(data)

    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Activity' })[0])
    await user.click(screen.getByRole('button', { name: 'Edit' }))

    const dialog = screen.getByRole('dialog', { name: 'Edit activity' })
    const sourceSelect = within(dialog).getByLabelText(/Source/)
    expect(sourceSelect).toHaveValue('')
    expect(sourceSelect).not.toBeRequired()

    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/choose a source/i)
    expect(
      JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
        .activities[0].description,
    ).toBe('Old grocery entry')

    await user.clear(within(dialog).getByLabelText('Description'))
    await user.type(within(dialog).getByLabelText('Description'), 'Updated grocery entry')
    await user.clear(within(dialog).getByLabelText(/Amount/))
    await user.type(within(dialog).getByLabelText(/Amount/), '31.50')
    await user.selectOptions(sourceSelect, 'huntington')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(screen.queryByRole('dialog', { name: 'Edit activity' })).not.toBeInTheDocument()
    expect(screen.getByText('Updated grocery entry')).toBeInTheDocument()
    const [updatedActivity] = JSON.parse(
      window.localStorage.getItem('household-budget-phase1-v1'),
    ).activities
    expect(updatedActivity).toMatchObject({
      id: 'legacy-activity',
      description: 'Updated grocery entry',
      amountCents: 3150,
      source: 'huntington',
    })
  })

  it('calculates the Chase balance across months and honors legacy reset checkpoints', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const previousMonth = getPreviousMonthKey(month)
    const data = createInitialBudgetData(month)
    data.activities = [
      {
        id: 'prior-month-charge',
        description: 'Prior month charge',
        amountCents: 9000,
        categoryId: 'monthly-misc:kroger-giant-eagle',
        date: `${previousMonth}-25`,
        source: 'chase',
      },
      {
        id: 'reset-checkpoint-charge',
        description: 'Previously settled charge',
        amountCents: 7000,
        categoryId: 'monthly-misc:kroger-giant-eagle',
        date: `${previousMonth}-27`,
        source: 'chase',
      },
      {
        id: 'current-month-charge',
        description: 'Current month charge',
        amountCents: 5000,
        categoryId: 'monthly-misc:kroger-giant-eagle',
        date: `${month}-02`,
        source: 'chase',
      },
      {
        id: 'current-month-refund',
        description: 'Card refund',
        amountCents: 1000,
        categoryId: 'income:credits',
        date: `${month}-03`,
        source: 'chase',
      },
      {
        id: 'bank-paid-chase-payment',
        description: 'Chase card payment',
        amountCents: 2000,
        categoryId: 'debt:chase-card-payment',
        date: `${month}-04`,
        source: 'huntington',
      },
      {
        id: 'other-bank-charge',
        description: 'Huntington utilities',
        amountCents: 4000,
        categoryId: 'home-bills:electricity',
        date: `${month}-05`,
        source: 'huntington',
      },
    ]
    data.chaseResetActivityIdsByMonth[previousMonth] = ['reset-checkpoint-charge']
    saveBudgetData(data)

    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Activity' })[0])

    const chasePanel = screen.getByRole('region', {
      name: 'Chase card balance',
    })
    expect(within(chasePanel).getByText('$110.00')).toBeInTheDocument()
    const monthPicker = screen.getByLabelText('Budget month')
    fireEvent.change(monthPicker, { target: { value: previousMonth } })
    expect(within(chasePanel).getByText('$90.00')).toBeInTheDocument()
    expect(chasePanel).toHaveTextContent(`Balance as of ${getMonthLabel(previousMonth)}`)

    const [year, monthNumber] = month.split('-').map(Number)
    const futureMonth = getCurrentMonthKey(new Date(year, monthNumber, 1))
    fireEvent.change(monthPicker, { target: { value: futureMonth } })
    expect(within(chasePanel).getByText('$110.00')).toBeInTheDocument()
    expect(
      within(chasePanel).queryByRole('button', { name: /reset chase total/i }),
    ).not.toBeInTheDocument()
  })

  it('records Chase card payments and keeps the balance panel off Overview', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.activities.push({
      id: 'chase-gas',
      description: 'Gas station',
      amountCents: 2549,
      categoryId: 'car:gas',
      date: `${month}-02`,
      source: 'chase',
    })
    saveBudgetData(data)

    render(<App />)

    expect(
      screen.queryByRole('region', { name: 'Chase card balance' }),
    ).not.toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Activity' })[0])

    const activityPanel = screen.getByRole('region', {
      name: 'Chase card balance',
    })
    expect(within(activityPanel).getByText('$25.49')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add activity' }))
    const dialog = screen.getByRole('dialog', { name: /add activity/i })
    await user.type(within(dialog).getByLabelText(/description/i), 'Chase card payment')
    await user.type(within(dialog).getByLabelText(/amount/i), '12.00')
    await user.selectOptions(
      within(dialog).getByLabelText(/category/i),
      'debt:chase-card-payment',
    )
    expect(
      within(dialog).getByText(/reduces the Chase card balance/i),
    ).toBeInTheDocument()
    await user.selectOptions(within(dialog).getByLabelText('Source'), 'huntington')
    await user.click(within(dialog).getByRole('button', { name: /add activity/i }))

    expect(within(activityPanel).getByText('$13.49')).toBeInTheDocument()
    const savedData = JSON.parse(
      window.localStorage.getItem('household-budget-phase1-v1'),
    )
    expect(savedData.activities[savedData.activities.length - 1]).toEqual(
      expect.objectContaining({
        description: 'Chase card payment',
        amountCents: 1200,
        categoryId: 'debt:chase-card-payment',
        source: 'huntington',
      }),
    )

    await user.click(screen.getAllByRole('button', { name: 'Overview' })[0])
    expect(
      screen.queryByRole('region', { name: 'Chase card balance' }),
    ).not.toBeInTheDocument()
  })

  it('clears only selected-month activity and preserves plans and other months', async () => {
    const user = userEvent.setup()
    const currentMonth = getCurrentMonthKey()
    const selectedMonth = getPreviousMonthKey(currentMonth)
    const selectedMonthLabel = getMonthLabel(selectedMonth)
    const data = createInitialBudgetData(currentMonth)
    data.budgetTemplate = { 'home-bills:mortgage': 80000 }
    data.budgetsByMonth[selectedMonth] = { 'home-bills:mortgage': 120000 }
    data.activities = [
      {
        id: 'selected-month-paycheck',
        date: `${selectedMonth}-03`,
        description: 'Selected-month paycheck',
        categoryId: 'income:marcus-after-tax-income',
        amountCents: 150000,
      },
      {
        id: 'selected-month-groceries',
        date: `${selectedMonth}-06`,
        description: 'Selected-month groceries',
        categoryId: 'monthly-misc:kroger-giant-eagle',
        amountCents: 8500,
      },
      {
        id: 'other-month-entry',
        date: `${currentMonth}-25`,
        description: 'Other month entry',
        categoryId: 'home-bills:mortgage',
        amountCents: 120000,
      },
    ]
    saveBudgetData(data)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    fireEvent.change(screen.getByLabelText('Budget month'), {
      target: { value: selectedMonth },
    })
    await user.click(screen.getAllByRole('button', { name: 'Settings' })[0])

    await user.click(screen.getByRole('button', { name: 'Clear 2 entries' }))

    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm.mock.calls[0][0]).toContain(selectedMonthLabel)
    expect(screen.getByText(/Cleared 2 activity entries/)).toBeInTheDocument()
    const saved = JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
    expect(saved.activities.map((activity) => activity.id)).toEqual([
      'other-month-entry',
    ])
    expect(saved.budgetTemplate['home-bills:mortgage']).toBe(80000)
    expect(saved.budgetsByMonth[selectedMonth]['home-bills:mortgage']).toBe(120000)
  })

  it('leaves activity unchanged when clearing the selected month is cancelled', async () => {
    const user = userEvent.setup()
    const month = getCurrentMonthKey()
    const data = createInitialBudgetData(month)
    data.activities.push({
      id: 'current-entry',
      date: `${month}-03`,
      description: 'Current entry',
      categoryId: 'home-bills:mortgage',
      amountCents: 120000,
    })
    saveBudgetData(data)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)

    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Settings' })[0])
    await user.click(screen.getByRole('button', { name: 'Clear 1 entry' }))

    expect(confirm).toHaveBeenCalledOnce()
    expect(
      JSON.parse(window.localStorage.getItem('household-budget-phase1-v1')).activities,
    ).toHaveLength(1)
  })

  it('allows navigating to the category budget editor', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])

    expect(screen.getByRole('heading', { name: 'Monthly plan' })).toBeInTheDocument()
    expect(screen.getByLabelText('Mortgage planned amount')).toHaveValue(0)
  })

  it('saves monthly plans as defaults for months without an override', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getAllByRole('button', { name: 'Budgets' })[0])

    const mortgageBudget = screen.getByLabelText('Mortgage planned amount')
    await user.clear(mortgageBudget)
    await user.type(mortgageBudget, '1500')
    await user.click(screen.getByRole('button', { name: /save monthly plan/i }))

    const saved = JSON.parse(window.localStorage.getItem('household-budget-phase1-v1'))
    expect(saved.budgetTemplate['home-bills:mortgage']).toBe(150000)
    expect(saved.budgetsByMonth[saved.month]['home-bills:mortgage']).toBe(150000)

    fireEvent.change(screen.getByLabelText('Budget month'), {
      target: { value: '2026-12' },
    })
    expect(screen.getByLabelText('Mortgage planned amount')).toHaveValue(1500)
  })

  it('surfaces invalid activity amounts without saving', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getAllByRole('button', { name: /add activity/i })[0])
    const dialog = screen.getByRole('dialog', { name: /add activity/i })
    await user.type(within(dialog).getByLabelText(/description/i), 'Coffee')
    await user.type(within(dialog).getByLabelText(/amount/i), '0')
    fireEvent.submit(dialog.querySelector('form'))

    expect(screen.getByRole('alert')).toHaveTextContent(/greater than zero/i)
    expect(window.localStorage.getItem('household-budget-phase1-v1')).toBeNull()
  })

  it('closes the activity dialog with Escape', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getAllByRole('button', { name: /add activity/i })[0])

    const dialog = screen.getByRole('dialog', { name: /add activity/i })
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
