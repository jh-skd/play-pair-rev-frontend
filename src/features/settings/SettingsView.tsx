import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Columns3, Compass, LogOut, Settings2, ShieldCheck, UserRound } from 'lucide-react'
import type { User } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import './SettingsView.css'

type Section = 'profile' | 'security' | 'layout' | 'services'

const sections = [
  { id: 'profile', title: '个人资料', description: '查看你的账号基本资料与身份信息。', icon: UserRound },
  { id: 'security', title: '登录与安全', description: '管理当前会话，安全地退出账号。', icon: ShieldCheck },
  { id: 'layout', title: '界面布局', description: '调整会话列表与辅助区宽度，或恢复默认布局。', icon: Columns3 },
  { id: 'services', title: '服务能力', description: '查看当前可用的账号与规划服务。', icon: Compass },
] as const

function formatCreatedAt(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? t('暂不可用') : new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(date)
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <div className="settings-row"><div className="settings-row-label"><span>{label}</span>{hint && <small>{hint}</small>}</div><div className="settings-row-value">{children}</div></div>
}

export function SettingsView({ user, onLogout, onResetLayout }: { user: User; onLogout: () => void; onResetLayout: () => void }) {
  const [section, setSection] = useState<Section>('profile')
  const current = sections.find((item) => item.id === section)!
  const role = t(user.role === 'admin' ? '管理员' : '普通成员')

  return <div className="settings-layout">
    <aside className="settings-nav">
      <Link className="settings-back" to="/"><ArrowLeft size={15} />{t('返回我的出行')}</Link>
      <h1>{t('设置')}</h1>
      <nav aria-label={t('设置分类')}>
        <span className="settings-nav-group">{t('账户')}</span>
        {sections.map(({ id, title, icon: Icon }) => <button key={id} type="button" className={`settings-nav-item ${section === id ? 'active' : ''}`} aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}><Icon size={16} />{t(title)}</button>)}
        {user.role === 'admin' && <>
          <span className="settings-nav-group">{t('管理')}</span>
          <Link className="settings-nav-item" to="/admin"><Settings2 size={16} />{t('管理中心')}</Link>
        </>}
      </nav>
    </aside>

    <div className="settings-content" key={section}>
      <header className="settings-header"><h2>{t(current.title)}</h2><p>{t(current.description)}</p></header>

      {section === 'profile' && <section className="settings-group" aria-labelledby="settings-account">
        <h3 id="settings-account">{t('账户信息')}</h3>
        <div className="settings-card">
          <div className="settings-profile"><span className="settings-avatar">{user.email.slice(0, 1).toUpperCase()}</span><span className="settings-profile-copy"><strong>{user.email}</strong><small>{role}</small></span></div>
          <Row label={t('账号 ID')}><code>{user.id}</code></Row>
          <Row label={t('注册时间')}>{formatCreatedAt(user.created_at)}</Row>
        </div>
        <p className="settings-note">{t('账户信息目前不支持在此修改。')}</p>
      </section>}

      {section === 'security' && <section className="settings-group" aria-labelledby="settings-session">
        <h3 id="settings-session">{t('当前会话')}</h3>
        <div className="settings-card">
          <Row label={t('登录账户')}>{user.email}</Row>
          <Row label={t('状态')}><span className="settings-online"><i />{t('已登录')}</span></Row>
          <Row label={t('认证方式')} hint={t('登录令牌只保存在当前浏览器会话中，不保存密码。')}>{t('当前设备')}</Row>
          <Row label={t('退出当前会话')} hint={t('退出后将返回登录页。')}><button type="button" className="settings-danger-button" onClick={onLogout}><LogOut size={15} />{t('退出登录')}</button></Row>
        </div>
      </section>}

      {section === 'layout' && <section className="settings-group" aria-labelledby="settings-layout">
        <h3 id="settings-layout">{t('界面布局')}</h3>
        <div className="settings-card">
          <Row label={t('会话列表与辅助信息')} hint={t('宽度和折叠状态保存在当前浏览器。')}>{t('拖动分隔线调整，或在聊天页头部折叠。')}</Row>
          <Row label={t('恢复默认布局')} hint={t('恢复后页面会重新载入。')}><button type="button" className="settings-danger-button" onClick={onResetLayout}>{t('恢复默认布局')}</button></Row>
        </div>
      </section>}

      {section === 'services' && <section className="settings-group" aria-labelledby="settings-features">
        <h3 id="settings-features">{t('可用功能')}</h3>
        <div className="settings-card">
          <Row label={t('账号与会话')}>{t('注册 · 登录 · 注销')}</Row>
          <Row label={t('个人出行')}>{t('创建 · 查看 · AI 讨论')}</Row>
          <Row label={t('行程发布')}>{t('确认细节 · 发布计划')}</Row>
          {user.role === 'admin' && <Row label={t('管理中心')}><Link className="settings-link" to="/admin">{t('注册码 · AI 配置 · 审计')}<ArrowRight size={14} /></Link></Row>}
        </div>
      </section>}
    </div>
  </div>
}
