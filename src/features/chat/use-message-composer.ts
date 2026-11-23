import { useEffect, useRef, useState, type SetStateAction } from 'react'

export type RecoverableMessage = { id: number; content: string; context: string }

/** Keep an unconfirmed submission separate from anything typed while it is in flight. */
export function useMessageComposer() {
  const [message, setDraft] = useState('')
  const [context, setDraftContext] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [recoveries, setRecoveries] = useState<RecoverableMessage[]>([])
  const [unexpectedFailure, setUnexpectedFailure] = useState(false)
  const draft = useRef('')
  const draftContext = useRef('')
  const submitting = useRef(false)
  const live = useRef(true)
  const nextRecovery = useRef(0)

  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])

  function setMessage(update: SetStateAction<string>) {
    draft.current = typeof update === 'function' ? update(draft.current) : update
    setDraft(draft.current)
  }

  function setContext(update: SetStateAction<string>) {
    draftContext.current = typeof update === 'function' ? update(draftContext.current) : update
    setDraftContext(draftContext.current)
  }

  async function submit(action: (content: string, context: string) => Promise<boolean>) {
    const original = draft.current
    const originalContext = draftContext.current
    const content = original.trim()
    if (!content || submitting.current) return
    submitting.current = true
    setMessage('')
    setPending(content)
    setUnexpectedFailure(false)
    let confirmed = false
    try {
      confirmed = await action(content, originalContext)
    } catch {
      if (live.current) setUnexpectedFailure(true)
    } finally {
      submitting.current = false
      if (live.current) {
        setPending(null)
        if (confirmed) {
          if (!draft.current && draftContext.current === originalContext) setContext('')
        } else {
          // A changed reference belongs to the next draft even before its text is entered.
          if (!draft.current && draftContext.current === originalContext) {
            setMessage(original)
            setContext(originalContext)
          } else {
            const recovery = { id: ++nextRecovery.current, content: original, context: originalContext }
            setRecoveries((current) => [...current, recovery])
          }
        }
      }
    }
  }

  function recover(id: number) {
    if (draft.current) return
    const recovery = recoveries.find((item) => item.id === id)
    if (!recovery) return
    setMessage(recovery.content)
    setContext(recovery.context)
    setRecoveries((current) => current.filter((item) => item.id !== id))
  }

  return { message, setMessage, context, setContext, pending, recoveries, unexpectedFailure, submit, recover }
}
