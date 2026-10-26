import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Compass, LogOut, Settings2, ShieldCheck, UserRound } from 'lucide-react'
import type { User } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import './SettingsView.css'

type Section = 'profile' | 'security' | 'services'

const categories = [
  { id: 'profile', title: '个人资料', subtitle: '账号信息与身份', icon: UserRound },
  { id: 'security', title: '登录与安全', subtitle: '会话和退出', icon: ShieldCheck },
  { id: 'services', title: '服务能力', subtitle: '规划和账户功能', icon: Compass },
] as const

function formatCreatedAt(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? t('暂不可用') : new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(date)
}

export function SettingsView({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [section, setSection] = useState<Section>('profile')
  const category = categories.find((item) => item.id === section)!

  return <div className="settings-layout">
    <aside className="settings-categories">
      <Link className="settings-back" to="/"><ArrowLeft size={15} />{t('返回我的出行')}</Link>
      <div className="settings-categories-heading"><span>PLAY PAIR / SETTINGS</span><h1>{t('设置')}</h1><p>{t('管理你的账户和服务')}</p></div>
      <nav aria-label={t("设置分类")} className="settings-category-list">
        <span className="settings-category-label">{t("账户设置")}</span>
        {categories.map(({ id, title, subtitle, icon: Icon }) => <button key={id} type="button" className={`settings-category ${section === id ? 'active' : ''}`} aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}><span className="settings-category-icon"><Icon size={18} /></span><span className="settings-category-copy"><strong>{t(title)}</strong><small>{t(subtitle)}</small></span><ArrowRight size={14} /></button>)}
        {user.role === 'admin' && <><span className="settings-category-label settings-category-separator">{t('管理工具')}</span><Link className="settings-category" to="/admin"><span className="settings-category-icon"><Settings2 size={18} /></span><span className="settings-category-copy"><strong>{t('管理中心')}</strong><small>{t('AI 配置与注册码')}</small></span><ArrowRight size={14} /></Link></>}
      </nav>
      <div className="settings-identity"><span className="settings-avatar">{user.email.slice(0, 1).toUpperCase()}</span><span><strong>{user.email}</strong><small>{t(user.role === 'admin' ? '管理员' : '普通成员')}</small></span></div>
    </aside>

    <div className="settings-details" key={section}>
      <header className="settings-details-header"><span>SETTINGS / {t(category.title)}</span><h2>{t(category.title)}</h2><p>{t(section === 'profile' ? '查看你的账号基本资料与身份信息。' : section === 'security' ? '管理当前会话，安全地退出账号。' : '查看当前可用的账号与规划服务。')}</p></header>
      <div className="settings-section-heading"><strong>{t(section === 'profile' ? '账户概览' : section === 'security' ? '登录状态' : '服务概览')}</strong><span>{section === 'profile' ? '01 / PROFILE' : section === 'security' ? '02 / SECURITY' : '03 / SERVICES'}</span></div>

      {section === 'profile' && <>
        <section className="settings-card settings-profile"><span className="settings-large-avatar">{user.email.slice(0, 1).toUpperCase()}</span><span><strong>{user.email}</strong><small>{getStoredLocale() === 'en' ? `Joined ${formatCreatedAt(user.created_at)}` : `注册于 ${formatCreatedAt(user.created_at)}`}</small></span><span className="settings-badge">{t(user.role === 'admin' ? '管理员' : '普通成员')}</span></section>
        <section className="settings-card"><div className="settings-card-title"><div><h3>{t('基本信息')}</h3><p>{t('查看与你的账户相关的信息。')}</p></div><span className="settings-badge">{t('只读')}</span></div><dl className="settings-fields"><div><dt>{t('邮箱地址')}</dt><dd>{user.email}</dd></div><div><dt>{t('账号 ID')}</dt><dd>{user.id}</dd></div><div><dt>{t('注册时间')}</dt><dd>{formatCreatedAt(user.created_at)}</dd></div><div><dt>{t('账号角色')}</dt><dd>{t(user.role === 'admin' ? '管理员' : '普通成员')}</dd></div></dl></section>
      </>}

      {section === 'security' && <>
        <section className="settings-card"><div className="settings-card-title"><div><h3>{t('当前会话')}</h3><p>{t('你正在使用此账户。')}</p></div><span className="settings-online"><i />{t('已登录')}</span></div><dl className="settings-fields"><div><dt>{t('登录账户')}</dt><dd>{user.email}</dd></div><div><dt>{t('认证方式')}</dt><dd>{t('当前设备')}</dd></div></dl></section>
        <section className="settings-card settings-signout"><div><h3>{t('退出当前会话')}</h3><p>{t('退出后将返回登录页。')}</p></div><button type="button" onClick={onLogout}><LogOut size={15} />{t('退出登录')}</button></section>
      </>}

      {section === 'services' && <>
        <section className="settings-card"><div className="settings-card-title"><div><h3>{t('账号与规划')}</h3><p>{t('在这里查看账户与出行规划相关功能。')}</p></div></div><div className="settings-service-grid"><div><UserRound size={17} /><strong>{t('账号与会话')}</strong><small>{t('注册 · 登录 · 注销')}</small></div><div><Compass size={17} /><strong>{t('个人出行')}</strong><small>{t('创建 · 查看 · AI 讨论')}</small></div><div><ShieldCheck size={17} /><strong>{t('行程发布')}</strong><small>{t('确认细节 · 发布计划')}</small></div>{user.role === 'admin' && <Link to="/admin"><Settings2 size={17} /><strong>{t('管理中心')}</strong><small>{t('注册码 · AI 配置 · 审计')}</small></Link>}</div></section>
      </>}
    </div>
  </div>
}
