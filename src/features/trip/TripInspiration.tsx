import { useId, useState, type FormEvent } from 'react'
import { BookOpenText, ExternalLink, Lightbulb, Plus, Search, Trash2 } from 'lucide-react'
import type { PlanDraft } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import {
  inspirationBrand, isHttpUrl, loadSavedInspiration, normalizeUrl, planSourceCards, saveSavedInspiration,
  savedSource, searchIdeas, seasonLabel, tripPlaces, tripSeason,
  type InspirationSource, type SavedInspiration,
} from './trip-inspiration'
import './TripInspiration.css'

type Reference = { title: string; url: string }

export function TripInspiration({ tripId, draft, onUseReference }: {
  tripId: string
  draft: PlanDraft | null
  onUseReference: (reference: Reference) => void
}) {
  const [saved, setSaved] = useState<SavedInspiration[]>(() => loadSavedInspiration(tripId))
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [cover, setCover] = useState('')
  const [error, setError] = useState('')
  const [broken, setBroken] = useState<Set<string>>(() => new Set())
  const id = useId()
  const locale = getStoredLocale()
  const season = tripSeason(draft?.start_date ?? '')
  const { destinations } = tripPlaces(draft)
  const sources = planSourceCards(draft, saved, locale)
  const ideas = searchIdeas(draft, locale)

  function failCover(key: string) {
    setBroken((current) => new Set(current).add(key))
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanTitle = title.trim()
    const cleanUrl = url.trim()
    const cleanCover = cover.trim()
    if (!cleanTitle || !isHttpUrl(cleanUrl)) {
      setError(t('请填写标题和有效的 http(s) 链接。'))
      return
    }
    if (cleanCover && !isHttpUrl(cleanCover)) {
      setError(t('封面链接需要是有效的 http(s) 地址。'))
      return
    }
    if (saved.some((item) => normalizeUrl(item.url) === normalizeUrl(cleanUrl))) {
      setError(t('这个链接已经添加过了。'))
      return
    }
    const next = [{
      id: crypto.randomUUID(),
      title: cleanTitle,
      url: cleanUrl,
      ...(cleanCover ? { cover_url: cleanCover } : {}),
      added_at: new Date().toISOString(),
    }, ...saved]
    setSaved(next)
    saveSavedInspiration(tripId, next)
    setTitle('')
    setUrl('')
    setCover('')
    setError('')
    setAdding(false)
  }

  function remove(id: string) {
    const next = saved.filter((item) => item.id !== id)
    setSaved(next)
    saveSavedInspiration(tripId, next)
  }

  function sourceCard(item: InspirationSource, removable?: SavedInspiration) {
    const brand = inspirationBrand(item.url, locale)
    return <article className="trip-inspiration-card" key={item.key}>
      <div className="trip-inspiration-cover">
        {item.cover_url && !broken.has(item.key)
          ? <img src={item.cover_url} alt={item.title} loading="lazy" referrerPolicy="no-referrer" onError={() => failCover(item.key)} />
          : <span className="trip-inspiration-source-cover" style={{ background: brand.background, color: brand.foreground }}>
            <strong>{t(brand.label)}</strong>
            {brand.key === 'web' && <small>{brand.site}</small>}
          </span>}
      </div>
      <div className="trip-inspiration-body">
        <h4><a href={item.url} target="_blank" rel="noreferrer">{item.title}</a></h4>
        {item.excerpt && <p>{item.excerpt}</p>}
        <div className="trip-inspiration-meta">
          <span>{t(item.platform)}</span>
          <a href={item.url} target="_blank" rel="noreferrer">{t('查看原文')}<ExternalLink size={12} aria-hidden="true" /></a>
        </div>
        <div className="trip-inspiration-actions">
          <button type="button" onClick={() => onUseReference({ title: item.title, url: item.url })}>{t('作为修改参考')}</button>
          {removable && <button type="button" className="remove" aria-label={`${t('删除灵感')} ${item.title}`} onClick={() => remove(removable.id)}><Trash2 size={13} /></button>}
        </div>
      </div>
    </article>
  }

  return <div className="trip-inspiration">
    <div className="trip-inspiration-head">
      <span><Lightbulb size={16} aria-hidden="true" />{t('旅行灵感')}</span>
      <small>{[seasonLabel(season, locale), destinations.join(' / ')].filter(Boolean).join(' · ')}</small>
    </div>
    <p className="trip-board-hint">{t('根据这个行程的目的地、已安排地点和季节整理。')}</p>

    {ideas.length > 0 && <section className="trip-inspiration-section" aria-labelledby={`${id}-ideas`}>
      <h3 id={`${id}-ideas`}><Search size={14} aria-hidden="true" />{t('按这个行程去找')}<span>{ideas.length}</span></h3>
      <div className="trip-inspiration-ideas">{ideas.map((idea) => <a key={idea.id} href={idea.url} target="_blank" rel="noreferrer">{idea.label}<ExternalLink size={11} aria-hidden="true" /></a>)}</div>
      <p className="trip-inspiration-note">{t('打开搜索页后，请在平台内登录查看；结果由平台提供。')}</p>
    </section>}

    <section className="trip-inspiration-section" aria-labelledby={`${id}-sources`}>
      <h3 id={`${id}-sources`}><BookOpenText size={14} aria-hidden="true" />{t('行程中已引用的资料')}<span>{sources.length}</span></h3>
      {sources.length > 0
        ? <div className="trip-inspiration-list">{sources.map((item) => sourceCard(item))}</div>
        : <p className="trip-board-hint">{t('还没有可展示的来源。你仍可以手动添加真实链接。')}</p>}
    </section>

    <section className="trip-inspiration-section" aria-labelledby={`${id}-saved`}>
      <h3 id={`${id}-saved`}><Lightbulb size={14} aria-hidden="true" />{t('我添加的灵感')}<span>{saved.length}</span></h3>
      {!adding && <button type="button" className="trip-inspiration-add" onClick={() => { setAdding(true); setError('') }}><Plus size={14} aria-hidden="true" />{t('添加灵感')}</button>}
      {adding && <form className="trip-inspiration-form" onSubmit={add}>
        <label>{t('标题')}<input required maxLength={200} value={title} onChange={(event) => { setTitle(event.target.value); setError('') }} /></label>
        <label>{t('原文链接')}<input required type="url" maxLength={2000} placeholder="https://" value={url} onChange={(event) => { setUrl(event.target.value); setError('') }} /></label>
        <label>{t('封面图片链接（可选）')}<input type="url" maxLength={2000} placeholder="https://" value={cover} onChange={(event) => { setCover(event.target.value); setError('') }} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="trip-inspiration-form-actions">
          <button type="submit" disabled={!title.trim() || !url.trim()}>{t('保存')}</button>
          <button type="button" onClick={() => { setAdding(false); setError('') }}>{t('取消')}</button>
        </div>
      </form>}
      {saved.length > 0
        ? <div className="trip-inspiration-list">{saved.map((item) => sourceCard(savedSource(item, locale), item))}</div>
        : <p className="trip-board-hint">{t('还没有添加。浏览器无法稳定读取小红书标题和封面，请手动粘贴真实链接。')}</p>}
      <p className="trip-inspiration-note">{t('手动添加的灵感仅保存在当前浏览器，不会同步给其他成员。')}</p>
    </section>

    <p className="trip-inspiration-note">{t('自动展示当前行程已引用的资料；小红书等原帖的标题和封面需要手动添加。')}</p>
  </div>
}
