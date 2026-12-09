// A compiler transform for <StatusBar>'s style, which is the bar's, not CSS.

// Vue's AST node types.
const ELEMENT = 1
const ATTRIBUTE = 6
const DIRECTIVE = 7
const SIMPLE_EXPRESSION = 4
const CAN_STRINGIFY = 3

/**
 * <StatusBar style="light" />: Vue parses a static style as CSS, which leaves {}. Turned into
 * :style="'light'" from the parent, before Vue's own transform reaches the <StatusBar>. By tag name:
 * an app's own component called StatusBar gets its static style as a string too.
 */
export function keepStatusBarStyle(node) {
  for (const child of node.children ?? []) {
    if (child.type !== ELEMENT || !['StatusBar', 'status-bar'].includes(child.tag)) continue

    // Next to a :style, Vue merges both through its CSS parser anyway.
    if (child.props.some(isBoundStyle)) continue

    child.props = child.props
      .filter((prop) => !(isStaticStyle(prop) && !prop.value?.content)) // <StatusBar style />: 'auto'
      .map((prop) =>
        isStaticStyle(prop)
          ? boundAttribute('style', JSON.stringify(prop.value.content), prop.loc)
          : prop,
      )
  }
}

function isStaticStyle(prop) {
  return prop.type === ATTRIBUTE && prop.name === 'style'
}

function isBoundStyle(prop) {
  return prop.type === DIRECTIVE && prop.name === 'bind' && prop.arg?.content === 'style'
}

function boundAttribute(name, expression, location) {
  const simpleExpression = (content, isStatic) => ({
    type: SIMPLE_EXPRESSION,
    content,
    isStatic,
    constType: CAN_STRINGIFY,
    loc: location,
  })

  return {
    type: DIRECTIVE,
    name: 'bind',
    rawName: `:${name}`,
    arg: simpleExpression(name, true),
    exp: simpleExpression(expression, false),
    modifiers: [],
    loc: location,
  }
}
