// The commands that look at and drive the app a dev server is serving, for people and coding agents:
// `nativue reload | logs | tree | press | navigate | screenshot`.
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { screenshotAndroid, screenshotIOS } from './run.mjs'

const SCREENSHOT_BY_PLATFORM = { ios: screenshotIOS, android: screenshotAndroid }

export const APP_COMMANDS = ['reload', 'logs', 'tree', 'press', 'navigate', 'screenshot']

function optionValue(args, name) {
  const index = args.indexOf(name)

  return index === -1 ? undefined : args[index + 1]
}

function positionalArguments(args) {
  return args.filter(
    (argument, index) => !argument.startsWith('--') && !args[index - 1]?.startsWith('--'),
  )
}

async function askDevServer(port, path, body) {
  const options = body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }
  let response

  try {
    response = await fetch(`http://127.0.0.1:${port}${path}`, options)
  } catch {
    throw new Error(
      'No dev server is running: start one with `npm run dev`, `npm run ios` or `npm run android`.',
    )
  }

  const text = await response.text()
  if (!response.ok) throw new Error(text)

  return text
}

async function runInApp(port, name, args, platform) {
  const answer = JSON.parse(await askDevServer(port, '/command', { name, args, platform }))
  if (answer.error) throw new Error(`${answer.platform}: ${answer.error}`)

  return answer
}

function describeView(view) {
  return [
    view.type,
    view.role && `[${view.role}]`,
    view.text && JSON.stringify(view.text),
    view.label && `label=${JSON.stringify(view.label)}`,
    view.pressable && 'pressable',
    view.disabled && 'disabled',
    view.style && JSON.stringify(view.style),
  ]
    .filter(Boolean)
    .join(' ')
}

function treeLines(views, depth = 0) {
  return views.flatMap((view) => [
    `${'  '.repeat(depth)}${describeView(view)}`,
    ...treeLines(view.children ?? [], depth + 1),
  ])
}

async function takeScreenshot(platform, args) {
  const takeScreenshotOn = SCREENSHOT_BY_PLATFORM[platform]
  if (!takeScreenshotOn)
    throw new Error('usage: nativue screenshot <ios | android> [--output file.png]')

  const path = resolve(optionValue(args, '--output') ?? join(tmpdir(), `nativue-${platform}.png`))

  takeScreenshotOn(path)
  console.log(path)
}

export async function runAppCommand(command, args, port) {
  const platform = optionValue(args, '--platform')
  const [argument] = positionalArguments(args)

  if (command === 'reload') {
    await askDevServer(port, '/reload', {})
  } else if (command === 'logs') {
    console.log(await askDevServer(port, '/logs'))
  } else if (command === 'tree') {
    const { platform: answeredPlatform, result } = await runInApp(port, 'tree', [], platform)

    console.log([`# ${answeredPlatform}`, ...treeLines(result)].join('\n'))
  } else if (command === 'press') {
    if (!argument)
      throw new Error('usage: nativue press <text or label> [--platform ios | android]')

    const { platform: answeredPlatform, result } = await runInApp(
      port,
      'press',
      [argument],
      platform,
    )

    console.log(`${answeredPlatform}: pressed "${result}"`)
  } else if (command === 'navigate') {
    if (!argument) throw new Error('usage: nativue navigate <path> [--platform ios | android]')

    await runInApp(port, 'navigate', [argument], platform)
  } else {
    await takeScreenshot(argument, args)
  }
}
