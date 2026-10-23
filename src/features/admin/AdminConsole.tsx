import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Copy, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react'
import type { components } from '../../api/openapi'
import { api, ApiError } from '../../lib/api'
import { getStoredLocale, translate as t } from '../../i18n'
import './AdminConsole.css'

type Code = components['schemas']['RegistrationCode']
type AIConfig = components['schemas']['AIConfig']
type Audit = components['schemas']['AdminAuditEvent']
type Props = {
  token: string
  onUnauthorized: () => void
  onAIConfigChange?: (enabled: boolean) => void
}

const codeLabels = { available: '可用', consumed: '已使用', revoked: '已撤销', expired: '已过期' }
const configLabels: Record<keyof AIConfig, string> = {
  ai_enabled: '启用 AI 讨论', account_daily: '每账号每日讨论额度', global_daily: '全站每日讨论额度',
  model_calls: '单次模型调用上限', search_calls: '单次搜索调用上限',
  pow_mode: 'PoW 模式', pow_difficulty_bits: 'PoW 难度（位）',
}

function dateText(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? t('时间不可用') : new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(date)
}

function adminError(error: unknown) {
  if (!(error instanceof ApiError)) return t('操作未完成，请稍后再试。')
  if (error.status === 409) return t('注册码状态已变化，请刷新列表后再试。')
  if (error.status === 422) return t('设置未被接受，请检查数值后重新保存。')
  return error.message
}

