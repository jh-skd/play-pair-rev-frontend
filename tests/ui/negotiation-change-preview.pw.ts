import { test, expect, exampleProposal, openNegotiation, otherMemberId } from './negotiation-fixture'

test('a suggestion shows the old and proposed place before the author explicitly applies it', async ({ page, negotiation }) => {
  const current = negotiation.snapshots.get('trip-a')!.current_plan
  const proposed = structuredClone(current)
  proposed.activities[0].location = 'Riverside café'
  negotiation.snapshots.get('trip-a')!.proposals = [exampleProposal({ status: 'pending', plan: proposed })]
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const proposal = workspace.getByRole('article', { name: proposed.title, exact: true })
  const preview = proposal.getByRole('region', { name: 'Plan change preview', exact: true })
  await expect(preview.locator('.plan-change')).toHaveCount(1)
  await expect(preview.locator('.plan-change-before')).toContainText('West Lake')
  await expect(preview.locator('.plan-change-after')).toContainText('Riverside café')
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(0)
  await proposal.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  const confirmation = proposal.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  await expect(confirmation.getByRole('region', { name: 'Plan change preview', exact: true })).toContainText('Riverside café')
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(0)
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(negotiation.shared.get('trip-a')!.plan.activities[0].location).toBe('West Lake')
})

test('another member can read a proposal comparison without gaining author apply controls', async ({ page, negotiation }) => {
  const proposed = structuredClone(negotiation.snapshots.get('trip-a')!.current_plan)
  proposed.activities[0].location = 'Quiet garden'
  negotiation.snapshots.get('trip-a')!.proposals = [exampleProposal({ status: 'pending', author_id: otherMemberId, plan: proposed })]
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const proposal = workspace.getByRole('article', { name: proposed.title, exact: true })
  await expect(proposal.getByRole('region', { name: 'Plan change preview', exact: true })).toContainText('Quiet garden')
  await expect(proposal.getByRole('button', { name: 'Apply suggestion', exact: true })).toHaveCount(0)
  await expect(proposal.getByRole('button', { name: 'Withdraw suggestion', exact: true })).toHaveCount(0)
})

test('quick preferences preserve typed needs and only submit through the existing requirement action', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const input = workspace.getByRole('textbox', { name: 'Requirement text', exact: true })
  await input.fill('Keep time for a short rest')
  const chip = workspace.getByRole('button', { name: 'Leave time for photos', exact: true })
  await chip.focus()
  await page.keyboard.press('Enter')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('Keep time for a short rest；Leave time for photos')
  expect(negotiation.count('POST', '/trips/trip-a/requirements')).toBe(0)
  await workspace.getByRole('button', { name: 'Add requirement', exact: true }).click()
  expect(negotiation.matching('POST', '/trips/trip-a/requirements')[0].body).toEqual({ strength: 'soft', text: 'Keep time for a short rest；Leave time for photos' })
  await expect(input).toHaveValue('')
})

test('history comparison renders server differences as precise money and local times', async ({ page, negotiation }) => {
  negotiation.handlers.set('GET /trips/trip-a/shared-plan/compare', async (route) => {
    await route.fulfill({ json: {
      trip_id: 'trip-a', from_revision: 1, to_revision: 3,
      differences: [
        { path: '/budget/total_minor', change: 'changed', before: 120099, after: 130001 },
        { path: '/activities/0/start', change: 'changed', before: '2026-11-07T01:00:00Z', after: '2026-11-07T02:00:00Z' },
      ],
    } })
  })
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'History', exact: true }).click()
  const original = workspace.getByRole('listitem', { name: 'Revision 1', exact: true })
  await original.getByRole('button', { name: 'Compare with current', exact: true }).click()
  const comparison = workspace.getByLabel('Version differences', { exact: true })
  await expect(comparison.locator('.plan-change-before').first()).toContainText('1,200.99')
  await expect(comparison.locator('.plan-change-after').first()).toContainText('1,300.01')
  await expect(comparison).toContainText('09:00 · Asia/Shanghai')
  await expect(comparison).toContainText('10:00 · Asia/Shanghai')
  await expect(comparison).not.toContainText('total_minor')
  await expect(comparison).not.toContainText('/activities/')
})

