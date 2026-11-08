import type { components } from '../../api/openapi'

export type MapCoordinate = components['schemas']['GeoCoordinate']
export type MapViewport = { center: MapCoordinate; zoom: number }
export type PanDirection = 'north' | 'south' | 'east' | 'west'

export const MAP_WIDTH = 800
export const MAP_HEIGHT = 480
export const MIN_MAP_ZOOM = 1
export const MAX_MAP_ZOOM = 17
const BOUNDS = { west: 73, east: 135, south: 18, north: 54 }
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const mercatorY = (latitude: number) => (1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2
const latitudeFromY = (value: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * value))) * 180 / Math.PI

export function isSupportedCoordinate(coordinate: MapCoordinate): boolean {
  return Number.isFinite(coordinate.longitude) && Number.isFinite(coordinate.latitude)
    && coordinate.longitude >= BOUNDS.west && coordinate.longitude <= BOUNDS.east
    && coordinate.latitude >= BOUNDS.south && coordinate.latitude <= BOUNDS.north
}

export function fitMapViewport(coordinates: MapCoordinate[]): MapViewport | null {
  const supported = coordinates.filter(isSupportedCoordinate)
  if (!supported.length) return null
  if (supported.length === 1) return { center: { ...supported[0] }, zoom: 14 }
  const xs = supported.map(({ longitude }) => (longitude + 180) / 360)
  const ys = supported.map(({ latitude }) => mercatorY(latitude))
  const west = Math.min(...xs), east = Math.max(...xs)
  const north = Math.min(...ys), south = Math.max(...ys)
  const horizontalZoom = east === west ? MAX_MAP_ZOOM : Math.log2((MAP_WIDTH - 144) / (256 * (east - west)))
  const verticalZoom = south === north ? MAX_MAP_ZOOM : Math.log2((MAP_HEIGHT - 144) / (256 * (south - north)))
  return {
    center: { longitude: clamp(((west + east) / 2) * 360 - 180, BOUNDS.west, BOUNDS.east), latitude: clamp(latitudeFromY((north + south) / 2), BOUNDS.south, BOUNDS.north) },
    zoom: clamp(Math.floor(Math.min(horizontalZoom, verticalZoom, 14)), MIN_MAP_ZOOM, MAX_MAP_ZOOM),
  }
}

export function zoomMapViewport(viewport: MapViewport, delta: number): MapViewport {
  return { ...viewport, zoom: clamp(Math.round(viewport.zoom + delta), MIN_MAP_ZOOM, MAX_MAP_ZOOM) }
}

export function panMapViewport(viewport: MapViewport, direction: PanDirection): MapViewport {
  const worldSize = 256 * 2 ** viewport.zoom
  const longitudeDelta = MAP_WIDTH * .25 / worldSize * 360
  const yDelta = MAP_HEIGHT * .25 / worldSize
  return { ...viewport, center: {
    longitude: clamp(viewport.center.longitude + (direction === 'east' ? longitudeDelta : direction === 'west' ? -longitudeDelta : 0), BOUNDS.west, BOUNDS.east),
    latitude: clamp(latitudeFromY(mercatorY(viewport.center.latitude) + (direction === 'south' ? yDelta : direction === 'north' ? -yDelta : 0)), BOUNDS.south, BOUNDS.north),
  } }
}

export function panMapViewportByPixels(viewport: MapViewport, deltaX: number, deltaY: number, renderedWidth: number, renderedHeight: number): MapViewport {
  if (![deltaX, deltaY, renderedWidth, renderedHeight].every(Number.isFinite) || renderedWidth <= 0 || renderedHeight <= 0) return viewport
  if (deltaX === 0 && deltaY === 0) return viewport
  const worldSize = 256 * 2 ** viewport.zoom
  const worldX = (viewport.center.longitude + 180) / 360 - deltaX * MAP_WIDTH / renderedWidth / worldSize
  const worldY = mercatorY(viewport.center.latitude) - deltaY * MAP_HEIGHT / renderedHeight / worldSize
  return { ...viewport, center: {
    longitude: clamp(worldX * 360 - 180, BOUNDS.west, BOUNDS.east),
    latitude: clamp(latitudeFromY(worldY), BOUNDS.south, BOUNDS.north),
  } }
}

export function mapMarkerLabel(index: number): string {
  return index < 9 ? String(index + 1) : 'A'
}
