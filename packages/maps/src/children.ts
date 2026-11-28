// What <MapView>'s children send to native, and how only what changed gets there. No Vue here: it's
// tested in node (test/children.test.mjs).

export interface Coordinate {
  latitude: number
  longitude: number
}

/** Where the marker's image sits on its coordinate: fractions of its width and height. */
export interface Anchor {
  x: number
  y: number
}

/** Colors are 0xRRGGBBAA numbers, as processColor makes them. */
export interface MarkerItem {
  kind: 'marker'
  id: string
  coordinate: Coordinate
  title: string | null
  subtitle: string | null
  color: number | null
  /** A file in the app's resources, without its extension, or an http(s) URL. */
  image: string | null
  /** The marker's Vue content, drawn into an image: native gets it from the content view. */
  hasContent: boolean
  anchor: Anchor
  cluster: boolean
  zIndex: number
}

export interface PolylineItem {
  kind: 'polyline'
  id: string
  coordinates: Coordinate[]
  strokeColor: number | null
  strokeWidth: number
  zIndex: number
}

export interface PolygonItem {
  kind: 'polygon'
  id: string
  coordinates: Coordinate[]
  fillColor: number | null
  strokeColor: number | null
  strokeWidth: number
  zIndex: number
}

export interface CircleItem {
  kind: 'circle'
  id: string
  center: Coordinate
  /** Meters. */
  radius: number
  fillColor: number | null
  strokeColor: number | null
  strokeWidth: number
  zIndex: number
}

export type MapItem = MarkerItem | PolylineItem | PolygonItem | CircleItem

export interface MapChanges {
  added: MapItem[]
  updated: MapItem[]
  removed: string[]
}

/** What native has: each item as JSON, to tell a changed one by comparing strings. */
export type SentItems = Map<string, string>

/**
 * The changes from what native has to `items`, and what it has after them. null: nothing
 * changed.
 */
export function diffItems(
  sent: SentItems,
  items: Iterable<MapItem>,
): { changes: MapChanges | null; sent: SentItems } {
  const next: SentItems = new Map()
  const changes: MapChanges = { added: [], updated: [], removed: [] }

  for (const item of items) {
    const json = JSON.stringify(item)
    const previous = sent.get(item.id)

    next.set(item.id, json)
    if (previous === undefined) changes.added.push(item)
    else if (previous !== json) changes.updated.push(item)
  }

  for (const id of sent.keys()) if (!next.has(id)) changes.removed.push(id)

  const hasChanges = changes.added.length + changes.updated.length + changes.removed.length > 0

  return { changes: hasChanges ? changes : null, sent: next }
}

export type AnchorOption = 'center' | 'bottom' | Anchor

/** 'bottom' puts the image's bottom center on the coordinate, like a pin; 'center' its middle. */
export function anchorPoint(anchor: AnchorOption): Anchor {
  if (anchor === 'center') return { x: 0.5, y: 0.5 }
  if (anchor === 'bottom') return { x: 0.5, y: 1 }

  return anchor
}
