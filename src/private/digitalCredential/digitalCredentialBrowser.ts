/*
 * Copyright © 2026 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * One entry of the `digital.requests` array passed to
 * `navigator.credentials.get()`.
 */
export interface DigitalCredentialGetRequest {
  protocol: string
  data: object
}

/**
 * The parts of a browser `DigitalCredential` the service consumes.
 */
export interface PresentedDigitalCredential {
  protocol: string
  data: unknown
}

/**
 * The browser's Digital Credentials API, as used by the client.
 */
export interface DigitalCredentialBrowser {
  /**
   * Whether the page can call the Digital Credentials API: the browser
   * exposes it and the page is a secure context.
   */
  isApiAvailable(): boolean

  /**
   * Whether the browser accepts requests in the given protocol.
   */
  allowsProtocol(protocol: string): boolean

  /**
   * Whether the page has transient user activation, or undefined when the
   * browser does not report it.
   */
  hasTransientActivation(): boolean | undefined

  /**
   * The origin of the page.
   */
  origin(): string

  /**
   * Requests a digital credential with `navigator.credentials.get()`. The
   * browser requires this to be called from a user gesture.
   *
   * @returns The browser's result, which is not necessarily a digital
   *     credential.
   */
  get(
    requests: readonly DigitalCredentialGetRequest[],
    signal?: AbortSignal,
  ): Promise<unknown>
}

interface DigitalCredentialStatics {
  userAgentAllowsProtocol?: (protocol: string) => boolean
}

function digitalCredentialStatics(): DigitalCredentialStatics | undefined {
  return (globalThis as { DigitalCredential?: DigitalCredentialStatics })
    .DigitalCredential
}

/**
 * Digital Credentials API of the browser the SDK runs in.
 */
export class DefaultDigitalCredentialBrowser implements DigitalCredentialBrowser {
  isApiAvailable(): boolean {
    return (
      typeof window !== 'undefined' &&
      window.isSecureContext === true &&
      digitalCredentialStatics() !== undefined &&
      typeof navigator.credentials?.get === 'function'
    )
  }

  allowsProtocol(protocol: string): boolean {
    const statics = digitalCredentialStatics()
    if (!statics) {
      return false
    }
    // Browsers that predate userAgentAllowsProtocol pass every protocol
    // through to the platform.
    if (typeof statics.userAgentAllowsProtocol !== 'function') {
      return true
    }
    try {
      return statics.userAgentAllowsProtocol(protocol)
    } catch {
      return false
    }
  }

  hasTransientActivation(): boolean | undefined {
    return navigator.userActivation?.isActive
  }

  origin(): string {
    return window.location.origin
  }

  get(
    requests: readonly DigitalCredentialGetRequest[],
    signal?: AbortSignal,
  ): Promise<unknown> {
    // TypeScript's DOM library does not declare the `digital` member yet.
    const options = { digital: { requests }, signal }
    return navigator.credentials.get(options)
  }
}
