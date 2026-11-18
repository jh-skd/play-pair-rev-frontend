import type { PlanActivity } from '../../domain'
import { transitSegments } from './map-locations'

export type ActivityCategory = 'train' | 'flight' | 'transit' | 'landmark' | 'museum' | 'dining' | 'lodging' | 'other'

const flightWords = /航班|飞机|飛機|航空|起飞|起飛|降落|flight|plane/i
const trainWords = /高铁|高鐵|火车|火車|动车|動車|列车|列車|铁路|鐵路|新干线|新幹線|JR|地铁|地鐵|轨道交通|軌道交通|train/i
const transitWords = /公交|巴士|大巴|客车|客車|打车|打車|出租车|出租車|网约车|網約車|汽车|汽車|自驾|自駕|骑行|騎行|自行车|自行車|步行|走路|渡轮|渡輪|船|接驳|接駁|bus|taxi|walk|bike|ferry/i
const travelPrefix = /^(前往|去往|返回|回到|出发|出發|抵达|抵達|乘车|乘車|乘坐|搭)/
const stationEnd = /(国际机场|國際機場|机场|機場|火车站|火車站|高铁站|高鐵站|车站|車站|站)$/

const diningWords = /餐|饭|飯|食|菜|料理|小吃|早茶|茶楼|茶樓|咖啡|酒吧|酒馆|酒館|食堂|烧烤|燒烤|火锅|火鍋|米粉|鱼生|魚生|烧鹅|燒鵝|面包|麵包|甜品|冰淇淋|夜市/
const lodgingWords = /酒店|民宿|旅馆|旅館|住宿|入住|客栈|客棧|青旅|温泉旅馆|溫泉旅館/
const museumWords = /博物馆|博物館|美术馆|美術館|纪念馆|紀念館|展馆|展館|展览|展覽|科技馆|科技館|museum/i
const landmarkWords = /公园|公園|花园|花園|塔|寺|神社|宫|宮|城堡|城墙|城牆|桥|橋|山|湖|岛|島|街|路|广场|廣場|市场|市場|剧院|劇院|剧场|劇場|景区|景區|风景|風景|峡谷|峽谷|瀑布|温泉|溫泉|地标|地標|观景|觀景|展望台|码头|碼頭|港口|海滩|海灘|海岸|岸|河畔|森林|动物园|動物園|水族馆|水族館|栈道|棧道|古镇|古鎮|古城|水乡|水鄉|landmark|park|garden|market|theatre|theater|square|district/i

function vehicleCategory(transport: string): ActivityCategory | null {
  if (!transport.trim()) return null
  if (flightWords.test(transport)) return 'flight'
  if (trainWords.test(transport)) return 'train'
  if (transitWords.test(transport)) return 'transit'
  return null
}

function venueCategory(text: string): ActivityCategory | null {
  if (diningWords.test(text)) return 'dining'
  if (lodgingWords.test(text)) return 'lodging'
  if (museumWords.test(text)) return 'museum'
  if (landmarkWords.test(text)) return 'landmark'
  return null
}

/** Prefer the row's transport type only when the row is actually a journey. */
export function activityCategory(activity: Pick<PlanActivity, 'location' | 'transport' | 'description'>): ActivityCategory {
  const location = activity.location.trim()
  const transport = (activity.transport ?? '').trim()
  const vehicle = vehicleCategory(transport)
  const travelRow = Boolean(transitSegments(location)) || travelPrefix.test(location) || stationEnd.test(location)
  if (travelRow) {
    // The location itself decides an airport or rail leg; the transport text
    // often mentions how to reach the airport, not the flight itself.
    if (/机场|機場|航班|飞机|飛機|airport|flight/i.test(location)) return 'flight'
    if (/高铁|高鐵|火车|火車|列车|列車|车站|車站|rail|train/i.test(location)) {
      return vehicle === 'flight' ? 'flight' : 'train'
    }
    if (vehicle) return vehicle
    return 'transit'
  }
  const venue = venueCategory(location)
  if (venue) return venue
  if (vehicle) return vehicle
  return venueCategory(activity.description ?? '') ?? 'other'
}
