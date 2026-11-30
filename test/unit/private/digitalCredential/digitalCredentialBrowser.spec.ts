/*
 * Copyright © 2026 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { DefaultDigitalCredentialBrowser } from '../../../../src/private/digitalCredential/digitalCredentialBrowser'

describe('DefaultDigitalCredentialBrowser', () => {
  const browser = new DefaultDigitalCredentialBrowser()
  const credentialsGet = vi.fn()

  beforeEach(() => {
    credentialsGet.mockReset()
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('navigator', {
      credentials: { get: credentialsGet },
      userActivation: { isActive: true },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('isApiAvailable()', () => {
    it('is false when the browser has no DigitalCredential', () => {
      expect(browser.isApiAvailable()).toBe(false)
    })

    it('is true when the browser has DigitalCredential in a secure context', () => {
      vi.stubGlobal('DigitalCredential', {})
      expect(browser.isApiAvailable()).toBe(true)
    })

    it('is false outside a secure context', () => {
      vi.stubGlobal('DigitalCredential', {})
      vi.stubGlobal('isSecureContext', false)
      expect(browser.isApiAvailable()).toBe(false)
    })

    it('is false when the browser has no credentials container', () => {
      vi.stubGlobal('DigitalCredential', {})
      vi.stubGlobal('navigator', {})
      expect(browser.isApiAvailable()).toBe(false)
    })
  })

  describe('allowsProtocol()', () => {
    it('is false when the browser has no DigitalCredential', () => {
      expect(browser.allowsProtocol('openid4vp-v1-signed')).toBe(false)
    })

    it('asks userAgentAllowsProtocol', () => {
      vi.stubGlobal('DigitalCredential', {
        userAgentAllowsProtocol: (p: string) => p === 'org-iso-mdoc',
      })
      expect(browser.allowsProtocol('org-iso-mdoc')).toBe(true)
      expect(browser.allowsProtocol('openid4vp-v1-signed')).toBe(false)
    })

    it('allows every protocol when the browser predates userAgentAllowsProtocol', () => {
      vi.stubGlobal('DigitalCredential', {})
      expect(browser.allowsProtocol('openid4vp-v1-signed')).toBe(true)
    })

    it('is false when userAgentAllowsProtocol throws', () => {
      vi.stubGlobal('DigitalCredential', {
        userAgentAllowsProtocol: () => {
          throw new TypeError('bad')
        },
      })
      expect(browser.allowsProtocol('openid4vp-v1-signed')).toBe(false)
    })
  })

  it('reports transient activation', () => {
    expect(browser.hasTransientActivation()).toBe(true)
    vi.stubGlobal('navigator', {})
    expect(browser.hasTransientActivation()).toBeUndefined()
  })

  it('reports the page origin', () => {
    expect(browser.origin()).toBe(window.location.origin)
  })

  it('passes the requests and signal to navigator.credentials.get', async () => {
    const credential = { protocol: 'openid4vp-v1-signed', data: {} }
    credentialsGet.mockResolvedValue(credential)
    const requests = [{ protocol: 'openid4vp-v1-signed', data: { a: 1 } }]
    const signal = new AbortController().signal

    await expect(browser.get(requests, signal)).resolves.toBe(credential)
    expect(credentialsGet).toHaveBeenCalledWith({
      digital: { requests },
      signal,
    })
  })
})
