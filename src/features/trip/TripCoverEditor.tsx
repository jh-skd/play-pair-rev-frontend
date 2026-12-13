import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ImagePlus, Trash2, X } from 'lucide-react'
import type { TripCover as RemoteCover } from '../../domain'
import { translate as t } from '../../i18n'
import { api } from '../../lib/api'
import { loadTripCover, prepareCoverFile, removeTripCover, saveTripCover, type CoverSourceType } from './trip-cover'
import './TripCoverEditor.css'

export function TripCoverEditor({ tripId, token, remote, onSaved }: { tripId: string; token?: string; remote?: RemoteCover | null; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [dataUrl, setDataUrl] = useState('')
  const [sourceType, setSourceType] = useState<CoverSourceType>('self')
  const [sourceName, setSourceName] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')
  const [author, setAuthor] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const local = loadTripCover(tripId)
  const existing = Boolean(remote || local)

  useEffect(() => {
    const element = dialog.current
    if (!open || !element) return
    element.showModal()
    return () => element.close()
  }, [open])

  function openDialog() {
    setSourceType(remote?.source_type ?? local?.sourceType ?? 'self')
    setSourceName(remote?.source_name ?? local?.sourceName ?? '')
    setSourceUrl(remote?.source_url ?? local?.sourceUrl ?? '')
    setAuthor(remote?.author ?? local?.author ?? '')
    setError('')
    setDataUrl('')
    setOpen(true)
  }

  function reset() {
    setOpen(false)
    setError('')
    setDataUrl('')
  }

  async function choose(file: File | undefined) {
    if (!file) return
    setError('')
    setBusy(true)
    try {
      setDataUrl(await prepareCoverFile(file))
    } catch {
      setError(t('图片无法读取或压缩后仍然过大，请换一张较小的图片。'))
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dataUrl) {
      setError(t('请先选择一张图片。'))
      return
    }
    const name = sourceType === 'self' ? (sourceName.trim() || t('本人拍摄')) : sourceName.trim()
    const url = sourceUrl.trim()
    if (sourceType === 'third_party' && !/^https?:\/\//i.test(url)) {
      setError(t('第三方图片必须填写以 http(s) 开头的原文链接。'))
      return
    }
    if (sourceType === 'self' && url && !/^https?:\/\//i.test(url)) {
      setError(t('原文链接需要以 http(s) 开头。'))
      return
    }
    const localSaved = saveTripCover(tripId, { dataUrl, sourceType, sourceName: name, sourceUrl: url, author: author.trim() })
    let remoteSaved = false
    if (token) {
      try {
        const contentType = dataUrl.startsWith('data:image/png') ? 'image/png' : dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'
        await api.saveTripCover(token, tripId, {
          image_data: dataUrl.slice(dataUrl.indexOf(',') + 1),
          content_type: contentType,
          source_type: sourceType,
          source_name: name,
          author: author.trim(),
          ...(url ? { source_url: url } : {}),
        })
        remoteSaved = true
      } catch {
        remoteSaved = false
      }
    }
    if (!localSaved && !remoteSaved) {
      setError(t('封面保存失败，可能是图片过大或浏览器存储空间不足。'))
      return
    }
    onSaved()
    if (token && !remoteSaved) {
      setError(t('已保存在当前浏览器，但未能同步到服务器；其他成员暂时看不到。'))
      return
    }
    reset()
  }

  async function remove() {
    removeTripCover(tripId)
    if (token) {
      try { await api.deleteTripCover(token, tripId) } catch { /* Local cover is still removed. */ }
    }
    onSaved()
    reset()
  }

  return <>
    <button type="button" className="cover-edit-button" onClick={openDialog}><ImagePlus size={14} />{t('设置封面')}</button>
    {open && <dialog ref={dialog} className="cover-dialog" aria-label={t('设置行程封面')} onCancel={(event) => { event.preventDefault(); reset() }}>
      <div className="dialog-heading"><div><span className="eyebrow">{t('行程封面')}</span><h2>{t('设置封面')}</h2></div><button type="button" className="icon-button subtle" aria-label={t('关闭')} onClick={reset}><X size={19} /></button></div>
      <form onSubmit={(event) => void submit(event)}>
        <label className="cover-file">{t('选择图片')}<input type="file" accept="image/*" onChange={(event) => void choose(event.target.files?.[0])} /></label>
        {dataUrl && <img className="cover-preview" src={dataUrl} alt={t('封面预览')} />}
        <fieldset className="cover-source-type">
          <legend>{t('图片来源')}</legend>
          <label><input type="radio" name="cover-source" checked={sourceType === 'self'} onChange={() => { setSourceType('self'); setSourceName('') }} />{t('本人拍摄')}</label>
          <label><input type="radio" name="cover-source" checked={sourceType === 'third_party'} onChange={() => setSourceType('third_party')} />{t('第三方图片')}</label>
        </fieldset>
        <label>{sourceType === 'self' ? t('来源名称（可选）') : t('来源名称')}<input value={sourceName} maxLength={80} onChange={(event) => setSourceName(event.target.value)} placeholder={sourceType === 'self' ? t('本人拍摄') : t('例如：某网站 / 某机构')} /></label>
        <label>{sourceType === 'self' ? t('原文链接（可选）') : t('原文链接')}<input type="url" value={sourceUrl} maxLength={500} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://…" /></label>
        <label>{t('作者（可选）')}<input value={author} maxLength={80} onChange={(event) => setAuthor(event.target.value)} placeholder={t('摄影师或机构')} /></label>
        <p className="cover-hint">{t('本人拍摄可以不填原文链接；第三方图片必须填写来源名称和原文链接。请勿使用无法核实的图片。')}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          {existing && <button type="button" className="button-danger" onClick={() => void remove()}><Trash2 size={15} />{t('移除封面')}</button>}
          <button type="button" className="button-secondary" onClick={reset}>{t('取消')}</button>
          <button type="submit" className="button-primary" disabled={busy || !dataUrl}>{busy ? t('处理中…') : t('保存封面')}</button>
        </div>
      </form>
    </dialog>}
  </>
}
