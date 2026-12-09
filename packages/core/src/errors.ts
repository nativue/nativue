// Errors reach `__native.reportError`: logged always, shown over the app in development builds.
export function reportError(error: unknown, contextLines: string[]) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : describe(error)
  const stack = error instanceof Error ? (error.stack ?? '') : ''

  __native.reportError(message, [...contextLines, '', stack].join('\n'))
}

// Promises reject with anything: `{ code: 'E_AUTH' }` reads better as JSON than as [object Object].
function describe(value: unknown) {
  try {
    return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)
  } catch {
    return Object.prototype.toString.call(value)
  }
}
