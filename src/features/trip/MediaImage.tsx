import { useEffect, useMemo, useState } from 'react'
import type { ActivityCategory } from './activity-category'
import { ActivityIllustration } from './activity-illustration'
import type { MediaImage as MediaImageData, TripImage } from '../../domain'
import { translate as t } from '../../i18n'
import { api } from '../../lib/api'
import { imageQueries } from './map-locations'
import { mediaQuery } from './media-query'
import {
  bindTripImage, imageFingerprint, loadTripImageIndex,
} from './trip-image-binding'
import './MediaImage.css'

type Kind = 'place' | 'destination' | 'activity' | 'lodging'
const cache = new Map<string, MediaImageData>()
const noDestinations: string[] = []

/** Destination names such as 佛山顺德大良 can be too specific for stock search. */
function destinationQueries(value: string, city: string) {
  const full = mediaQuery(value)
  const contexts = [{ text: full, localQuery: '', city }]
  const chars = [...full]
  if (/[㐀-鿿]/.test(full) && chars.length > 4) {
    for (const length of [2, 4]) {
      const shorter = chars.slice(0, length).join('')
      if (shorter !== full && !contexts.some((context) => context.text === shorter)) {
        contexts.push({ text: shorter, localQuery: '', city })
      }
    }
  }
  return contexts
}

/** Real attributed image, with a category illustration when none can load. */
export function MediaImage({
  token,
  query,
  kind = 'place',
  alt,
  className = '',
  showSource = true,
  city,
  destinations,
  country,
  category,
  transport,
  tripId,
  subjectKey,
}: {
  token?: string
  query: string
  kind?: Kind
  alt: string
  className?: string
  showSource?: boolean
  /** City context that disambiguates same-name attractions. */
  city?: string
  /** Plan destinations used to derive a city for each named stop. */
  destinations?: string[]
  /** ISO country code that keeps stock covers inside the trip's country. */
  country?: string
  /** Category used for the illustration when no verified photo is available. */
  category?: ActivityCategory
  /** Transport text refines the transit/commute illustration. */
  transport?: string
  /** Saved-trip image binding. Without it the image is preview-only. */
  tripId?: string
  subjectKey?: string
}) {
  const trimmed = query.trim()
  const destinationsKey = (destinations ?? noDestinations).join('\u0000')
  const contexts = useMemo(() => {
    if (!trimmed) return []
    if (kind !== 'place') return destinationQueries(trimmed, city ?? '')
    const names = destinationsKey ? destinationsKey.split('\u0000') : noDestinations
    return imageQueries(trimmed, city ?? '', names)
  }, [city, destinationsKey, kind, trimmed])
  // The cover binding is shared by the home card and the plan hero, so its
  // identity must depend only on the cover subject — not on which page or
  // country hint happened to render it first.
  const fingerprint = useMemo(() => subjectKey === 'cover'
    ? imageFingerprint('destination', [{ text: trimmed, localQuery: '', city: '' }], '')
    : imageFingerprint(kind, contexts, country ?? ''), [contexts, country, kind, subjectKey, trimmed])
  const bound = Boolean(token && tripId && subjectKey && trimmed)
  const key = useMemo(
    () => `${kind}:${country ?? ''}:${contexts.map((context) => `${context.text}\u0001${context.localQuery}\u0001${context.city}`).join('\u0002')}`,
    [contexts, country, kind],
  )
  const [image, setImage] = useState<TripImage | null>(null)
  const [preview, setPreview] = useState<MediaImageData | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [retryToken, setRetryToken] = useState(0)
  const [failedUrl, setFailedUrl] = useState('')
  const unavailable = !token || !trimmed

  const noContexts = bound && !contexts.length

  useEffect(() => {
    if (unavailable || noContexts) return
    let active = true
    const controller = new AbortController()
    async function loadBound() {
      setState('loading')
      try {
        const index = await loadTripImageIndex(token!, tripId!)
        if (!active) return
        const existing = index.get(subjectKey!)
        if (existing && existing.fingerprint === fingerprint) {
          setImage(existing)
          setState('ready')
          return
        }
        if (!contexts.length) {
          setImage(null)
          setState('failed')
          return
        }
        const selected = await bindTripImage(token!, tripId!, subjectKey!, {
          kind: kind === 'destination' ? 'destination' : 'place',
          fingerprint,
          country,
          contexts,
        })
        if (!active) return
        setImage(selected)
        setState(selected ? 'ready' : 'failed')
      } catch {
        if (active) setState('failed')
      }
    }
    async function loadPreview() {
      setState('loading')
      let found: MediaImageData | null = null
      for (const context of contexts) {
        try {
          const result = await api.searchImages(token!, {
            query: context.text, kind, limit: 1, city: context.city, country,
            localQuery: context.localQuery, signal: controller.signal,
          })
          found = result.images[0] ?? null
        } catch {
          if (controller.signal.aborted) return
          found = null
        }
        if (found) break
      }
      if (!active) return
      if (found) cache.set(key, found)
      setPreview(found)
      setState(found ? 'ready' : 'failed')
    }
    void (bound ? loadBound() : loadPreview())
    return () => {
      active = false
      controller.abort()
    }
  }, [bound, contexts, country, fingerprint, kind, key, noContexts, subjectKey, token, tripId, unavailable])

  const url = bound && image
    ? `${api.assetUrl(image.image_url)}${retryToken ? `${image.image_url.includes('?') ? '&' : '?'}retry=${retryToken}` : ''}`
    : !bound && preview ? api.assetUrl(preview.image_url) : ''
  const visual = unavailable || noContexts ? 'failed' : state
  const sourceName = image?.source === 'pexels' ? 'Pexels'
    : image?.source === 'pixabay' ? 'Pixabay'
      : preview?.source === 'pexels' ? 'Pexels'
        : preview?.source === 'pixabay' ? 'Pixabay' : t('维基共享资源')
  const source = image ?? preview
  const attribution = source
    ? [sourceName, source.author && source.author !== '见来源页面' ? source.author : '', source.license && source.license !== '见来源页面' ? source.license : ''].filter(Boolean).join(' · ')
    : ''

  function imageFailed() {
    // Refresh the same bound identity once. A transient network error must not
    // drop or replace the selected picture.
    if (bound && retryToken === 0) {
      setRetryToken(1)
      return
    }
    setFailedUrl(url)
    setState('failed')
  }

  return <div className={`media-image is-${visual} ${className}`.trim()}>
    {visual === 'loading' && <span className="media-image-skeleton" role="status" aria-label={t('图片加载中')} />}
    {visual === 'ready' && source && <>
      <img
        src={url}
        alt={alt}
        loading="lazy"
        onError={() => { if (url !== failedUrl) imageFailed() }}
      />
      {showSource && <a className="media-image-source" href={source.source_page_url} target="_blank" rel="noreferrer" title={attribution} onClick={(event) => event.stopPropagation()}>{kind === 'destination' ? t('目的地通用封面') : source.verified ? t('景点照片') : t('地点示意图（未核实）')} · {sourceName}</a>}
    </>}
    {visual === 'failed' && <ActivityIllustration category={kind === 'destination' ? 'other' : category ?? 'other'} transport={transport} />}
  </div>
}
