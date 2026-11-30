/*
 * Copyright © 2026 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { DigitalCredentialGetRequest } from '../../private/digitalCredential/digitalCredentialBrowser'
import { VerifiedIdentity } from './verifiedIdentity'

/**
 * A digital credential presentation request prepared by
 * `prepareDigitalCredentialVerification`, ready to be presented by
 * `verifyIdentityWithDigitalCredential` from a user gesture.
 *
 * Only requests returned by `prepareDigitalCredentialVerification` can be
 * presented.
 */
export class DigitalCredentialVerificationRequest {
  /**
   * The Digital Credentials API protocols the browser will be offered, in the
   * order the service listed them.
   */
  readonly protocols: readonly string[]

  /**
   * @param expiresAt When the request expires.
   * @param requests The `navigator.credentials.get()` requests to present.
   *
   * @internal
   */
  constructor(
    /** When the request expires. Prepare a new request after this time. */
    readonly expiresAt: Date,
    /** @internal */
    readonly requests: readonly DigitalCredentialGetRequest[],
  ) {
    this.protocols = requests.map((entry) => entry.protocol)
  }
}

/**
 * The user's residential address, supplied for a digital credential that
 * carries none.
 *
 * @property {string} address Street address. Must not be blank.
 * @property {string} city City.
 * @property {string} state State, abbreviated, e.g. 'NY' not 'New York'.
 * @property {string} postalCode Postal code. Must not be blank.
 * @property {string} country
 *     ISO 3166-1 alpha-2 country code, e.g. US. Must be one of the countries
 *     returned by `listSupportedCountries`.
 */
export interface DigitalCredentialResidentialAddress {
  address: string
  city?: string
  state?: string
  postalCode: string
  country: string
}

/**
 * Options for `verifyIdentityWithDigitalCredential`.
 *
 * @property {AbortSignal} signal
 *     Aborts the browser's credential prompt. The call then rejects with the
 *     signal's abort reason.
 */
export interface VerifyIdentityWithDigitalCredentialOptions {
  signal?: AbortSignal
}

/**
 * A digital credential presentation that the service accepted but cannot
 * complete without the user's residential address. Pass it to
 * `completeDigitalCredentialVerification` with the address before
 * `expiresAt`.
 *
 * Only pending verifications returned by `verifyIdentityWithDigitalCredential`
 * can be completed.
 */
export class PendingDigitalCredentialVerification {
  /**
   * @param expiresAt When the presentation can no longer be completed.
   * @param response The presented credential, as submitted to the service.
   *
   * @internal
   */
  constructor(
    /**
     * When the presentation can no longer be completed. After that, the user
     * must present a credential again.
     */
    readonly expiresAt: Date,
    /** @internal */
    readonly response: string,
  ) {}
}

/**
 * The outcome of presenting a digital credential with
 * `verifyIdentityWithDigitalCredential`.
 *
 * - `completed`: the presentation was processed. The verified identity may
 *   be unverified.
 * - `residentialAddressRequired`: the presented credential carries no
 *   residential address and the service requires one. Collect the user's
 *   address and pass `pending` to `completeDigitalCredentialVerification`.
 */
export type DigitalCredentialVerificationOutcome =
  | { type: 'completed'; verifiedIdentity: VerifiedIdentity }
  | {
      type: 'residentialAddressRequired'
      pending: PendingDigitalCredentialVerification
    }
