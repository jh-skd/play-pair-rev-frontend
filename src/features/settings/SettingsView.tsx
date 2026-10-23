import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Compass, KeyRound, LogOut, Settings2, ShieldCheck, UserRound } from 'lucide-react'
import type { User } from '../../domain'
import './SettingsView.css'

type Section = 'profile' | 'security' | 'services'

const categories = [
  { id: 'profile', title: '个人资料', subtitle: '账号信息与身份', icon: UserRound },
  { id: 'security', title: '登录与安全', subtitle: '会话和退出', icon: ShieldCheck },
  { id: 'services', title: '服务能力', subtitle: '已接入的规划服务', icon: Compass },
] as const

function formatCreatedAt(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '暂不可用' : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(date)
}

export function SettingsView({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [section, setSection] = useState<Section>('profile')
  const category = categories.find((item) => item.id === section)!

  return <div className="settings-layout">
    <aside className="settings-categories">
      <Link className="settings-back" to="/"><ArrowLeft size={15} />返回我的出行</Link>
      <div className="settings-categories-heading"><span>PLAY PAIR / SETTINGS</span><h1>设置</h1><p>管理你的账户和服务</p></div>
      <nav aria-label="设置分类" className="settings-category-list">
        <span className="settings-category-label">账户设置</span>
        {categories.map(({ id, title, subtitle, icon: Icon }) => <button key={id} type="button" className={`settings-category ${section === id ? 'active' : ''}`} aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}><span className="settings-category-icon"><Icon size={18} /></span><span className="settings-category-copy"><strong>{title}</strong><small>{subtitle}</small></span><ArrowRight size={14} /></button>)}
        {user.role === 'admin' && <><span className="settings-category-label settings-category-separator">管理工具</span><Link className="settings-category" to="/admin"><span className="settings-category-icon"><Settings2 size={18} /></span><span className="settings-category-copy"><strong>管理中心</strong><small>AI 配置与注册码</small></span><ArrowRight size={14} /></Link></>}
      </nav>
      <div className="settings-identity"><span className="settings-avatar">{user.email.slice(0, 1).toUpperCase()}</span><span><strong>{user.email}</strong><small>{user.role === 'admin' ? '管理员' : '普通成员'}</small></span></div>
    </aside>

    <div className="settings-details" key={section}>
      <header className="settings-details-header"><span>SETTINGS / {category.title}</span><h2>{category.title}</h2><p>{section === 'profile' ? '查看你的账号基本资料与身份信息。' : section === 'security' ? '管理当前会话，安全地退出账号。' : '查看当前可用的账号与规划服务。'}</p></header>
      <div className="settings-section-heading"><strong>{section === 'profile' ? '账户概览' : section === 'security' ? '登录状态' : '服务概览'}</strong><span>{section === 'profile' ? '01 / PROFILE' : section === 'security' ? '02 / SECURITY' : '03 / SERVICES'}</span></div>

      {section === 'profile' && <>
        <section className="settings-card settings-profile"><span className="settings-large-avatar">{user.email.slice(0, 1).toUpperCase()}</span><span><strong>{user.email}</strong><small>注册于 {formatCreatedAt(user.created_at)}</small></span><span className="settings-badge">{user.role === 'admin' ? '管理员' : '普通成员'}</span></section>
        <section className="settings-card"><div className="settings-card-title"><div><h3>基本信息</h3><p>这些资料来自当前登录的后端账号。</p></div><span className="settings-badge">只读</span></div><dl className="settings-fields"><div><dt>邮箱地址</dt><dd>{user.email}</dd></div><div><dt>账号 ID</dt><dd>{user.id}</dd></div><div><dt>注册时间</dt><dd>{formatCreatedAt(user.created_at)}</dd></div><div><dt>账号角色</dt><dd>{user.role === 'admin' ? '管理员 · admin' : '普通成员 · member'}</dd></div></dl></section>
        <p className="settings-caption"><KeyRound size={14} />当前后端尚未提供修改昵称、头像、邮箱或密码的接口。</p>
      </>}

      {section === 'security' && <>
        <section className="settings-card"><div className="settings-card-title"><div><h3>当前会话</h3><p>你已使用后端签发的会话登录。</p></div><span className="settings-online"><i />已登录</span></div><dl className="settings-fields"><div><dt>登录账户</dt><dd>{user.email}</dd></div><div><dt>认证方式</dt><dd>Bearer Token · 当前浏览器会话</dd></div></dl></section>
        <section className="settings-card settings-signout"><div><h3>退出当前会话</h3><p>撤销后端会话并返回登录页；下次访问需重新登录。</p></div><button type="button" onClick={onLogout}><LogOut size={15} />退出登录</button></section>
      </>}

      {section === 'services' && <>
        <section className="settings-card"><div className="settings-card-title"><div><h3>账号与规划</h3><p>下列功能由当前后端接口提供。</p></div><span className="settings-badge">已接入</span></div><div className="settings-service-grid"><div><UserRound size={17} /><strong>账号与会话</strong><small>注册 · 登录 · 注销</small></div><div><Compass size={17} /><strong>个人出行</strong><small>创建 · 查看 · AI 讨论</small></div><div><ShieldCheck size={17} /><strong>行程发布</strong><small>确认假设 · 发布 V1</small></div>{user.role === 'admin' && <Link to="/admin"><Settings2 size={17} /><strong>管理中心</strong><small>注册码 · AI 配置 · 审计</small></Link>}</div></section>
        <p className="settings-caption"><ShieldCheck size={14} />多人群聊与共同编辑尚未开放；此处不会展示本地演示数据。</p>
      </>}
    </div>
  </div>
}
