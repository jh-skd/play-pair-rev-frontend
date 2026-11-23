import { test, expect, discussionMessage, exampleCandidate, openNegotiation } from './negotiation-fixture'

test('member message acknowledgement clears pending feedback before a slow snapshot refresh', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const post = negotiation.hold('POST', '/trips/trip-a/discussion/messages')
  const refresh = negotiation.hold('GET', '/trips/trip-a/negotiation')
  const composer = workspace.getByRole('textbox', { name: 'Message to members', exact: true })
  const reference = workspace.getByRole('combobox', { name: 'Reference', exact: true })
  await reference.selectOption('revision:3')
  await composer.fill('Let us meet at the station.')
  await workspace.getByRole('button', { name: 'Send to members', exact: true }).click()
  await post.requested
  await expect(composer).toHaveValue('')
  await expect(workspace.getByLabel('Unconfirmed message', { exact: true })).toContainText('Let us meet at the station.')
  await composer.fill('A separate draft for later.')
  const created = discussionMessage(13, 'Let us meet at the station.')
  await post.respond(created, 201)
  await refresh.requested
  await expect(workspace.getByLabel('Unconfirmed message', { exact: true })).toHaveCount(0)
  await expect(workspace.getByRole('button', { name: 'Send to members', exact: true })).toBeEnabled()
  await expect(composer).toHaveValue('A separate draft for later.')
  await expect(reference).toHaveValue('revision:3')
  await expect(workspace.getByRole('list', { name: 'Member discussion', exact: true }).getByText(created.content, { exact: true })).toHaveCount(1)
  await refresh.respond({ ...negotiation.snapshots.get('trip-a')!, messages: [...negotiation.snapshots.get('trip-a')!.messages, created] })
  expect(negotiation.count('POST', '/trips/trip-a/discussion/messages')).toBe(1)
})

for (const scenario of [
  { name: 'clears the original reference when the next draft is untouched', nextReference: null, expectedReference: '' },
  { name: 'preserves a reference selected for the next draft before typing', nextReference: 'candidate:candidate-lake', expectedReference: 'candidate:candidate-lake' },
]) {
  test(`a confirmed member message ${scenario.name}`, async ({ page, negotiation }) => {
    negotiation.snapshots.get('trip-a')!.candidates = [exampleCandidate()]
    const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
    const post = negotiation.hold('POST', '/trips/trip-a/discussion/messages')
    const composer = workspace.getByRole('textbox', { name: 'Message to members', exact: true })
    const reference = workspace.getByRole('combobox', { name: 'Reference', exact: true })
    await reference.selectOption('revision:3')
    await composer.fill('This message refers to revision three.')
    await workspace.getByRole('button', { name: 'Send to members', exact: true }).click()
    await post.requested
    if (scenario.nextReference !== null) await reference.selectOption(scenario.nextReference)
    await post.respond(discussionMessage(13, 'This message refers to revision three.'), 201)
    await expect(workspace.getByLabel('Unconfirmed message', { exact: true })).toHaveCount(0)
    await expect(composer).toHaveValue('')
    await expect(reference).toHaveValue(scenario.expectedReference)
    expect(negotiation.count('POST', '/trips/trip-a/discussion/messages')).toBe(1)
  })
}

test('a failed snapshot after a confirmed member message does not restore or resend it', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const refresh = negotiation.hold('GET', '/trips/trip-a/negotiation')
  const composer = workspace.getByRole('textbox', { name: 'Message to members', exact: true })
  await composer.fill('This message was accepted by the server.')
  await workspace.getByRole('button', { name: 'Send to members', exact: true }).click()
  await refresh.requested
  await refresh.respond({ error: 'dependency_unavailable' }, 503)
  await expect(workspace.getByRole('alert')).toBeVisible()
  await expect(composer).toHaveValue('')
  await expect(workspace.locator('.message-recovery')).toHaveCount(0)
  await expect(workspace.getByRole('list', { name: 'Member discussion', exact: true }).getByText('This message was accepted by the server.', { exact: true })).toHaveCount(1)
  expect(negotiation.count('POST', '/trips/trip-a/discussion/messages')).toBe(1)
})

