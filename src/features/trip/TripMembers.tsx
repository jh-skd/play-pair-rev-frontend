import { Users } from 'lucide-react'
import type { components } from '../../api/openapi'
import { getStoredLocale, translate as t } from '../../i18n'

export function TripMembers({ members, ownerId, failed }: { members: components['schemas']['MemberSummary'][] | undefined; ownerId: string; failed: boolean }) {
  return <div className="trip-members" role="group" aria-label={t('出行成员')}>
    <Users size={15} aria-hidden="true" />
    <span>{members ? getStoredLocale() === 'en' ? `${members.length} joined` : `已加入 ${members.length} 人` : t(failed ? '暂时无法读取成员' : '正在读取成员…')}</span>
    {members && <div className="trip-member-identities">{members.slice(0, 4).map((member, index) => <span key={member.user_id} title={member.is_self ? t('你') : member.user_id === ownerId ? t('发起人') : `${t('成员')} ${index + 1}`} aria-label={member.is_self ? t('你') : member.user_id === ownerId ? t('发起人') : `${t('成员')} ${index + 1}`}>{member.is_self ? t('我') : member.user_id === ownerId ? t('发') : index + 1}</span>)}</div>}
    {failed && <small role="status">{t('成员信息更新暂不可用')}</small>}
  </div>
}
