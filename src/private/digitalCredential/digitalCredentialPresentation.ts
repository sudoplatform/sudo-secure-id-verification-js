/*
 * Copyright © 2026 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { FatalError } from '@sudoplatform/sudo-common'
import { isLeft } from 'fp-ts/Either'
import * as t from 'io-ts'
import {
  DigitalCredentialCancelledError,
  DigitalCredentialRequestFailedError,
} from '../../public/errors'
import {
  DigitalCredentialGetRequest,
  PresentedDigitalCredential,
} from './digitalCredentialBrowser'

/**
 * Protocols the service requests credentials in through the DC_API flow:
 * signed OpenID4VP, and the ISO/IEC 18013-7 Annex C mdoc protocol that
 * Safari supports.
 */
export const SERVICE_DIGITAL_CREDENTIAL_PROTOCOLS: readonly string[] = [
  'openid4vp-v1-signed',
  'org-iso-mdoc',
]

/**
 * The DC API request issued by the service: the `digital` member of the
 * options passed to `navigator.credentials.get()`.
 * https://www.w3.org/TR/digital-credentials/#the-digitalcredentialcreaterequest-dictionary
 */
const DigitalCredentialRequestsCodec = t.type({
  requests: t.array(
    t.exact(t.type({ protocol: t.string, data: t.UnknownRecord })),
  ),
})

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Parses the DC API request issued by the service, a JSON object of the form
 * `{ requests: [{ protocol, data }] }`.
 *
 * @throws FatalError if the request is not of that form.
 */
export function parseDigitalCredentialRequests(
  requestJson: string,
): DigitalCredentialGetRequest[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(requestJson)
  } catch {
    throw new FatalError('Digital credential request is not valid JSON')
  }

  const decoded = DigitalCredentialRequestsCodec.decode(parsed)
  if (isLeft(decoded)) {
    throw new FatalError('Digital credential request is malformed')
  }
  const { requests } = decoded.right
  if (requests.length === 0) {
    throw new FatalError('Digital credential request has no requests')
  }
  return requests
}

/**
 * Serialises a credential returned by `navigator.credentials.get()` into the
 * `{ protocol, data }` JSON the service accepts.
 *
 * @throws DigitalCredentialRequestFailedError if the browser returned no
 *     digital credential.
 */
export function serializePresentedCredential(credential: unknown): string {
  if (
    !isObject(credential) ||
    typeof credential.protocol !== 'string' ||
    credential.data === undefined
  ) {
    throw new DigitalCredentialRequestFailedError(
      'Browser did not return a digital credential',
    )
  }
  const presented: PresentedDigitalCredential = {
    protocol: credential.protocol,
    data: credential.data,
  }
  return JSON.stringify(presented)
}

/**
 * Maps an error from `navigator.credentials.get()` to an SDK error.
 *
 * A NotAllowedError covers both a user cancelling and the browser declining
 * the request; the Digital Credentials API makes the two indistinguishable on
 * purpose. An AbortError arises when the page stops being fully active.
 */
export function toPresentationError(err: unknown): Error {
  const name = isObject(err) ? err.name : undefined
  const message = isObject(err) ? String(err.message) : String(err)
  switch (name) {
    case 'NotAllowedError':
    case 'AbortError':
      return new DigitalCredentialCancelledError(message)
    default:
      return new DigitalCredentialRequestFailedError(message, err)
  }
}
