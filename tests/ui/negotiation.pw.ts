import { mkdir } from 'node:fs/promises'
import { test, expect, createdAt, discussionMessage, exampleCandidate, examplePlan, exampleProposal, memberId, openNegotiation, otherMemberId, ownerId } from './negotiation-fixture'
import type { components } from '../../src/api/openapi'

type Schema = components['schemas']

test('discussion pages are chronological, deduplicated, and member messages preserve explicit references', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  snapshot.messages = Array.from({ length: 100 }, (_, index) => discussionMessage(101 + index)).reverse()
  negotiation.olderMessages = [discussionMessage(101), discussionMessage(100), discussionMessage(99)]
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const messages = workspace.getByRole('list', { name: 'Member discussion', exact: true })
  await expect(messages.getByRole('listitem')).toHaveCount(100)
  await workspace.getByRole('button', { name: 'Load earlier discussion', exact: true }).click()
  await expect(messages.getByRole('listitem')).toHaveCount(102)
  const texts = await messages.getByRole('listitem').allTextContents()
  expect(texts[0]).toContain('Member message 99')
  expect(texts[101]).toContain('Member message 200')
  expect(texts.filter((value) => value.includes('Member message 101'))).toHaveLength(1)
  const older = negotiation.matching('GET', '/trips/trip-a/discussion')[0]
  expect(older.query.get('before_sequence')).toBe('101')
  expect(older.query.get('limit')).toBe('30')

  await workspace.getByRole('textbox', { name: 'Message to members', exact: true }).fill('We should confirm the arrival time first.')
  await workspace.getByRole('combobox', { name: 'Reference', exact: true }).selectOption('revision:3')
  await workspace.getByRole('button', { name: 'Send to members', exact: true }).click()
  await expect(messages.getByText('We should confirm the arrival time first.', { exact: true })).toBeVisible()
  expect(negotiation.matching('POST', '/trips/trip-a/discussion/messages')[0].body).toEqual({ content: 'We should confirm the arrival time first.', reference_type: 'revision', reference_id: '3' })
  await expect(workspace.getByRole('textbox', { name: 'Message to members', exact: true })).toHaveValue('')
  expect(negotiation.calls.filter((call) => /\/trips\/trip-a\/(planning|messages|assumptions|plan)$/.test(call.path))).toEqual([])
})

test('unchanged cursor polls keep the discussion and unsent input intact', async ({ page, negotiation }) => {
  await page.clock.install()
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const draft = workspace.getByRole('textbox', { name: 'Message to members', exact: true })
  await draft.fill('Still deciding, do not send this yet.')
  const initial = negotiation.count('GET', '/trips/trip-a/negotiation')
  await page.clock.fastForward(4100)
  await expect.poll(() => negotiation.count('GET', '/trips/trip-a/negotiation')).toBeGreaterThan(initial)
  expect(negotiation.matching('GET', '/trips/trip-a/negotiation').at(-1)!.query.get('after_cursor')).toBe('10')
  await expect(workspace.getByRole('list', { name: 'Member discussion', exact: true }).getByText('Let us keep the afternoon free.', { exact: true })).toBeVisible()
  await expect(draft).toHaveValue('Still deciding, do not send this yet.')
  await expect(workspace.getByRole('alert')).toHaveCount(0)
  expect(negotiation.count('POST', '/trips/trip-a/discussion/messages')).toBe(0)
})

test('a delayed trip-A snapshot cannot populate trip-B negotiation', async ({ page, negotiation }) => {
  const first = await openNegotiation(page)
  const pending = negotiation.hold('GET', '/trips/trip-a/negotiation')
  await first.getByRole('button', { name: 'Refresh negotiation', exact: true }).click()
  await pending.requested
  await page.locator('a[href="/trips/trip-b"]').filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Negotiation workspace', exact: true }).filter({ visible: true }).click()
  const second = page.getByRole('region', { name: 'Shared negotiation', exact: true })
  await second.getByRole('tab', { name: 'Discussion', exact: true }).click()
  await expect(second.getByRole('list', { name: 'Member discussion', exact: true }).getByText('Only trip B discussion', { exact: true })).toBeVisible()
  await pending.respond({ ...negotiation.snapshots.get('trip-a')!, messages: [discussionMessage(999, 'Late private trip-A content')] })
  await expect(second.getByText('Late private trip-A content', { exact: true })).toHaveCount(0)
  await expect(second.getByRole('list', { name: 'Member discussion', exact: true }).getByText('Only trip B discussion', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/trips\/trip-b$/)
})

test('soft preferences and structured hard requirements retain ownership and server conflict state', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const requirement = workspace.getByRole('textbox', { name: 'Requirement text', exact: true })
  await requirement.fill('I would like a quiet café.')
  await workspace.getByRole('button', { name: 'Add requirement', exact: true }).click()
  await expect(workspace.getByText('I would like a quiet café.', { exact: true })).toBeVisible()
  expect(negotiation.matching('POST', '/trips/trip-a/requirements')[0].body).toEqual({ strength: 'soft', text: 'I would like a quiet café.' })
  await workspace.getByRole('button', { name: 'Withdraw requirement', exact: true }).click()
  await expect(workspace.locator('.negotiation-requirements').getByText(/Withdrawn/)).toBeVisible()

  negotiation.handlers.set('POST /trips/trip-a/requirements', async (route, call) => {
    const next: Schema['MemberRequirement'] = { id: 'budget-requirement', member_id: memberId, strength: 'hard', status: 'active', text: 'Keep our total below 900 yuan.', constraint: { kind: 'max_budget_minor', amount_minor: 90000 }, created_at: createdAt }
    negotiation.snapshots.get('trip-a')!.requirements.push(next)
    Object.assign(negotiation.snapshots.get('trip-a')!, { plan_blocked: true, problems: ['Current plan exceeds the confirmed member budget.'] })
    negotiation.touch()
    expect(call.body).toEqual({ strength: 'hard', text: next.text, constraint: { kind: 'max_budget_minor', amount_minor: 90000 } })
    await route.fulfill({ status: 201, json: next })
  })
  await workspace.getByRole('combobox', { name: 'Requirement type', exact: true }).selectOption('hard')
  await workspace.getByRole('combobox', { name: 'Constraint type', exact: true }).selectOption('max_budget_minor')
  await workspace.getByRole('spinbutton', { name: /Budget limit/ }).fill('900')
  await requirement.fill('Keep our total below 900 yuan.')
  await workspace.getByRole('button', { name: 'Add requirement', exact: true }).click()
  await expect(workspace.getByText('Current plan exceeds the confirmed member budget.', { exact: true })).toBeVisible()
  expect(negotiation.count('PUT', '/trips/trip-a/shared-plan')).toBe(0)
})

