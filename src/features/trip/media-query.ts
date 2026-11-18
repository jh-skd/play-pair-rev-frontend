const aliases: Record<string, string> = {
  日本: 'Japan',
  东京: 'Tokyo',
  东京塔: 'Tokyo Tower',
  大阪: 'Osaka',
  大阪城: 'Osaka Castle',
  京都: 'Kyoto',
  北海道: 'Hokkaido',
  富士山: 'Mount Fuji',
  奈良: 'Nara',
  冲绳: 'Okinawa',
  上海: 'Shanghai',
  北京: 'Beijing',
  杭州: 'Hangzhou',
  苏州: 'Suzhou',
  成都: 'Chengdu',
  重庆: 'Chongqing',
  西安: "Xi'an",
  广州: 'Guangzhou',
  深圳: 'Shenzhen',
  厦门: 'Xiamen',
  青岛: 'Qingdao',
  香港: 'Hong Kong',
  澳门: 'Macau',
  台北: 'Taipei',
  新加坡: 'Singapore',
  曼谷: 'Bangkok',
  首尔: 'Seoul',
  巴黎: 'Paris',
  伦敦: 'London',
  纽约: 'New York',
  悉尼: 'Sydney',
}

/** Image providers index mostly English metadata; translate common destinations. */
export function mediaQuery(value: string) {
  const trimmed = value.trim()
  return aliases[trimmed] ?? trimmed
}
