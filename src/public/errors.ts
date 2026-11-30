/*
 * Copyright © 2023 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

class IdentityVerificationError extends Error {
  constructor(msg?: string) {
    super(msg)
    this.name = this.constructor.name
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor)
    }
  }
}

/**
 * The Verified Identity cannot be found.
 *
 * The Verified Identity attempted to be accessed does not exist or cannot be found.
 */
export class IdentityVerificationRecordNotFoundError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * An attempt to update the Verified Identity has failed.
 */
export class IdentityVerificationUpdateFailedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * The method used for verification is unsupported.
 */
export class UnsupportedVerificationMethodError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * An implausible age was input for verification.
 */
export class ImplausibleAgeError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * An invalid age was input for verification.
 */
export class InvalidAgeError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * An unsupported country was associated with an identity to be verified.
 */
export class UnsupportedCountryError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * An identity verification attempt was initiated from an unsupported network location.
 */
export class UnsupportedNetworkLocationError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * An identity verification attempt was initiated with insufficient information.
 */
export class RequiredIdentityInformationNotProvidedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * Returned for operations requiring an unverified identity, if verification has already
 * completed.
 */
export class IdentityAlreadyVerifiedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * Identity document capture attempts has been exceeded.
 */
export class IdentityCaptureRetriesExceededError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * Identity document capture additional attempts has been prevented.
 */
export class IdentityCaptureRetryBlockedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * Identity data retrieval attempted for a user whose data has been redacted due to
 * policy or is no longer available.
 */
export class IdentityDataRedactedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * Identity verification processing was attempted before consent was recorded.
 */
export class ConsentRequiredError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * Digital credential verification cannot run in this browser: it does not
 * expose the Digital Credentials API, the page is not a secure context, or the
 * browser supports none of the protocols the service requests credentials in.
 * The app can offer another verification method instead.
 */
export class DigitalCredentialNotSupportedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * The user dismissed the browser's digital credential prompt without
 * presenting a credential, or the browser declined the request. Browsers
 * deliberately report both the same way, and do not reveal whether the user
 * holds a credential.
 */
export class DigitalCredentialCancelledError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * The browser failed to request a digital credential, for example because the
 * call was not made from a user gesture, a permissions policy blocks it, or
 * the request was malformed. The browser's error is available as `cause`.
 */
export class DigitalCredentialRequestFailedError extends IdentityVerificationError {
  readonly cause?: unknown

  constructor(msg?: string, cause?: unknown) {
    super(msg)
    this.cause = cause
  }
}

/**
 * The digital credential request issued by the service expired before a
 * credential was presented, or before a pending verification was completed.
 * A new request can be prepared.
 */
export class DigitalCredentialRequestExpiredError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * The presented digital credential was rejected because the wallet response is
 * malformed, not bound to the request it was presented for, or not authentic.
 * A new verification attempt can be started.
 */
export class DigitalCredentialVerificationFailedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * The presented digital credential was issued by an authority the service
 * does not trust. The credential may be genuine; a credential from a different
 * issuer or wallet may be accepted.
 */
export class DigitalCredentialIssuerNotTrustedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * The presented digital credential is not of a type the service accepts, such
 * as an identity pass where only a driving licence is accepted.
 */
export class DigitalCredentialNotAcceptedError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}

/**
 * The presented digital credential is no longer valid: it has expired, or the
 * certificate its issuer signed it with has expired or been revoked. The user
 * may be able to refresh the credential in their wallet.
 */
export class DigitalCredentialNoLongerValidError extends IdentityVerificationError {
  constructor(msg?: string) {
    super(msg)
  }
}
