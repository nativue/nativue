// What `nativue tree` and `nativue press` read and do in a running app, through the dev server: the
// view tree as JavaScript has it, and presses by what a control says.
import type { Style } from './types'

// Vite replaces it when it bundles; a module-scoped declaration, so apps with Node's types don't clash.
declare const process: { env: { NODE_ENV?: string } }

/** A node of the renderer's tree, as these tools read it. */
export interface InspectableNode {
  id: number
  type: string
  children: InspectableNode[]
  text: string
  title?: string
  disabled?: boolean
  accessibility?: Record<string, string | boolean>
}

export interface InspectedView {
  type: string
  text?: string
  label?: string
  role?: string
  pressable?: true
  disabled?: true
  style?: Style
  children?: InspectedView[]
}

interface RendererAccess {
  root: InspectableNode
  isNative(node: InspectableNode): boolean
  isPressable(node: InspectableNode): boolean
  styleOf(node: InspectableNode): Style | null
}

// A constant in a release build, so the bundler leaves out the code behind `if (isDevelopment)`.
export const isDevelopment = process.env.NODE_ENV !== 'production'

/** What the dev server's commands can call in the app. */
export function addDevTools(tools: Record<string, (...args: never[]) => unknown>): void {
  globalThis.__nativueDevTools = { ...globalThis.__nativueDevTools, ...tools }
}

export function createDevTools({ root, isNative, isPressable, styleOf }: RendererAccess) {
  function ownText(node: InspectableNode): string {
    return node.children
      .filter((child) => child.type === '#text')
      .map((child) => child.text)
      .join('')
  }

  // What a screen reader would say for it: its label, a Button's title, or the text inside it.
  function accessibleName(node: InspectableNode): string {
    const label = node.accessibility?.label

    if (typeof label === 'string') return label
    if (node.title) return node.title

    return [ownText(node), ...node.children.filter(isNative).map(accessibleName)]
      .filter(Boolean)
      .join(' ')
  }

  function isDisabled(node: InspectableNode): boolean {
    return Boolean(node.disabled || node.accessibility?.disabled)
  }

  function inspect(node: InspectableNode): InspectedView {
    const text = ownText(node) || node.title
    const label = node.accessibility?.label
    const role = node.accessibility?.role
    const style = styleOf(node)
    const children = node.children.filter(isNative).map(inspect)

    return {
      type: node.type,
      ...(text && { text }),
      ...(typeof label === 'string' && { label }),
      ...(typeof role === 'string' && { role }),
      ...(isPressable(node) && { pressable: true }),
      ...(isDisabled(node) && { disabled: true }),
      ...(style && Object.keys(style).length > 0 && { style }),
      ...(children.length > 0 && { children }),
    }
  }

  function pressableNodes(node: InspectableNode): InspectableNode[] {
    const own = isPressable(node) ? [node] : []

    return [...own, ...node.children.filter(isNative).flatMap(pressableNodes)]
  }

  function normalized(name: string): string {
    return name.trim().replace(/\s+/g, ' ').toLowerCase()
  }

  function quotedNames(candidates: { name: string }[]): string {
    return candidates.map((candidate) => `"${candidate.name}"`).join(', ') || 'none'
  }

  // An exact name, or the one name containing it. Of several exact matches, the last: a stack keeps the
  // screens below the one on top, which comes after them.
  // ponytail: an inactive tab can still match; tell screens apart by focus if that bites.
  function press(name: string): string {
    const wanted = normalized(name)
    if (!wanted) throw new Error('Name what to press')

    const candidates = pressableNodes(root).map((node) => ({ node, name: accessibleName(node) }))
    const partialMatches = candidates.filter((candidate) =>
      normalized(candidate.name).includes(wanted),
    )
    const match =
      candidates.findLast((candidate) => normalized(candidate.name) === wanted) ??
      (partialMatches.length === 1 ? partialMatches[0] : undefined)

    if (partialMatches.length > 1 && !match) {
      throw new Error(`"${name}" could be ${quotedNames(partialMatches)}: use the whole name`)
    }
    if (!match) {
      throw new Error(`Nothing pressable is named "${name}". Pressable: ${quotedNames(candidates)}`)
    }
    if (isDisabled(match.node)) throw new Error(`"${match.name}" is disabled`)

    globalThis.__dispatch(match.node.id, 'press', {})

    return match.name
  }

  return {
    tree: () => root.children.filter(isNative).map(inspect),
    press,
  }
}