test('a failed member POST restores its content without waiting for the snapshot read', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const post = negotiation.hold('POST', '/trips/trip-a/discussion/messages')
  const refresh = negotiation.hold('GET', '/trips/trip-a/negotiation')
  const composer = workspace.getByRole('textbox', { name: 'Message to members', exact: true })
  const reference = workspace.getByRole('combobox', { name: 'Reference', exact: true })
  await reference.selectOption('revision:3')
  await composer.fill('Keep this failed member message.')
  await workspace.getByRole('button', { name: 'Send to members', exact: true }).click()
  await post.requested
  await expect(composer).toHaveValue('')
  await post.respond({ error: 'internal_server_error' }, 500)
  await refresh.requested
  await expect(composer).toHaveValue('Keep this failed member message.')
  await expect(reference).toHaveValue('revision:3')
  await expect(workspace.getByRole('button', { name: 'Send to members', exact: true })).toBeEnabled()
  await refresh.respond(negotiation.snapshots.get('trip-a')!)
  expect(negotiation.count('POST', '/trips/trip-a/discussion/messages')).toBe(1)
})

test('a failed member message keeps a newer draft and restores its original revision after the shared plan advances', async ({ page, negotiation }) => {
  negotiation.snapshots.get('trip-a')!.candidates = [exampleCandidate()]
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const post = negotiation.hold('POST', '/trips/trip-a/discussion/messages')
  const refresh = negotiation.hold('GET', '/trips/trip-a/negotiation')
  const composer = workspace.getByRole('textbox', { name: 'Message to members', exact: true })
  const reference = workspace.getByRole('combobox', { name: 'Reference', exact: true })
  await reference.selectOption('revision:3')
  await composer.fill('The original member message.')
  await workspace.getByRole('button', { name: 'Send to members', exact: true }).click()
  await post.requested
  expect(negotiation.matching('POST', '/trips/trip-a/discussion/messages')[0].body).toEqual({ content: 'The original member message.', reference_type: 'revision', reference_id: '3' })
  await composer.fill('The newer member draft.')
  await reference.selectOption('candidate:candidate-lake')
  await post.respond({ error: 'internal_server_error' }, 500)
  await refresh.requested
  const snapshot = negotiation.snapshots.get('trip-a')!
  snapshot.current_revision = 4
  negotiation.touch()
  await refresh.respond(snapshot)
  negotiation.handlers.delete('GET /trips/trip-a/negotiation')
  await expect(reference.getByRole('option', { name: 'Current revision 4', exact: true })).toHaveCount(1)
  await expect(composer).toHaveValue('The newer member draft.')
  await expect(reference).toHaveValue('candidate:candidate-lake')
  const recovery = workspace.locator('.message-recovery')
  await expect(recovery.getByText('The original member message.', { exact: true })).toBeVisible()
  const restore = recovery.getByRole('button', { name: 'Restore to composer', exact: true })
  await expect(restore).toBeDisabled()
  await composer.fill('')
  // The queued message must retain its own reference even if it changes again after failure.
  await reference.selectOption('')
  await restore.click()
  await expect(composer).toHaveValue('The original member message.')
  await expect(reference).toHaveValue('revision:3')
  await expect(reference.locator('option:checked')).toHaveText('Revision 3')
  negotiation.handlers.delete('POST /trips/trip-a/discussion/messages')
  await workspace.getByRole('button', { name: 'Send to members', exact: true }).click()
  await expect(workspace.getByRole('list', { name: 'Member discussion', exact: true }).getByText('The original member message.', { exact: true })).toHaveCount(1)
  expect(negotiation.count('POST', '/trips/trip-a/discussion/messages')).toBe(2)
  expect(negotiation.matching('POST', '/trips/trip-a/discussion/messages')[1].body).toEqual({ content: 'The original member message.', reference_type: 'revision', reference_id: '3' })
})

test('a reference selected for the next draft is not replaced by automatic failure recovery', async ({ page, negotiation }) => {
  negotiation.snapshots.get('trip-a')!.candidates = [exampleCandidate()]
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  const post = negotiation.hold('POST', '/trips/trip-a/discussion/messages')
  const composer = workspace.getByRole('textbox', { name: 'Message to members', exact: true })
  const reference = workspace.getByRole('combobox', { name: 'Reference', exact: true })
  await reference.selectOption('revision:3')
  await composer.fill('This message refers to revision three.')
  await workspace.getByRole('button', { name: 'Send to members', exact: true }).click()
  await post.requested
  await reference.selectOption('candidate:candidate-lake')
  await post.respond({ error: 'internal_server_error' }, 500)
  await expect(composer).toHaveValue('')
  await expect(reference).toHaveValue('candidate:candidate-lake')
  const recovery = workspace.locator('.message-recovery')
  await expect(recovery.getByText('This message refers to revision three.', { exact: true })).toBeVisible()
  await recovery.getByRole('button', { name: 'Restore to composer', exact: true }).click()
  await expect(composer).toHaveValue('This message refers to revision three.')
  await expect(reference).toHaveValue('revision:3')
  expect(negotiation.count('POST', '/trips/trip-a/discussion/messages')).toBe(1)
})