test('support, opposition and undeclared members stay distinct and never finalize the plan', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  snapshot.candidates = [exampleCandidate()]
  snapshot.position_summaries = [{ target_type: 'candidate', target_id: 'candidate-lake', supporters: [], opposers: [], undeclared: [ownerId, memberId, otherMemberId] }]
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const candidate = workspace.getByRole('article', { name: 'West Lake', exact: true })
  await expect(candidate.getByText('Undeclared members (3)', { exact: true })).toBeVisible()
  await candidate.getByRole('button', { name: 'Support', exact: true }).click()
  await expect(candidate.getByRole('button', { name: 'Support', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(candidate.getByText('Undeclared members (2)', { exact: true })).toBeVisible()
  await candidate.getByRole('button', { name: 'Oppose', exact: true }).click()
  await expect(candidate.getByRole('button', { name: 'Oppose', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await candidate.getByRole('button', { name: 'Withdraw position', exact: true }).click()
  await expect(candidate.getByText('Undeclared members (3)', { exact: true })).toBeVisible()
  expect(negotiation.matching('PUT', '/trips/trip-a/positions').map((call) => call.body)).toEqual(['support', 'oppose', 'withdraw'].map((stance) => ({ target_type: 'candidate', target_id: 'candidate-lake', stance })))
  expect(negotiation.count('POST', '/trips/trip-a/plan')).toBe(0)
  expect(negotiation.count('PUT', '/trips/trip-a/shared-plan')).toBe(0)
})

test('a candidate requires discussion provenance and explicit place resolution before adoption', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await workspace.getByRole('textbox', { name: 'Candidate name', exact: true }).fill('West Lake')
  const add = workspace.getByRole('button', { name: 'Add candidate', exact: true })
  await expect(add).toBeDisabled()
  await workspace.getByRole('combobox', { name: 'Source message', exact: true }).selectOption('message-11')
  await add.click()
  const candidate = workspace.getByRole('article', { name: 'West Lake', exact: true })
  await expect(candidate).toBeVisible()
  expect(negotiation.matching('POST', '/trips/trip-a/candidates')[0].body).toEqual({ name: 'West Lake', source_message_ids: ['message-11'] })
  await candidate.getByText('Verify candidate place', { exact: true }).click()
  const confirm = candidate.getByRole('button', { name: 'Confirm place', exact: true })
  await expect(confirm).toBeDisabled()
  await candidate.getByRole('textbox', { name: 'City', exact: true }).fill('Hangzhou')
  await candidate.getByRole('button', { name: 'Search places', exact: true }).click()
  await candidate.getByRole('radio', { name: 'West Lake Scenic Area · Hangzhou lakeside', exact: true }).check()
  await confirm.click()
  await expect(candidate.getByText('Place verified', { exact: true })).toBeVisible()
  expect(negotiation.matching('GET', '/places')[0].query.get('query')).toBe('West Lake')
  expect(negotiation.matching('GET', '/places')[0].query.get('city')).toBe('Hangzhou')
  expect(negotiation.matching('PUT', '/trips/trip-a/candidates/candidate-created')[0].body).toEqual({ outcome: 'resolved', place_id: 'amap-lake-1' })
  expect(negotiation.count('PUT', '/trips/trip-a/positions')).toBe(0)
  expect(negotiation.shared.get('trip-a')!.revision).toBe(3)
})

test('manual suggestions remain private until explicitly shared and applied in separate actions', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await workspace.getByRole('button', { name: 'Create plan suggestion', exact: true }).click()
  const editor = workspace.getByRole('form', { name: 'Suggest plan changes', exact: true })
  await editor.getByRole('textbox', { name: 'Plan title', exact: true }).fill('My weekend suggestion')
  await editor.getByRole('button', { name: 'Save private suggestion', exact: true }).click()
  const proposal = workspace.getByRole('article', { name: 'My weekend suggestion', exact: true })
  await expect(proposal.getByText(/Private/)).toBeVisible()
  expect(negotiation.matching('POST', '/trips/trip-a/plan-proposals')[0].body).toMatchObject({ plan: { title: 'My weekend suggestion' }, confirmed_assumptions: ['arrival'] })
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/confirm')).toBe(0)
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(0)
  await proposal.getByRole('button', { name: 'Confirm and share suggestion', exact: true }).click()
  await proposal.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  const confirmation = proposal.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(0)
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await proposal.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  await confirmation.getByRole('button', { name: 'Confirm apply', exact: true }).click()
  await expect(proposal.getByText(/^Applied/)).toBeVisible()
  await expect(proposal.getByRole('button', { name: 'Support', exact: true })).toHaveCount(0)
  await expect(proposal.getByRole('button', { name: 'Oppose', exact: true })).toHaveCount(0)
  await expect(proposal.getByRole('button', { name: 'Withdraw position', exact: true })).toHaveCount(0)
  expect(negotiation.matching('POST', '/trips/trip-a/plan-proposals/proposal-example/confirm')[0].body).toEqual({})
  expect(negotiation.matching('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')[0].body).toEqual({ revision: 3 })
  expect(negotiation.shared.get('trip-a')!.revision).toBe(4)
})

test('AI suggestions need author confirmation and do not replace the current plan on generation', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await workspace.getByRole('textbox', { name: 'Plan change request', exact: true }).fill('Please move our walk to the afternoon.')
  await workspace.getByRole('button', { name: 'Ask AI for a plan suggestion', exact: true }).click()
  const proposal = workspace.getByRole('article', { name: 'AI private suggestion', exact: true })
  await expect(proposal.getByText(/Private/)).toBeVisible()
  await expect(proposal.getByRole('button', { name: 'Confirm and share suggestion', exact: true })).toBeVisible()
  await expect(proposal.getByRole('button', { name: 'Apply suggestion', exact: true })).toHaveCount(0)
  expect(negotiation.matching('POST', '/trips/trip-a/assistant/plan')[0].body).toEqual({ instruction: 'Please move our walk to the afternoon.' })
  expect(negotiation.shared.get('trip-a')!.plan.title).toBe('A relaxed lake weekend')
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(0)
})

test('a private AI preview preserves recorded decisions without offering personal read actions', async ({ page, negotiation }) => {
  const plan = examplePlan('AI idea with an unresolved lunch venue')
  plan.assumptions.push({ id: 'lunch', text: 'The lunch venue can seat our whole group.' })
  negotiation.snapshots.get('trip-a')!.proposals = [exampleProposal({
    source: 'ai', plan, confirmed_assumptions: ['arrival'], problems: ['Lunch venue is not yet confirmed.'],
  })]
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const proposal = workspace.getByRole('article', { name: plan.title, exact: true })
  const suggestions = proposal.getByRole('region', { name: 'Trip suggestions' })
  const arrival = suggestions.getByRole('listitem').filter({ hasText: 'Everyone can arrive before 09:00.' })
  const lunch = suggestions.getByRole('listitem').filter({ hasText: 'The lunch venue can seat our whole group.' })
  await expect(arrival.getByText('Confirmed', { exact: true })).toBeVisible()
  await expect(lunch.getByText('Not confirmed', { exact: true })).toBeVisible()
  await expect(suggestions.getByRole('checkbox')).toHaveCount(0)
  await expect(suggestions.getByRole('button')).toHaveCount(0)
  await expect(proposal.getByText('Confirmation states are shown as recorded for this version.', { exact: true })).toBeVisible()
  await expect(proposal.getByText('Suggestion or history preview. The current plan is unchanged.', { exact: true })).toBeVisible()
  await expect(proposal.getByText('All confirmed', { exact: true })).toHaveCount(0)
  await expect(proposal.getByText('This is the current plan everyone edits.', { exact: true })).toHaveCount(0)
  await expect(proposal.getByText('This is the published, read-only V1.', { exact: true })).toHaveCount(0)

  await proposal.getByRole('button', { name: 'Confirm and share suggestion', exact: true }).click()
  await expect(proposal.getByText(/^Public · Pending/)).toBeVisible()
  await proposal.getByText('Review full suggestion', { exact: true }).click()
  await expect(arrival.getByText('Confirmed', { exact: true })).toBeVisible()
  await expect(lunch.getByText('Not confirmed', { exact: true })).toBeVisible()
  await expect(suggestions.getByRole('button')).toHaveCount(0)
  await expect(proposal.getByRole('button', { name: 'Apply suggestion', exact: true })).toBeEnabled()
  expect(negotiation.matching('POST', '/trips/trip-a/plan-proposals/proposal-example/confirm')[0].body).toEqual({})
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(0)
})

test('a pending proposal with old diagnostics can be explicitly revalidated and applied', async ({ page, negotiation }) => {
  negotiation.snapshots.get('trip-a')!.proposals = [exampleProposal({
    status: 'pending', problems: ['Recorded before the group resolved its budget constraint.'],
  })]
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const proposal = workspace.getByRole('article', { name: 'A private plan suggestion', exact: true })
  await expect(proposal.getByText('Recorded before the group resolved its budget constraint.', { exact: true })).toBeVisible()
  const apply = proposal.getByRole('button', { name: 'Apply suggestion', exact: true })
  await expect(apply).toBeEnabled()
  await apply.click()
  const confirmation = proposal.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(0)
  await confirmation.getByRole('button', { name: 'Confirm apply', exact: true }).click()
  await expect(proposal.getByText(/^Applied/)).toBeVisible()
  await expect(proposal.getByRole('button', { name: 'Support', exact: true })).toHaveCount(0)
  await expect(proposal.getByRole('button', { name: 'Oppose', exact: true })).toHaveCount(0)
  expect(negotiation.matching('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')[0].body).toEqual({ revision: 3 })
})

test('a late shared-plan poll cannot roll back a successful application or its next revision', async ({ page, negotiation }) => {
  negotiation.snapshots.get('trip-a')!.proposals = [
    exampleProposal({ id: 'first-proposal', status: 'pending', plan: examplePlan('First accepted suggestion') }),
    exampleProposal({ id: 'second-proposal', status: 'pending', plan: examplePlan('Second accepted suggestion') }),
  ]
  const workspace = await openNegotiation(page)
  const current = negotiation.shared.get('trip-a')!
  Object.assign(current, { revision: 4, plan: examplePlan('Another member saved revision four') })
  Object.assign(negotiation.snapshots.get('trip-a')!, { current_revision: 4, current_plan: current.plan })
  negotiation.touch()
  const stale = structuredClone(current)
  const pending = negotiation.hold('GET', '/trips/trip-a/shared-plan')
  const refresh = workspace.getByRole('button', { name: 'Refresh negotiation', exact: true })
  await refresh.click()
  await pending.requested
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const first = workspace.getByRole('article', { name: 'First accepted suggestion', exact: true })
  await first.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  const confirmation = first.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  await confirmation.getByRole('button', { name: 'Confirm apply', exact: true }).click()
  await expect(confirmation).toHaveCount(0)
  const revision = page.locator('.member-trip-view .trip-subline')
  await expect(revision).toContainText('Revision 5')

  const response = page.waitForResponse((item) => item.url().endsWith('/api/trips/trip-a/shared-plan'))
  await pending.respond(stale)
  await (await response).finished()
  await expect(refresh).toBeEnabled()
  await expect(revision).toContainText('Revision 5')
  const second = workspace.getByRole('article', { name: 'Second accepted suggestion', exact: true })
  await second.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  await second.getByRole('alertdialog', { name: 'Apply suggestion', exact: true }).getByRole('button', { name: 'Confirm apply', exact: true }).click()
  await expect(revision).toContainText('Revision 6')
  expect(negotiation.matching('POST', '/trips/trip-a/plan-proposals/first-proposal/apply')[0].body).toEqual({ revision: 4 })
  expect(negotiation.matching('POST', '/trips/trip-a/plan-proposals/second-proposal/apply')[0].body).toEqual({ revision: 5 })
})

test('the plan page opens the AI suggestion flow without sending a request', async ({ page, negotiation }) => {
  await page.goto('/trips/trip-a')
  await expect(page.getByRole('region', { name: 'Plan', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Edit with AI', exact: true }).click()

  const workspace = page.getByRole('region', { name: 'Shared negotiation', exact: true })
  await expect(workspace.getByRole('tab', { name: 'AI chat', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })).toHaveValue('Suggest changes based on this plan.')
  expect(negotiation.calls.filter((call) => call.path.endsWith('/assistant/plan'))).toEqual([])
})

test('a joined member can return from negotiation to the visible current plan through the workbench', async ({ page }) => {
  const workspace = await openNegotiation(page)
  await expect(workspace).toBeVisible()
  await page.getByRole('button', { name: 'View published plan', exact: true }).click()
  await expect(workspace).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 2, name: 'A relaxed lake weekend', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit plan', exact: true })).toBeVisible()
  await expect(page.locator('.member-trip-view .plan-scroll')).toBeFocused()
})

test('a proposal conflict preserves the edited form without replaying the save', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await workspace.getByRole('button', { name: 'Create plan suggestion', exact: true }).click()
  const editor = workspace.getByRole('form', { name: 'Suggest plan changes', exact: true })
  await editor.getByRole('textbox', { name: 'Plan title', exact: true }).fill('Keep my carefully edited title')
  negotiation.handlers.set('POST /trips/trip-a/plan-proposals', async (route) => {
    Object.assign(negotiation.shared.get('trip-a')!, { revision: 4 })
    negotiation.snapshots.get('trip-a')!.current_revision = 4
    negotiation.touch()
    await route.fulfill({ status: 409, json: { error: 'conflict' } })
  })
  await editor.getByRole('button', { name: 'Save private suggestion', exact: true }).click()
  await expect(workspace.getByRole('alert')).toContainText(/version|constraints|retained|kept/i)
  await expect(editor.getByRole('textbox', { name: 'Plan title', exact: true })).toHaveValue('Keep my carefully edited title')
  await expect(editor.getByRole('button', { name: 'Save private suggestion', exact: true })).toBeEnabled()
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals')).toBe(1)
})

test('history compares server versions and restore requires confirmation with the current revision', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'History', exact: true }).click()
  const old = workspace.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Revision 1 · Original published weekend', exact: true }) })
  await old.getByRole('button', { name: 'Compare with current', exact: true }).click()
  const comparison = workspace.getByLabel('Version differences', { exact: true })
  await expect(comparison.getByText('Original published weekend', { exact: true })).toBeVisible()
  await expect(comparison.getByText('A relaxed lake weekend', { exact: true })).toBeVisible()
  expect(negotiation.matching('GET', '/trips/trip-a/shared-plan/compare')[0].query.get('from_revision')).toBe('1')
  expect(negotiation.matching('GET', '/trips/trip-a/shared-plan/compare')[0].query.get('to_revision')).toBe('3')
  await old.getByRole('button', { name: 'Restore this version', exact: true }).click()
  const confirmation = workspace.getByRole('alertdialog', { name: 'Restore this version', exact: true })
  expect(negotiation.count('POST', '/trips/trip-a/shared-plan/revert')).toBe(0)
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await old.getByRole('button', { name: 'Restore this version', exact: true }).click()
  await confirmation.getByRole('button', { name: 'Confirm restore', exact: true }).click()
  await expect(confirmation).toHaveCount(0)
  await expect(workspace.getByRole('heading', { name: 'Revision 4 · Original published weekend', exact: true })).toBeVisible()
  expect(negotiation.matching('POST', '/trips/trip-a/shared-plan/revert')[0].body).toEqual({ revision: 3, target_revision: 1 })
})

test('history pagination sends the last revision cursor and keeps new rows when a page overlaps', async ({ page, negotiation }) => {
  const shared = negotiation.shared.get('trip-a')!
  shared.revision = 23
  negotiation.trips[0].revision = 23
  negotiation.snapshots.get('trip-a')!.current_revision = 23
  const revisions = Array.from({ length: 23 }, (_, index) => ({
    ...structuredClone(shared), revision: 23 - index, plan: examplePlan(`Saved weekend ${23 - index}`),
  }))
  negotiation.history.set('trip-a', revisions)
  negotiation.handlers.set('GET /trips/trip-a/shared-plan/history', async (route, call) => {
    const before = Number(call.query.get('before_revision'))
    await route.fulfill({ json: { revisions: before === 0 ? revisions.slice(0, 20) : revisions.slice(19) } })
  })
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'History', exact: true }).click()
  const history = workspace.locator('.negotiation-history')
  await expect(history.getByRole('listitem')).toHaveCount(20)
  await expect(history.getByRole('listitem', { name: 'Revision 23', exact: true })).toContainText('Saved weekend 23')
  await workspace.getByRole('button', { name: 'Load earlier versions', exact: true }).click()
  await expect(history.getByRole('listitem')).toHaveCount(23)
  const requests = negotiation.matching('GET', '/trips/trip-a/shared-plan/history')
  expect(requests.map((call) => call.query.get('before_revision'))).toEqual(['0', '4'])
  expect(requests[1].query.get('limit')).toBe('20')
  await expect(history.getByRole('listitem', { name: 'Revision 23', exact: true })).toHaveCount(1)
  await expect(history.getByRole('listitem', { name: 'Revision 4', exact: true })).toHaveCount(1)
  await expect(history.getByRole('listitem', { name: 'Revision 1', exact: true })).toContainText('Saved weekend 1')
  await expect(workspace.getByRole('button', { name: 'Load earlier versions', exact: true })).toHaveCount(0)
})

