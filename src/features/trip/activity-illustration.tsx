import {
  BedDouble, Bike, Building2, Bus, CarTaxiFront, Compass, Footprints, Landmark,
  Plane, Ship, TrainFront, Utensils,
} from 'lucide-react'
import { translate as t } from '../../i18n'
import type { ActivityCategory } from './activity-category'

function TransitIcon({ transport }: { transport: string }) {
  if (/公交|巴士|大巴|客车|客車|bus/i.test(transport)) return <Bus size={30} strokeWidth={1.5} aria-hidden="true" />
  if (/打车|打車|出租|网约车|網約車|汽车|汽車|自驾|自駕|taxi|car/i.test(transport)) return <CarTaxiFront size={30} strokeWidth={1.5} aria-hidden="true" />
  if (/骑行|騎行|自行车|自行車|bike/i.test(transport)) return <Bike size={30} strokeWidth={1.5} aria-hidden="true" />
  if (/步行|走路|walk/i.test(transport)) return <Footprints size={30} strokeWidth={1.5} aria-hidden="true" />
  if (/渡轮|渡輪|船|ferry|ship/i.test(transport)) return <Ship size={30} strokeWidth={1.5} aria-hidden="true" />
  return <Bus size={30} strokeWidth={1.5} aria-hidden="true" />
}

function CategoryIcon({ category, transport }: { category: ActivityCategory; transport: string }) {
  switch (category) {
    case 'train': return <TrainFront size={30} strokeWidth={1.5} aria-hidden="true" />
    case 'flight': return <Plane size={30} strokeWidth={1.5} aria-hidden="true" />
    case 'transit': return <TransitIcon transport={transport} />
    case 'museum': return <Building2 size={30} strokeWidth={1.5} aria-hidden="true" />
    case 'landmark': return <Landmark size={30} strokeWidth={1.5} aria-hidden="true" />
    case 'dining': return <Utensils size={30} strokeWidth={1.5} aria-hidden="true" />
    case 'lodging': return <BedDouble size={30} strokeWidth={1.5} aria-hidden="true" />
    default: return <Compass size={30} strokeWidth={1.5} aria-hidden="true" />
  }
}

const labels: Record<ActivityCategory, string> = {
  train: '火车', flight: '航班', transit: '交通', landmark: '观光',
  museum: '展馆', dining: '餐饮', lodging: '住宿', other: '地点',
}

export function ActivityIllustration({ category, transport = '', className = '' }: {
  category: ActivityCategory
  transport?: string
  className?: string
}) {
  return <div className={`journey-place-neutral ${className}`.trim()} role="img" aria-label={t(labels[category])}>
    <CategoryIcon category={category} transport={transport} />
  </div>
}
