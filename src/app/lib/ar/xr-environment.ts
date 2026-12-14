/**
 * Browser environment for markerless (WebXR) scanning.
 *
 * WebXR immersive-ar needs Chrome on an ARCore-supported Android device over
 * HTTPS. In-app browsers (Messenger, Facebook, Instagram, TikTok, LINE and
 * other Android WebViews) do not expose it, and Safari on iOS or iPadOS does
 * not support it. Nothing here tries to force WebXR: it only names the reason
 * so the page can say what to do instead.
 */

export type XrPlatform = 'android' | 'ios' | 'ipados' | 'other'
export type BrowserFamily = 'in-app' | 'chrome' | 'samsung' | 'edge' | 'firefox' | 'safari' | 'other'

export interface XrEnvironmentInput {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  isSecureContext: boolean
  hasXr: boolean
}

export interface XrEnvironment {
  inAppBrowser: boolean
  inAppName: string | null
  platform: XrPlatform
  browserFamily: BrowserFamily
  secure: boolean
  hasXr: boolean
}

const IN_APP_MARKERS: { name: string; pattern: RegExp }[] = [
  // Messenger on Android reports itself as "Orca"; on iOS as MessengerForiOS.
  { name: 'Messenger', pattern: /Orca-Android|MessengerForiOS|\bMessenger\b|FBAN\/MessengerForiOS/ },
  { name: 'Instagram', pattern: /\bInstagram\b/ },
  { name: 'TikTok', pattern: /TikTok|musical_ly|BytedanceWebview/ },
  { name: 'LINE', pattern: /\bLine\// },
  { name: 'Facebook', pattern: /FBAN|FBAV|FB_IAB|FBIOS/ },
]

function detectPlatform(userAgent: string, platform: string | undefined, maxTouchPoints: number | undefined): XrPlatform {
  if (/Android/i.test(userAgent)) return 'android'
  if (/iPad/.test(userAgent)) return 'ipados'
  if (/iPhone|iPod/.test(userAgent)) return 'ios'
  // iPadOS 13+ requests desktop sites and reports a Mac; touch gives it away.
  if ((platform === 'MacIntel' || /Macintosh/.test(userAgent)) && (maxTouchPoints ?? 0) > 1) return 'ipados'
  return 'other'
}

function detectBrowserFamily(userAgent: string): Exclude<BrowserFamily, 'in-app'> {
  if (/SamsungBrowser/.test(userAgent)) return 'samsung'
  if (/Edg(A|iOS)?\//.test(userAgent)) return 'edge'
  if (/Firefox|FxiOS/.test(userAgent)) return 'firefox'
  if (/OPR\/|Opera/.test(userAgent)) return 'other'
  if (/Chrome\/|CriOS/.test(userAgent)) return 'chrome'
  if (/Safari\//.test(userAgent)) return 'safari'
  return 'other'
}

export function detectXrEnvironment(input: XrEnvironmentInput): XrEnvironment {
  const userAgent = input.userAgent ?? ''
  const platform = detectPlatform(userAgent, input.platform, input.maxTouchPoints)
  let inAppName = IN_APP_MARKERS.find((marker) => marker.pattern.test(userAgent))?.name ?? null
  // Any other Android WebView: Chrome's UA with the "; wv)" marker.
  if (!inAppName && platform === 'android' && /;\s*wv\)/.test(userAgent)) inAppName = 'Android WebView'
  const inAppBrowser = inAppName !== null
  return {
    inAppBrowser,
    inAppName,
    platform,
    browserFamily: inAppBrowser ? 'in-app' : detectBrowserFamily(userAgent),
    secure: input.isSecureContext,
    hasXr: input.hasXr,
  }
}

/** Reads the current browser. Call only in the browser. */
export function readXrEnvironment(): XrEnvironment {
  return detectXrEnvironment({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    isSecureContext: window.isSecureContext,
    hasXr: 'xr' in navigator && Boolean((navigator as Navigator & { xr?: unknown }).xr),
  })
}

/** Android intent that opens the same address in Chrome. */
export function chromeIntentUrl(location: { host: string; pathname: string; search: string }): string {
  return `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`
}

export type XrUnavailableKind = 'in_app' | 'apple' | 'insecure' | 'android_no_arcore' | 'unsupported'

export interface XrUnavailableReason {
  kind: XrUnavailableKind
  message: string
  /** Offer the Chrome intent link (Android in-app browsers only). */
  offerChrome: boolean
  /** Offer copying the page address so it can be opened elsewhere. */
  offerCopyLink: boolean
}

export const IN_APP_MESSAGE =
  'Markerless scanning does not run inside Messenger or other in-app browsers. Open this page in Chrome.'
export const APPLE_MESSAGE = 'Safari does not support markerless AR. Use camera/photo inspection.'
export const INSECURE_MESSAGE =
  'Markerless scanning needs a secure HTTPS connection. Open the https:// address of this site, or use camera/photo inspection.'
export const ANDROID_NO_ARCORE_MESSAGE =
  'This device does not report ARCore support. Install or update Google Play Services for AR, or use camera/photo inspection.'
export const UNSUPPORTED_MESSAGE =
  'This device or browser does not support markerless live scanning. Use camera/photo inspection to save evidence without spatial tracking or printed targets.'

/** The specific reason markerless scanning cannot start here. */
export function xrUnavailableReason(env: XrEnvironment): XrUnavailableReason {
  if (env.inAppBrowser) {
    return { kind: 'in_app', message: IN_APP_MESSAGE, offerChrome: env.platform === 'android', offerCopyLink: true }
  }
  if (env.platform === 'ios' || env.platform === 'ipados') {
    return { kind: 'apple', message: APPLE_MESSAGE, offerChrome: false, offerCopyLink: false }
  }
  if (!env.secure) return { kind: 'insecure', message: INSECURE_MESSAGE, offerChrome: false, offerCopyLink: false }
  if (env.platform === 'android') {
    return { kind: 'android_no_arcore', message: ANDROID_NO_ARCORE_MESSAGE, offerChrome: false, offerCopyLink: false }
  }
  return { kind: 'unsupported', message: UNSUPPORTED_MESSAGE, offerChrome: false, offerCopyLink: false }
}

const FAMILY_LABELS: Record<BrowserFamily, string> = {
  'in-app': 'in-app browser',
  chrome: 'Chrome',
  samsung: 'Samsung Internet',
  edge: 'Edge',
  firefox: 'Firefox',
  safari: 'Safari',
  other: 'other browser',
}

/** One line for the collapsible "Device check". */
export function deviceCheckLine(env: XrEnvironment, immersiveArSupported: boolean | null): string {
  const browser = env.inAppBrowser ? `${env.inAppName} (in-app browser)` : FAMILY_LABELS[env.browserFamily]
  const yesNo = (value: boolean) => (value ? 'yes' : 'no')
  const immersive = immersiveArSupported === null ? 'not checked' : yesNo(immersiveArSupported)
  return `Browser: ${browser} · Secure context: ${yesNo(env.secure)} · WebXR present: ${yesNo(env.hasXr)} · immersive-ar supported: ${immersive}`
}