test('an apply response without a newer revision retains the confirmation and the current plan', async ({ page, negotiation }) => {
  const proposed = structuredClone(negotiation.snapshots.get('trip-a')!.current_plan)
  proposed.activities[0].location = 'Riverside café'
  negotiation.snapshots.get('trip-a')!.proposals = [exampleProposal({ status: 'pending', plan: proposed })]
  negotiation.handlers.set('POST /trips/trip-a/plan-proposals/proposal-example/apply', (route) => route.fulfill({ json: negotiation.shared.get('trip-a')! }))
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const proposal = workspace.getByRole('article', { name: proposed.title, exact: true })
  await proposal.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  const confirmation = proposal.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  await confirmation.getByRole('button', { name: 'Confirm apply', exact: true }).click()
  await expect(confirmation.getByRole('alert')).toHaveText('The plan update could not be confirmed. Refresh and review it before deciding whether to retry.')
  await expect(confirmation.getByRole('region', { name: 'Plan change preview', exact: true })).toContainText('Riverside café')
  expect(negotiation.shared.get('trip-a')!.revision).toBe(3)
  expect(negotiation.shared.get('trip-a')!.plan.activities[0].location).toBe('West Lake')
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')).toBe(1)
})

test('a restore response without a newer revision retains the historical target confirmation', async ({ page, negotiation }) => {
  negotiation.handlers.set('POST /trips/trip-a/shared-plan/revert', (route) => route.fulfill({ json: negotiation.shared.get('trip-a')! }))
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'History', exact: true }).click()
  await workspace.getByRole('listitem', { name: 'Revision 1', exact: true }).getByRole('button', { name: 'Restore this version', exact: true }).click()
  const confirmation = workspace.getByRole('alertdialog', { name: 'Restore this version', exact: true })
  await confirmation.getByRole('button', { name: 'Confirm restore', exact: true }).click()
  await expect(confirmation.getByRole('alert')).toHaveText('The plan update could not be confirmed. Refresh and review it before deciding whether to retry.')
  await expect(confirmation).toContainText('Target revision 1')
  expect(negotiation.shared.get('trip-a')!.revision).toBe(3)
  expect(negotiation.shared.get('trip-a')!.plan.title).toBe('A relaxed lake weekend')
  expect(negotiation.count('POST', '/trips/trip-a/shared-plan/revert')).toBe(1)
})

test('a late successful write never rolls negotiation back after a newer poll', async ({ page, negotiation }) => {
  await page.clock.install()
  const snapshot = negotiation.snapshots.get('trip-a')!
  const proposed = structuredClone(snapshot.current_plan)
  proposed.activities[0].location = 'Riverside café'
  snapshot.proposals = [exampleProposal({ status: 'pending', plan: proposed })]
  const workspace = await openNegotiation(page)
  const apply = negotiation.hold('POST', '/trips/trip-a/plan-proposals/proposal-example/apply')
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const proposal = workspace.getByRole('article', { name: proposed.title, exact: true })
  await proposal.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  const confirmation = proposal.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  await confirmation.getByRole('button', { name: 'Confirm apply', exact: true }).click()
  await apply.requested

  const newer = { ...negotiation.shared.get('trip-a')!, revision: 5, plan: { ...proposed, title: 'A newer member plan' } }
  negotiation.shared.set('trip-a', newer)
  Object.assign(snapshot, { current_revision: 5, current_plan: newer.plan })
  negotiation.touch()
  await page.clock.fastForward(4100)
  await expect(page.getByRole('heading', { level: 1, name: 'A newer member plan', exact: true })).toBeVisible()
  negotiation.handlers.set('GET /trips/trip-a/negotiation', (route) => route.fulfill({ status: 204 }))
  const beforeAcknowledgement = negotiation.count('GET', '/trips/trip-a/negotiation')
  await apply.respond({ ...newer, revision: 4, plan: proposed })
  await expect(confirmation).toHaveCount(0)
  await expect.poll(() => negotiation.count('GET', '/trips/trip-a/negotiation')).toBeGreaterThan(beforeAcknowledgement)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const reference = workspace.getByRole('combobox', { name: 'Reference', exact: true })
  await expect(reference.getByRole('option', { name: 'Current revision 5', exact: true })).toHaveCount(1)
  await expect(reference.getByRole('option', { name: 'Current revision 4', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: 'A newer member plan', exact: true })).toBeVisible()
})
