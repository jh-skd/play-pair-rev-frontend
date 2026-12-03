import {describe,it,expect} from 'vitest'
import {mapConnectionFor,readMapIntent} from './map-intent'
describe('read-only map shortcuts',()=>{
 it.each([['Open the map','open'],['Please show day 2 on the map.','day'],['@AI 在地图上查看第二天的地点','day'],['Show Canton Tower on the map','place'],['在地图上找到广州塔','place'],['Show all stops on the map','fit']])('reads %s',(s,kind)=>expect(readMapIntent(s)?.kind).toBe(kind))
 it.each(['Add Canton Tower to Day 2','Where should we stay?','Show Canton Tower and add it to day two on the map','把广州塔加入第二天，然后查看地图'])('does not swallow planning: %s',s=>expect(readMapIntent(s)).toBeNull())
})

describe('trusted map surfaces',()=>{
 it.each(['http://127.0.0.1:5197','http://127.0.0.1:5217'])('keeps the existing desktop companion for %s',s=>expect(mapConnectionFor(s)?.origin).toBe('http://127.0.0.1:5218'))
 it('uses a separate HTTPS origin in production and never links to local settings',()=>expect(mapConnectionFor('https://play-pair.iridoporth.top')).toEqual({origin:'https://play-pair-map.iridoporth.top',route:'https://play-pair-map.iridoporth.top/preview-route',settings:null}))
 it.each(['http://play-pair.iridoporth.top','https://play-pair.iridoporth.top.example.com','https://other.example','http://127.0.0.1:5193','http://localhost:5173'])('keeps %s unchanged',s=>expect(mapConnectionFor(s)).toBeNull())
})