test('a denied initial snapshot shows its error without exposing discussion or mutation forms', async ({ page, negotiation }) => {
  negotiation.handlers.set('GET /trips/trip-a/negotiation', async (route) => { await route.fulfill({ status: 403, json: { error: 'forbidden' } }) })
  const workspace = await openNegotiation(page)
  await expect(workspace.getByRole('alert')).toBeVisible()
  await expect(workspace.getByRole('textbox', { name: 'Message to members', exact: true })).toHaveCount(0)
  await expect(workspace.getByRole('list', { name: 'Member discussion', exact: true })).toHaveCount(0)
  await expect(workspace.getByText('Let us keep the afternoon free.', { exact: true })).toHaveCount(0)
  await expect(workspace.getByRole('button', { name: 'Send to members', exact: true })).toHaveCount(0)
  // Place and cover resolution writes are background enrichment of the already-visible plan, not member mutations.
  const automaticEnrichment = (path: string) => /^\/trips\/[^/]+\/(places\/|images\/)/.test(path)
  expect(negotiation.calls.filter((call) => ['POST', 'PUT', 'DELETE'].includes(call.method) && !automaticEnrichment(call.path))).toEqual([])
})

test('an expired polling session removes the previous negotiation and unsent input', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  await workspace.getByRole('textbox', { name: 'Message to members', exact: true }).fill('Private unsent message for this account only')
  negotiation.handlers.set('GET /trips/trip-a/negotiation', async (route) => { await route.fulfill({ status: 401, json: { error: 'unauthenticated' } }) })
  await workspace.getByRole('button', { name: 'Refresh negotiation', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Shared negotiation', exact: true })).toHaveCount(0)
  await expect(page.getByText('Let us keep the afternoon free.', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Message to members', exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))).toBeNull()
  await expect(page).toHaveURL(/\/login$/)
})

test('failed AI calls show their recorded failure, retain the prompt, and never retry automatically', async ({ page, negotiation }) => {
  negotiation.handlers.set('POST /trips/trip-a/discussion/ai', async (route) => {
    negotiation.snapshots.get('trip-a')!.ai_calls.push({ id: 'failed-ai', task: 'summary', status: 'failed', requester_id: memberId, failure_code: 'dependency_unavailable', created_at: createdAt, completed_at: createdAt })
    negotiation.touch()
    await route.fulfill({ status: 503, json: { error: 'dependency_unavailable', input_saved: true } })
  })
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const prompt = workspace.getByRole('textbox', { name: 'Question for AI', exact: true })
  await prompt.fill('Please summarize the unresolved arrival time.')
  await workspace.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await expect(workspace.getByRole('list', { name: 'AI calls', exact: true }).getByText('Call failed', { exact: true })).toBeVisible()
  await expect(prompt).toHaveValue('Please summarize the unresolved arrival time.')
  await expect(workspace.getByRole('button', { name: 'Ask AI', exact: true })).toBeEnabled()
  expect(negotiation.count('POST', '/trips/trip-a/discussion/ai')).toBe(1)
  expect(negotiation.snapshots.get('trip-a')!.messages.filter((item) => item.role === 'ai')).toEqual([])
})

test('AI proof-of-work can be cancelled without replaying the AI operation or losing the prompt', async ({ page, negotiation }) => {
  negotiation.handlers.set('POST /trips/trip-a/discussion/ai', async (route) => { await route.fulfill({ status: 403, json: { error: 'pow_required' } }) })
  negotiation.handlers.set('POST /pow/challenges', async (route) => { await route.fulfill({ json: { nonce: 'm'.repeat(64), purpose: 'ai_discussion', difficulty: 64, expires_at: new Date(Date.now() + 300000).toISOString() } }) })
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const prompt = workspace.getByRole('textbox', { name: 'Question for AI', exact: true })
  await prompt.fill('Summarize our discussion.')
  await workspace.getByRole('button', { name: 'Ask AI', exact: true }).click()
  const cancel = workspace.getByRole('button', { name: 'Cancel check', exact: true })
  await expect(cancel).toBeVisible()
  await prompt.fill('Keep this revised question after cancellation.')
  await cancel.click()
  await expect(cancel).toHaveCount(0)
  await expect(prompt).toHaveValue('Keep this revised question after cancellation.')
  await expect(workspace.getByRole('button', { name: 'Ask AI', exact: true })).toBeEnabled()
  expect(negotiation.count('POST', '/pow/challenges')).toBe(1)
  expect(negotiation.count('POST', '/trips/trip-a/discussion/ai')).toBe(1)
})

test('the English workspace fits narrow screens, supports keyboard tabs, and switches to Chinese', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  snapshot.candidates = [exampleCandidate()]
  snapshot.proposals = [exampleProposal({ status: 'pending', author_id: otherMemberId, plan: examplePlan('A shared café suggestion') })]
  const workspace = await openNegotiation(page)
  const discussion = workspace.getByRole('tab', { name: 'Discussion', exact: true })
  await discussion.focus()
  await discussion.press('ArrowRight')
  await expect(workspace.getByRole('tab', { name: 'Decisions', exact: true })).toBeFocused()
  await expect(workspace.getByRole('tab', { name: 'Decisions', exact: true })).toHaveAttribute('aria-selected', 'true')
  await mkdir('output/playwright', { recursive: true })
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (width !== 390) await page.screenshot({ path: `output/playwright/m3-decisions-${width}.png`, fullPage: true })
  }
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('zh-CN')
  await expect(page.getByRole('region', { name: '共同协商', exact: true }).getByRole('tab', { name: '协商决策', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '共同协商', exact: true }).getByRole('button', { name: '添加需求', exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
})

test('the default assistant chat previews only changed rows and keeps publishing separate from applying', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Hokkaido winter')
  base.end_date = '2026-11-08'
  base.activities.push({ start: '2026-11-08T09:30:00+08:00', end: '2026-11-08T10:30:00+08:00', location: 'Nijo Market', description: 'Breakfast market.', transport: 'Walk' })
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  const before = negotiation.shared.get('trip-a')!.revision
  negotiation.handlers.set('POST /trips/trip-a/assistant/plan', async (route, call) => {
    const body = call.body as Schema['PlanAssistantRequest']
    expect(body.instruction).toContain('market')
    expect(body.base_proposal_id).toBeUndefined()
    const next = structuredClone(base)
    next.activities[1] = { ...next.activities[1], start: '2026-11-08T12:00:00+08:00', end: '2026-11-08T13:00:00+08:00' }
    const proposal = exampleProposal({ id: 'proposal-market', source: 'ai', plan: next })
    snapshot.proposals.push(proposal)
    negotiation.touch('trip-a')
    await route.fulfill({ status: 201, json: proposal })
  })

  const workspace = await openNegotiation(page)
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await expect(input).toBeVisible()
  await expect(workspace.getByText('Only you can see this suggestion until you confirm and share it.', { exact: true })).toBeVisible()
  await input.fill('Move the market to midday on day two.')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()

  const card = workspace.getByRole('article', { name: 'Change preview', exact: true })
  await expect(card).toBeVisible()
  await expect(card.getByText('Day 2: Nijo Market moved from 09:30–10:30 to 12:00–13:00.', { exact: true })).toBeVisible()
  await expect(card.getByRole('textbox', { name: 'Plan title', exact: true })).toHaveCount(0)
  await expect(card.getByRole('button', { name: 'Apply suggestion', exact: true })).toHaveCount(0)

  await card.getByRole('button', { name: 'Confirm and share suggestion', exact: true }).click()
  await expect(card.getByText(/Public · Pending/)).toBeVisible()
  await expect(card.getByRole('button', { name: 'Apply suggestion', exact: true })).toBeVisible()
  expect(negotiation.shared.get('trip-a')!.revision).toBe(before)
})

test('continuing a private suggestion sends the draft id and replaces the old draft', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Hokkaido winter')
  base.end_date = '2026-11-08'
  base.activities.push({ start: '2026-11-08T09:30:00+08:00', end: '2026-11-08T10:30:00+08:00', location: 'Nijo Market', description: 'Breakfast market.', transport: 'Walk' })
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  let round = 0
  negotiation.handlers.set('POST /trips/trip-a/assistant/plan', async (route, call) => {
    const body = call.body as Schema['PlanAssistantRequest']
    round++
    if (round === 1) expect(body.base_proposal_id).toBeUndefined()
    else expect(body.base_proposal_id).toBe('proposal-market')
    const next = structuredClone(base)
    next.activities[1] = { ...next.activities[1], start: round === 1 ? '2026-11-08T12:00:00+08:00' : '2026-11-08T13:00:00+08:00', end: round === 1 ? '2026-11-08T13:00:00+08:00' : '2026-11-08T14:00:00+08:00' }
    const proposal = exampleProposal({ id: round === 1 ? 'proposal-market' : 'proposal-market-2', source: 'ai', plan: next })
    snapshot.proposals.push(proposal)
    negotiation.touch('trip-a')
    await route.fulfill({ status: 201, json: proposal })
  })

  const workspace = await openNegotiation(page)
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await input.fill('Move the market to midday on day two.')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()
  const first = workspace.getByRole('article', { name: 'Change preview', exact: true })
  await expect(first.getByText(/Day 2: Nijo Market moved/)).toBeVisible()
  await first.getByRole('button', { name: 'Keep adjusting', exact: true }).click()
  await expect(workspace.getByText('Adjusting your previous private suggestion.', { exact: true })).toBeVisible()
  await input.fill('Make it one hour later again.')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()
  await expect(workspace.getByRole('article', { name: 'Change preview', exact: true })).toHaveCount(1)
  await expect.poll(() => snapshot.proposals.find((item) => item.id === 'proposal-market')?.status).toBe('withdrawn')
})

test('a failed AI request keeps the input and manual editing continues from the private draft', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Hokkaido winter')
  base.end_date = '2026-11-08'
  base.activities.push({ start: '2026-11-08T09:30:00+08:00', end: '2026-11-08T10:30:00+08:00', location: 'Nijo Market', description: 'Breakfast market.', transport: 'Walk' })
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  let calls = 0
  negotiation.handlers.set('POST /trips/trip-a/assistant/plan', async (route) => {
    calls++
    if (calls === 1) {
      const draft = structuredClone(base)
      draft.title = 'AI private suggestion'
      draft.activities[1] = { ...draft.activities[1], start: '2026-11-08T12:00:00+08:00', end: '2026-11-08T13:00:00+08:00' }
      const proposal = exampleProposal({ id: 'proposal-draft', source: 'ai', plan: draft })
      snapshot.proposals.push(proposal)
      negotiation.touch('trip-a')
      await route.fulfill({ status: 201, json: proposal })
      return
    }
    await route.fulfill({ status: 503, json: { error: 'dependency unavailable' } })
  })

  const workspace = await openNegotiation(page)
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await input.fill('Move the market to midday on day two.')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()
  await expect(workspace.getByRole('article', { name: 'Change preview', exact: true })).toBeVisible()

  await input.fill('Make the afternoon lighter too.')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()
  await expect(workspace.getByText('AI could not finish this change. Your input is kept; retry or switch to manual editing.', { exact: true })).toBeVisible()
  await expect(input).toHaveValue('Make the afternoon lighter too.')

  await workspace.getByRole('button', { name: 'Switch to manual', exact: true }).click()
  const editor = workspace.getByRole('form', { name: 'Suggest plan changes', exact: true })
  await expect(editor).toBeVisible()
  await expect(editor.getByRole('textbox', { name: 'Plan title', exact: true })).toHaveValue('AI private suggestion')
  await editor.getByRole('textbox', { name: 'Plan title', exact: true }).fill('AI private suggestion, edited by hand')
  await editor.getByRole('button', { name: 'Save private suggestion', exact: true }).click()
  await expect(workspace.getByRole('article', { name: 'Change preview', exact: true })).toHaveCount(1)
  await expect(workspace.getByRole('button', { name: 'Confirm and share suggestion', exact: true }).last()).toBeVisible()
})

test('a vague request asks one clarifying question and offers a decision', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await input.fill('改一下')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()
  await expect(workspace.getByText('Which day or activity should change? For example: no early start on day two; move the market to midday.', { exact: true })).toBeVisible()
  expect(negotiation.count('POST', '/trips/trip-a/assistant/plan')).toBe(0)
  await expect(workspace.getByRole('button', { name: 'You decide', exact: true }).first()).toBeVisible()
})