export function AdminConsole({ token, onUnauthorized, onAIConfigChange }: Props) {
  const [codes, setCodes] = useState<Code[]>([])
  const [codesReady, setCodesReady] = useState(false)
  const [codesBusy, setCodesBusy] = useState(false)
  const [codesError, setCodesError] = useState('')
  const [plaintext, setPlaintext] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [config, setConfig] = useState<AIConfig | null>(null)
  const [savedConfig, setSavedConfig] = useState<AIConfig | null>(null)
  const [configBusy, setConfigBusy] = useState(false)
  const [configError, setConfigError] = useState('')
  const [configNotice, setConfigNotice] = useState('')
  const [confirmDisable, setConfirmDisable] = useState(false)
  const [audit, setAudit] = useState<Audit[]>([])
  const [auditReady, setAuditReady] = useState(false)
  const [auditBusy, setAuditBusy] = useState(false)
  const [auditError, setAuditError] = useState('')
  const [forbidden, setForbidden] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const epoch = useRef(0)
  const codesLock = useRef(false)
  const configLock = useRef(false)
  const auditLock = useRef(false)
  const callbacks = useRef({ onUnauthorized, onAIConfigChange })
  const disableButton = useRef<HTMLButtonElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)

  useEffect(() => { callbacks.current = { onUnauthorized, onAIConfigChange } }, [onUnauthorized, onAIConfigChange])

  const handleDenied = useCallback((error: unknown) => {
    if (!(error instanceof ApiError)) return false
    if (error.status === 401) {
      epoch.current += 1
      callbacks.current.onUnauthorized()
      return true
    }
    if (error.status === 403) {
      epoch.current += 1
      setForbidden(true)
      setPlaintext(null)
      return true
    }
    return false
  }, [])

  const refreshCodes = useCallback(async () => {
    if (codesLock.current) return
    codesLock.current = true
    const currentEpoch = epoch.current
    setCodesBusy(true)
    setCodesError('')
    try {
      const result = await api.listRegistrationCodes(token)
      if (epoch.current !== currentEpoch) return
      // Construct the list representation explicitly; creation plaintext never enters it.
      setCodes(result.codes.map(({ id, state, created_by, created_at, expires_at, used_by }) => ({ id, state, created_by, created_at, expires_at, used_by })))
      setCodesReady(true)
      setNow(Date.now())
    } catch (error) {
      if (epoch.current === currentEpoch && !handleDenied(error)) setCodesError(adminError(error))
    } finally {
      if (epoch.current === currentEpoch) { codesLock.current = false; setCodesBusy(false) }
    }
  }, [handleDenied, token])

  const refreshConfig = useCallback(async () => {
    if (configLock.current) return
    configLock.current = true
    const currentEpoch = epoch.current
    setConfigBusy(true)
    setConfigError('')
    try {
      const result = await api.getAIConfig(token)
      if (epoch.current !== currentEpoch) return
      setConfig(result)
      setSavedConfig(result)
      callbacks.current.onAIConfigChange?.(result.ai_enabled)
    } catch (error) {
      if (epoch.current === currentEpoch && !handleDenied(error)) setConfigError(adminError(error))
    } finally {
      if (epoch.current === currentEpoch) { configLock.current = false; setConfigBusy(false) }
    }
  }, [handleDenied, token])

  const refreshAudit = useCallback(async () => {
    if (auditLock.current) return
    auditLock.current = true
    const currentEpoch = epoch.current
    setAuditBusy(true)
    setAuditError('')
    try {
      const result = await api.listAdminAudit(token)
      if (epoch.current !== currentEpoch) return
      setAudit(result.events)
      setAuditReady(true)
    } catch (error) {
      if (epoch.current === currentEpoch && !handleDenied(error)) setAuditError(adminError(error))
    } finally {
      if (epoch.current === currentEpoch) { auditLock.current = false; setAuditBusy(false) }
    }
  }, [handleDenied, token])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      void refreshCodes()
      void refreshConfig()
      void refreshAudit()
    })
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      active = false
      epoch.current += 1
      codesLock.current = false
      configLock.current = false
      auditLock.current = false
      clearInterval(timer)
    }
  }, [refreshCodes, refreshConfig, refreshAudit])

  useEffect(() => {
    if (confirmDisable) confirmButton.current?.focus()
  }, [confirmDisable])

  async function createCode() {
    if (codesLock.current || forbidden || plaintext) return
    codesLock.current = true
    const currentEpoch = epoch.current
    setCodesBusy(true)
    setCodesError('')
    setCopied(false)
    try {
      const result = await api.createRegistrationCode(token)
      if (epoch.current !== currentEpoch) return
      setPlaintext(result.plaintext)
      const { id, state, created_by, created_at, expires_at, used_by } = result
      setCodes((items) => [{ id, state, created_by, created_at, expires_at, used_by }, ...items.filter((item) => item.id !== id)])
      setCodesReady(true)
      void refreshAudit()
    } catch (error) {
      if (epoch.current === currentEpoch && !handleDenied(error)) setCodesError(adminError(error))
    } finally {
      if (epoch.current === currentEpoch) { codesLock.current = false; setCodesBusy(false) }
    }
  }

  async function revokeCode(code: Code) {
    if (codesLock.current || forbidden || code.state !== 'available' || Date.parse(code.expires_at) <= now) return
    codesLock.current = true
    const currentEpoch = epoch.current
    setCodesBusy(true)
    setCodesError('')
    try {
      await api.revokeRegistrationCode(token, code.id)
      if (epoch.current !== currentEpoch) return
      setCodes((items) => items.map((item) => item.id === code.id ? { ...item, state: 'revoked' } : item))
      void refreshAudit()
    } catch (error) {
      if (epoch.current === currentEpoch && !handleDenied(error)) setCodesError(adminError(error))
    } finally {
      if (epoch.current === currentEpoch) { codesLock.current = false; setCodesBusy(false) }
    }
  }

  async function copyCode() {
    if (!plaintext) return
    const value = plaintext
    const currentEpoch = epoch.current
    try {
      await navigator.clipboard.writeText(value)
      if (epoch.current === currentEpoch) setCopied(true)
    } catch {
      if (epoch.current === currentEpoch) setCodesError(t('无法自动复制，请选中上方注册码手动复制。'))
    }
  }

  function dismissPlaintext() {
    setPlaintext(null)
    setCopied(false)
  }

  async function saveConfig(confirmed = false) {
    if (!config || configLock.current || forbidden) return
    if (savedConfig?.ai_enabled && !config.ai_enabled && !confirmed) {
      setConfirmDisable(true)
      return
    }
    const currentEpoch = epoch.current
    configLock.current = true
    setConfigBusy(true)
    setConfigError('')
    setConfigNotice('')
    setConfirmDisable(false)
    try {
      const result = await api.updateAIConfig(token, config)
      if (epoch.current !== currentEpoch) return
      setConfig(result)
      setSavedConfig(result)
      callbacks.current.onAIConfigChange?.(result.ai_enabled)
      setConfigNotice(t('AI 设置已保存，对新的请求生效。'))
      void refreshAudit()
    } catch (error) {
      if (epoch.current === currentEpoch && !handleDenied(error)) setConfigError(adminError(error))
    } finally {
      if (epoch.current === currentEpoch) {
        configLock.current = false
        setConfigBusy(false)
        disableButton.current?.focus()
      }
    }
  }

  function submitConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void saveConfig()
  }

  function cancelDisable() {
    setConfirmDisable(false)
    disableButton.current?.focus()
  }

  if (forbidden) return <section className="admin-console admin-denied"><ShieldCheck size={28} aria-hidden="true" /><h1>{t("无权访问管理控制台")}</h1><p>{t("当前账号没有管理权限。你仍可以返回出行页面查看和完善计划。")}</p></section>

  return (
    <section className="admin-console" aria-labelledby="admin-heading">
      <div className="admin-intro"><span className="eyebrow">{t("管理控制台")}</span><h1 id="admin-heading">{t("有边界，才能安心出发")}</h1><p>{t("管理注册准入与 AI 使用。这里的设置不影响用户查看已有计划。")}</p></div>

      <section className="admin-section" aria-labelledby="codes-heading">
        <div className="admin-section-head"><div><h2 id="codes-heading"><KeyRound size={19} aria-hidden="true" />{t("注册码")}</h2><p>{t("每个注册码只能创建一个账号，不用于邀请加入出行。")}</p></div><div className="admin-actions"><button className="button-secondary" disabled={codesBusy} onClick={() => void refreshCodes()}><RefreshCw size={15} aria-hidden="true" />{t("刷新注册码")}</button><button className="button-primary" disabled={codesBusy || plaintext !== null} onClick={() => void createCode()}>{t("创建注册码")}</button></div></div>

        {plaintext !== null && <div className="admin-plaintext" role="region" aria-label={t("新注册码，仅显示一次")}><h3>{t("注册码仅显示这一次")}</h3><p>{t("请现在复制并妥善交给受邀者。隐藏或离开页面后无法再次找回。")}</p><code>{plaintext}</code><div className="admin-actions"><button className="button-secondary" onClick={() => void copyCode()}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? t('已复制注册码') : t('复制注册码')}</button><button className="button-secondary" onClick={dismissPlaintext}>{t("已保存，隐藏注册码")}</button></div></div>}
        {codesError && <p className="form-error" role="alert">{t(codesError)}</p>}
        {codesBusy && <p className="admin-status" role="status">{t("正在更新注册码…")}</p>}
        {codesReady && codes.length === 0 && <p className="admin-empty">{t("还没有注册码。创建一个，邀请第一位使用者。")}</p>}
        {!codesReady && !codesBusy && codesError && <p className="admin-empty">{t("注册码暂未载入，可重试刷新。")}</p>}
        <div className="admin-code-list" aria-busy={codesBusy}>
      {codes.map((code) => {
            const expiry = Date.parse(code.expires_at)
            const state = code.state === 'available' && expiry <= now ? 'expired' : code.state
            const canRevoke = state === 'available' && Number.isFinite(expiry) && expiry > now
            return <article className="admin-code" key={code.id} aria-label={t(`注册码 ${code.id}`)}><div className="admin-code-top"><code>{code.id}</code><span className={`admin-state ${state}`}>{t(codeLabels[state])}</span></div><dl><div><dt>{t("创建人")}</dt><dd>{code.created_by}</dd></div><div><dt>{t("创建时间")}</dt><dd>{dateText(code.created_at)}</dd></div><div><dt>{t("过期时间")}</dt><dd>{dateText(code.expires_at)}</dd></div><div><dt>{t("使用账号")}</dt><dd>{code.used_by || t('尚未使用')}</dd></div></dl>{canRevoke && <button className="admin-revoke" disabled={codesBusy} onClick={() => void revokeCode(code)}>{t("撤销")}</button>}</article>
          })}
        </div>
      </section>

      <section className="admin-section" aria-labelledby="config-heading">
        <div className="admin-section-head"><div><h2 id="config-heading">{t("AI 使用设置")}</h2><p>{t("额度按北京时间自然日计算，0 表示 AI 不可用，不是无限。")}</p></div><button className="button-secondary" disabled={configBusy} onClick={() => void refreshConfig()}>{t("重新载入设置")}</button></div>
        {configError && <p className="form-error" role="alert">{t(configError)}</p>}
        {configNotice && <p className="admin-notice" role="status">{t(configNotice)}</p>}
        {!config && configBusy && <p className="admin-status" role="status">{t("正在载入 AI 设置…")}</p>}
        {config && <form onSubmit={submitConfig} aria-busy={configBusy}>
          <fieldset disabled={configBusy || confirmDisable} className="admin-fieldset">
            <div className={`admin-ai-switch ${savedConfig?.ai_enabled ? '' : 'is-off'}`}><div><label htmlFor="admin-ai-enabled">{t("启用 AI 讨论")}</label><p>{savedConfig?.ai_enabled ? t('AI 已启用。关闭后停止新的 AI 讨论。') : t('AI 已暂停，登录、查看计划和非 AI 编辑仍可使用。')}</p></div><input id="admin-ai-enabled" type="checkbox" checked={config.ai_enabled} onChange={(event) => setConfig({ ...config, ai_enabled: event.target.checked })} /></div>
            <div className="admin-fields">
              {(['account_daily', 'global_daily', 'model_calls', 'search_calls', 'pow_difficulty_bits'] as const).map((name) => <div className="admin-field" key={name}><label htmlFor={`admin-${name}`}>{t(configLabels[name])}</label><input id={`admin-${name}`} type="number" inputMode="numeric" min={0} max={name === 'model_calls' ? 4 : name === 'search_calls' ? 3 : name === 'pow_difficulty_bits' ? 64 : undefined} step={1} required value={Number.isNaN(config[name]) ? '' : config[name]} onChange={(event) => setConfig({ ...config, [name]: event.target.valueAsNumber })} aria-describedby={`hint-${name}`} /><small id={`hint-${name}`}>{t(name === 'model_calls' ? '每次讨论最多 4 次模型调用。' : name === 'search_calls' ? '每次讨论最多 3 次搜索调用。' : name === 'pow_difficulty_bits' ? '0–64 位；难度越高，设备校验等待越长。' : '每次 AI 讨论消耗一个额度。')}</small></div>)}
              <div className="admin-field"><label htmlFor="admin-pow-mode">{t("PoW 模式")}</label><select id="admin-pow-mode" value={config.pow_mode} onChange={(event) => setConfig({ ...config, pow_mode: event.target.value as AIConfig['pow_mode'] })}><option value="off">{t("关闭计算校验")}</option><option value="registration_only">{t("仅注册需要校验")}</option><option value="all_ai">{t("注册和 AI 讨论需要校验")}</option></select><small>{t("校验由用户设备完成，不能替代登录和额度限制。")}</small></div>
            </div>
          </fieldset>
          {confirmDisable && <div className="admin-disable-confirm" role="alertdialog" aria-label={t("确认暂停 AI")} aria-describedby="admin-disable-description" onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); cancelDisable() } }}><h3>{t("暂停新的 AI 讨论？")}</h3><p id="admin-disable-description">{t("所有账号将暂时无法发起新的 AI 讨论。正在处理的请求可以继续，已有计划与非 AI 功能仍可使用。")}</p><div className="admin-actions"><button className="button-secondary" type="button" onClick={cancelDisable}>{t("取消暂停")}</button><button ref={confirmButton} className="button-primary" type="button" onClick={() => void saveConfig(true)}>{t("确认暂停并保存")}</button></div></div>}
          <button ref={disableButton} type="submit" className="button-primary admin-save" disabled={configBusy || confirmDisable}>{configBusy ? t('保存中…') : t('保存 AI 设置')}</button>
        </form>}
      </section>

      <section className="admin-section" aria-labelledby="audit-heading"><div className="admin-section-head"><div><h2 id="audit-heading">{t("操作记录")}</h2><p>{t("查看管理操作的时间、操作者与设置变化。")}</p></div><button className="button-secondary" disabled={auditBusy} onClick={() => void refreshAudit()}>{t("刷新操作记录")}</button></div>{auditError && <p className="form-error" role="alert">{t(auditError)}</p>}{auditBusy && <p className="admin-status" role="status">{t("正在载入操作记录…")}</p>}{auditReady && audit.length === 0 && <p className="admin-empty">{t("暂无管理操作记录。")}</p>}<ol className="admin-audit-list" aria-busy={auditBusy}>{audit.map((entry) => <li key={entry.id}><div className="admin-audit-top"><strong>{t(entry.action)}</strong><time dateTime={entry.created_at}>{dateText(entry.created_at)}</time></div><p>{t('操作者：')}{entry.actor_id} {t('· 对象：')}{entry.target}</p><AuditChanges before={entry.before} after={entry.after} /></li>)}</ol></section>
    </section>
  )
}

function AuditChanges({ before, after }: Pick<Audit, 'before' | 'after'>) {
  // Only display known configuration fields, never arbitrary audit payload values.
  const keys = (Object.keys(configLabels) as Array<keyof AIConfig>).filter((key) => before?.[key] !== after?.[key] && (before?.[key] !== undefined || after?.[key] !== undefined))
  if (!keys.length) return null
  const valueText = (key: keyof AIConfig, value: unknown) => {
    if (value === undefined) return t('未设置')
    if (key === 'pow_mode' && typeof value === 'string') {
      return t(({ off: '关闭计算校验', registration_only: '仅注册需要校验', all_ai: '注册和 AI 讨论需要校验' } as const)[value as AIConfig['pow_mode']])
    }
    if (key === 'ai_enabled' && typeof value === 'boolean') return t(value ? '启用' : '暂停')
    return String(value)
  }
  return <ul className="admin-audit-changes">{keys.map((key) => <li key={key}>{t(configLabels[key])}: {valueText(key, before?.[key])} → {valueText(key, after?.[key])}</li>)}</ul>
}
