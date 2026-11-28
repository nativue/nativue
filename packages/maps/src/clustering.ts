import type { Coordinate, MarkerItem } from './children'

export interface ClusteringOptions {
  /** Points: markers closer than this on screen go into one cluster. 50 by default. */
  radius?: number
  /** The fewest markers a cluster has. 2 by default. */
  minPoints?: number
  /** The default cluster's circle and its count. */
  color?: string
  textColor?: string
  /** The default cluster's diameter, in points. 40 by default. */
  size?: number
}

/** Colors are 0xRRGGBBAA numbers, as processColor makes them. */
export interface NativeClustering {
  radius: number
  minPoints: number
  color: number
  textColor: number
  size: number
}

const DEFAULTS = { radius: 50, minPoints: 2, color: '#10B39B', textColor: '#FFFFFF', size: 40 }

/** null: markers aren't clustered. */
export function nativeClustering(
  clustering: boolean | ClusteringOptions | undefined,
  toColor: (color: string) => number | null,
): NativeClustering | null {
  if (!clustering) return null

  const options: ClusteringOptions = clustering === true ? {} : clustering

  return {
    radius: Math.max(1, options.radius ?? DEFAULTS.radius),
    minPoints: Math.max(2, Math.round(options.minPoints ?? DEFAULTS.minPoints)),
    color: toColor(options.color ?? DEFAULTS.color) ?? toColor(DEFAULTS.color)!,
    textColor: toColor(options.textColor ?? DEFAULTS.textColor) ?? toColor(DEFAULTS.textColor)!,
    size: Math.max(1, options.size ?? DEFAULTS.size),
  }
}

/** The options a provider didn't take, as the props they came from, e.g. 'clustering.radius'. */
export function usedClusteringOptions(
  clustering: boolean | ClusteringOptions | undefined,
): string[] {
  if (!clustering || clustering === true) return []

  return Object.keys(clustering).map((option) => `clustering.${option}`)
}

/** A cluster's markers, by the ids native reports, leaving out any removed since. */
export function clusterMembers(ids: string[], markers: Map<string, MarkerItem>): MarkerItem[] {
  return ids.flatMap((id) => {
    const marker = markers.get(id)

    return marker ? [marker] : []
  })
}

/** The coordinates to zoom to so a cluster splits: all its markers, once each. */
export function coordinatesToSeparate(members: MarkerItem[]): Coordinate[] {
  const seen = new Set<string>()

  return members
    .map(({ coordinate }) => coordinate)
    .filter(({ latitude, longitude }) => {
      const key = `${latitude},${longitude}`
      if (seen.has(key)) return false

      seen.add(key)

      return true
    })
}