test('a generic request with several matching rows asks which one before calling AI', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Two markets')
  base.end_date = '2026-11-08'
  base.activities = [
    { start: '2026-11-07T09:30:00+08:00', end: '2026-11-07T11:00:00+08:00', location: '西湖市场', description: 'Breakfast.', transport: 'Walk' },
    { start: '2026-11-08T09:30:00+08:00', end: '2026-11-08T11:00:00+08:00', location: 'Nijo Market 海鲜市场', description: 'Lunch.', transport: 'Walk' },
  ]
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  const workspace = await openNegotiation(page)
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await input.fill('把市场挪到中午')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()
  await expect(workspace.getByText(/Which activity do you mean\?/)).toBeVisible()
  expect(negotiation.count('POST', '/trips/trip-a/assistant/plan')).toBe(0)
})

test('a uniquely named replacement edits that row without asking which activity', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Hokkaido winter')
  base.timezone = 'Asia/Tokyo'
  base.start_date = '2026-11-07'
  base.end_date = '2026-11-08'
  base.activities = [
    { start: '2026-11-08T09:30:00+09:00', end: '2026-11-08T12:00:00+09:00', location: '札幌・大通公园', description: 'Morning walk.', transport: 'Walk' },
    { start: '2026-11-08T13:30:00+09:00', end: '2026-11-08T17:00:00+09:00', location: '白色恋人公园（西区）', description: 'Chocolate factory.', transport: 'Metro' },
  ]
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  negotiation.handlers.set('POST /trips/trip-a/assistant/plan', async (route, call) => {
    const body = call.body as Schema['PlanAssistantRequest']
    expect(body.instruction).toContain('白色恋人公园（西区）')
    expect(body.instruction).toContain('保留原来的日期和时段')
    const next = structuredClone(base)
    next.activities[1] = { ...next.activities[1], location: '円山公園（中央区）' }
    const proposal = exampleProposal({ id: 'proposal-replace', source: 'ai', plan: next, confirmed_assumptions: [] })
    snapshot.proposals.push(proposal)
    negotiation.touch('trip-a')
    await route.fulfill({ status: 201, json: proposal })
  })

  const workspace = await openNegotiation(page)
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await input.fill('帮我把白色恋人公园换成附近别的景点')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()

  await expect(workspace.getByText(/Which activity do you mean\?/)).toHaveCount(0)
  const card = workspace.getByRole('article', { name: 'Change preview', exact: true })
  await expect(card.getByText('Day 2: place changed from “白色恋人公园（西区）” to “円山公園（中央区）”.', { exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Confirm and share suggestion', exact: true })).toBeEnabled()
  expect(negotiation.count('POST', '/trips/trip-a/assistant/plan')).toBe(1)
})

test('a suggestion identical to the current plan cannot be shared', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Hokkaido winter')
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  negotiation.handlers.set('POST /trips/trip-a/assistant/plan', async (route) => {
    const proposal = exampleProposal({ id: 'proposal-same', source: 'ai', plan: structuredClone(base), confirmed_assumptions: [] })
    snapshot.proposals.push(proposal)
    negotiation.touch('trip-a')
    await route.fulfill({ status: 201, json: proposal })
  })

  const workspace = await openNegotiation(page)
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await input.fill('帮我把West Lake换成附近别的景点')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()

  const card = workspace.getByRole('article', { name: 'Change preview', exact: true })
  await expect(card.getByText('This suggestion matches the current plan; there is nothing to publish.', { exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Confirm and share suggestion', exact: true })).toBeDisabled()
})

test('applying a published suggestion from the chat opens one dialog and applies it once', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Hokkaido winter')
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  const before = negotiation.shared.get('trip-a')!.revision

  const workspace = await openNegotiation(page)
  await workspace.getByRole('button', { name: 'Edit manually', exact: true }).click()
  const editor = workspace.getByRole('form', { name: 'Suggest plan changes', exact: true })
  await editor.getByRole('textbox', { name: 'Plan title', exact: true }).fill('Manual replacement')
  await editor.getByRole('button', { name: 'Save private suggestion', exact: true }).click()

  const card = workspace.getByRole('article', { name: 'Change preview', exact: true })
  await card.getByRole('button', { name: 'Confirm and share suggestion', exact: true }).click()
  await expect(card.getByText(/^Public · Pending/)).toBeVisible()
  await card.getByRole('button', { name: 'Apply suggestion', exact: true }).click()

  await expect(page.locator('dialog[open]')).toHaveCount(1)
  const dialog = page.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  await dialog.getByRole('button', { name: 'Confirm apply', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(card.getByText(/^Applied/)).toBeVisible()
  expect(negotiation.shared.get('trip-a')!.revision).toBe(before + 1)
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(1)
})

test('the AI composer shows a travel animation until the request returns', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Hokkaido winter')
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  const pending = negotiation.hold('POST', '/trips/trip-a/assistant/plan')

  const workspace = await openNegotiation(page)
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await input.fill('Move the market to midday on day two.')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()
  await expect(workspace.getByText('Turning your ideas into the itinerary…', { exact: true })).toBeVisible()

  await pending.respond(exampleProposal({ id: 'proposal-travel', source: 'ai', plan: examplePlan('A changed plan') }), 201)
  await expect(workspace.getByText('Turning your ideas into the itinerary…', { exact: true })).toHaveCount(0)
  await expect(workspace.getByRole('article', { name: 'Change preview', exact: true })).toBeVisible()
})

test('continuing a suggestion uses the change-specific travel animation', async ({ page, negotiation }) => {
  const snapshot = negotiation.snapshots.get('trip-a')!
  const base = examplePlan('Hokkaido winter')
  snapshot.current_plan = base
  negotiation.shared.get('trip-a')!.plan = base
  snapshot.proposals = [exampleProposal({ id: 'proposal-existing', source: 'ai', plan: examplePlan('Current private draft') })]
  const pending = negotiation.hold('POST', '/trips/trip-a/assistant/plan')

  const workspace = await openNegotiation(page)
  const card = workspace.getByRole('article', { name: 'Change preview', exact: true })
  await card.getByRole('button', { name: 'Keep adjusting', exact: true }).click()
  const input = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await input.fill('Make the afternoon a little earlier.')
  await workspace.getByRole('button', { name: 'Send to AI', exact: true }).click()
  await expect(workspace.getByText('Putting this change together…', { exact: true })).toBeVisible()

  await pending.respond(exampleProposal({ id: 'proposal-next', source: 'ai', plan: examplePlan('Next private draft') }), 201)
  await expect(workspace.getByText('Putting this change together…', { exact: true })).toHaveCount(0)
})
