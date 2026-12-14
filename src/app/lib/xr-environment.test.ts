import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  APPLE_MESSAGE,
  ANDROID_NO_ARCORE_MESSAGE,
  IN_APP_MESSAGE,
  INSECURE_MESSAGE,
  chromeIntentUrl,
  detectXrEnvironment,
  deviceCheckLine,
  xrUnavailableReason,
} from './ar/xr-environment'

const UA = {
  messengerAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-X210 Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Safari/537.36 [FB_IAB/Orca-Android;FBAV/489.0.0.53.109;]',
  facebookAndroid:
    'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.40.108;]',
  messengerIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/470.0.0.40.104;FBBV/123;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/5]',
  instagramAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 358.0.0.51.97 Android',
  tiktokAndroid:
    'Mozilla/5.0 (Linux; Android 13; SM-A536E Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 trill_340104 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/musical_ly app_version/34.1.4 ByteLocale/en BytedanceWebview/d8a21c6',
  lineAndroid:
    'Mozilla/5.0 (Linux; Android 12; SM-G991B Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 Line/14.1.1/IAB',
  plainWebView:
    'Mozilla/5.0 (Linux; Android 14; SM-X210 Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Safari/537.36',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-X210) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.135 Safari/537.36',
  ipadosDesktop:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
}

const env = (userAgent: string, extra: Partial<Parameters<typeof detectXrEnvironment>[0]> = {}) =>
  detectXrEnvironment({ userAgent, isSecureContext: true, hasXr: false, ...extra })

describe('XR environment detection', () => {
  test('names in-app browsers from their user agents', () => {
    const cases: [string, string][] = [
      [UA.messengerAndroid, 'Messenger'],
      [UA.messengerIos, 'Messenger'],
      [UA.facebookAndroid, 'Facebook'],
      [UA.instagramAndroid, 'Instagram'],
      [UA.tiktokAndroid, 'TikTok'],
      [UA.lineAndroid, 'LINE'],
      [UA.plainWebView, 'Android WebView'],
    ]
    for (const [userAgent, name] of cases) {
      const result = env(userAgent)
      assert.equal(result.inAppBrowser, true, name)
      assert.equal(result.inAppName, name)
      assert.equal(result.browserFamily, 'in-app')
    }
  })

  test('Chrome on Android is not an in-app browser', () => {
    const result = env(UA.chromeAndroid, { hasXr: true })
    assert.deepEqual(result, { inAppBrowser: false, inAppName: null, platform: 'android', browserFamily: 'chrome', secure: true, hasXr: true })
  })

  test('recognises iPadOS that reports a Mac, and iPhone', () => {
    assert.equal(env(UA.ipadosDesktop, { platform: 'MacIntel', maxTouchPoints: 5 }).platform, 'ipados')
    assert.equal(env(UA.ipadosDesktop, { platform: 'MacIntel', maxTouchPoints: 0 }).platform, 'other')
    assert.equal(env(UA.iphoneSafari).platform, 'ios')
    assert.equal(env(UA.iphoneSafari).browserFamily, 'safari')
    assert.equal(env(UA.messengerIos).platform, 'ios')
  })

  test('gives the specific reason, in order of what the user can fix', () => {
    const messenger = xrUnavailableReason(env(UA.messengerAndroid))
    assert.equal(messenger.kind, 'in_app')
    assert.equal(messenger.message, IN_APP_MESSAGE)
    assert.equal(messenger.offerChrome, true)
    assert.equal(messenger.offerCopyLink, true)

    const messengerIos = xrUnavailableReason(env(UA.messengerIos))
    assert.equal(messengerIos.kind, 'in_app')
    assert.equal(messengerIos.offerChrome, false)
    assert.equal(messengerIos.offerCopyLink, true)

    assert.equal(xrUnavailableReason(env(UA.iphoneSafari)).message, APPLE_MESSAGE)
    assert.equal(xrUnavailableReason(env(UA.chromeAndroid, { isSecureContext: false })).message, INSECURE_MESSAGE)
    assert.equal(xrUnavailableReason(env(UA.chromeAndroid)).message, ANDROID_NO_ARCORE_MESSAGE)
    assert.equal(xrUnavailableReason(env(UA.desktopChrome)).kind, 'unsupported')
  })

  test('new messages are plain: no exclamation marks or em dashes', () => {
    for (const message of [IN_APP_MESSAGE, APPLE_MESSAGE, INSECURE_MESSAGE, ANDROID_NO_ARCORE_MESSAGE]) {
      assert.doesNotMatch(message, /[!—]/)
    }
  })

  test('builds the Chrome intent for the same address', () => {
    assert.equal(
      chromeIntentUrl({ host: 'eprop-view-sand.vercel.app', pathname: '/ar', search: '?inspectionId=abc' }),
      'intent://eprop-view-sand.vercel.app/ar?inspectionId=abc#Intent;scheme=https;package=com.android.chrome;end'
    )
  })

  test('device check line lists browser, secure context, WebXR and immersive-ar', () => {
    assert.equal(
      deviceCheckLine(env(UA.messengerAndroid), false),
      'Browser: Messenger (in-app browser) · Secure context: yes · WebXR present: no · immersive-ar supported: no'
    )
    assert.match(deviceCheckLine(env(UA.chromeAndroid, { hasXr: true }), null), /Browser: Chrome .* WebXR present: yes · immersive-ar supported: not checked/)
  })
})
