import { describe, expect, it } from 'vitest'
import { fitMapViewport, isSupportedCoordinate, mapMarkerLabel, panMapViewport, panMapViewportByPixels, zoomMapViewport } from './map-viewport'

const hangzhou = { longitude: 120.1551, latitude: 30.2741 }

describe('static map viewport', () => {
  it('never invents a center without a supported selected coordinate', () => {
    expect(fitMapViewport([])).toBeNull()
    expect(fitMapViewport([{ longitude: 0, latitude: 0 }])).toBeNull()
    expect(isSupportedCoordinate({ longitude: NaN, latitude: 30 })).toBe(false)
  })
  it('centers one actual selected place with useful local zoom', () => {
    const result = fitMapViewport([hangzhou])!
    expect(result.center).toEqual(hangzhou)
    expect(result.zoom).toBe(14)
  })
  it('fits all selected places and uses a wider zoom for distant places', () => {
    const nearby = fitMapViewport([hangzhou, { longitude: 120.18, latitude: 30.3 }])!
    const far = fitMapViewport([hangzhou, { longitude: 116.4, latitude: 39.9 }])!
    expect(far.zoom).toBeLessThan(nearby.zoom)
    expect(far.center.longitude).toBeGreaterThan(116.4)
    expect(far.center.longitude).toBeLessThan(hangzhou.longitude)
    expect(far.center.latitude).toBeGreaterThan(hangzhou.latitude)
    expect(far.center.latitude).toBeLessThan(39.9)
  })
  it('moves in the named geographic direction and scales movement with zoom', () => {
    const viewport = { center: hangzhou, zoom: 12 }
    expect(panMapViewport(viewport, 'north').center.latitude).toBeGreaterThan(hangzhou.latitude)
    expect(panMapViewport(viewport, 'south').center.latitude).toBeLessThan(hangzhou.latitude)
    expect(panMapViewport(viewport, 'east').center.longitude).toBeGreaterThan(hangzhou.longitude)
    expect(panMapViewport(viewport, 'west').center.longitude).toBeLessThan(hangzhou.longitude)
    const near = panMapViewport({ ...viewport, zoom: 13 }, 'east')
    expect(near.center.longitude - hangzhou.longitude).toBeCloseTo((panMapViewport(viewport, 'east').center.longitude - hangzhou.longitude) / 2)
  })
  it('clamps pan and zoom to supported service bounds', () => {
    expect(isSupportedCoordinate(fitMapViewport([{ longitude: 73, latitude: 18 }])!.center)).toBe(true)
    expect(isSupportedCoordinate(fitMapViewport([{ longitude: 135, latitude: 54 }])!.center)).toBe(true)
    const boundary = { center: { longitude: 135, latitude: 54 }, zoom: 1 }
    expect(panMapViewport(boundary, 'north').center.latitude).toBe(54)
    expect(panMapViewport(boundary, 'east').center.longitude).toBe(135)
    expect(panMapViewport({ ...boundary, center: { longitude: 73, latitude: 18 } }, 'west').center.longitude).toBe(73)
    expect(panMapViewport({ ...boundary, center: { longitude: 73, latitude: 18 } }, 'south').center.latitude).toBe(18)
    expect(zoomMapViewport(boundary, -1).zoom).toBe(1)
    expect(zoomMapViewport({ ...boundary, zoom: 17 }, 1).zoom).toBe(17)
  })
  it('converts pointer drag distance into map movement and ignores invalid dimensions', () => {
    const viewport = { center: hangzhou, zoom: 12 }
    const dragged = panMapViewportByPixels(viewport, 80, 40, 400, 240)
    expect(dragged.center.longitude).toBeLessThan(hangzhou.longitude)
    expect(dragged.center.latitude).toBeGreaterThan(hangzhou.latitude)
    expect(panMapViewportByPixels(viewport, 0, 0, 400, 240).center).toEqual(hangzhou)
    expect(panMapViewportByPixels(viewport, 80, 40, 0, 240)).toBe(viewport)
    expect(panMapViewportByPixels(viewport, Number.NaN, 40, 400, 240)).toBe(viewport)
  })
  it('uses contract-compatible single-character labels for all ten markers', () => {
    expect(Array.from({ length: 10 }, (_, index) => mapMarkerLabel(index))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'A'])
  })
})
