/*
 * Copyright © 2023 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DefaultLogger,
  FatalError,
  IllegalArgumentError,
  Logger,
  NotSignedInError,
} from '@sudoplatform/sudo-common'
import {
  SignInGuard,
  SudoPlatformSignInCallback,
  SudoUserClient,
} from '@sudoplatform/sudo-user'
import { ApiClient } from '../private/client/apiClient'
import {
  getIdentityVerificationServiceConfig,
  IdentityVerificationServiceConfig,
} from '../private/config'
import {
  DefaultDigitalCredentialBrowser,
  DigitalCredentialBrowser,
  DigitalCredentialGetRequest,
} from '../private/digitalCredential/digitalCredentialBrowser'
import {
  parseDigitalCredentialRequests,
  serializePresentedCredential,
  SERVICE_DIGITAL_CREDENTIAL_PROTOCOLS,
  toPresentationError,
} from '../private/digitalCredential/digitalCredentialPresentation'
import { DigitalCredentialFlow } from '../gen/graphql-types'
import { SudoSecureIdVerificationClientPrivateOptions } from '../private/privateOptions'
import { DigitalCredentialResidentialAddressTransformer } from '../private/transformers/digitalCredentialResidentialAddressTransformer'
import { VerifiedIdentityTransformer } from '../private/transformers/verifiedIdentityTransformer'
import { VerifyIdentityDocumentInputTransformer } from '../private/transformers/verifyIdentityDocumentInputTransformer'
import { VerifyIdentityInputTransformer } from '../private/transformers/verifyIdentityInputTransformer'
import { IdentityDocumentCaptureInfoTransformer } from '../private/transformers/idDocumentCaptureInfoTransformer'
import {
  DigitalCredentialResidentialAddress,
  DigitalCredentialVerificationOutcome,
  DigitalCredentialVerificationRequest,
  IdDocumentCaptureInitiationInfo,
  IdentityDataProcessingConsentContent,
  IdentityDataProcessingConsentContentInput,
  IdentityDataProcessingConsentInput,
  IdentityDataProcessingConsentResponse,
  IdentityDataProcessingConsentStatus,
  PendingDigitalCredentialVerification,
  VerificationMethod,
  VerifiedIdentity,
  VerifyIdentityDocumentInput,
  VerifyIdentityInput,
  VerifyIdentityWithDigitalCredentialOptions,
} from './types'
import {
  DigitalCredentialNotSupportedError,
  DigitalCredentialRequestExpiredError,
  DigitalCredentialRequestFailedError,
} from './errors'
import { SudoSecureIdVerificationClientOptions } from './types/sudoIdentityVerificationClientOptions'
import { IdentityDataProcessingConsentContentTransformer } from '../private/transformers/identityDataProcessingConsentContentTransformer'
import { IdentityDataProcessingConsentStatusTransformer } from '../private/transformers/identityDataProcessingConsentStatusTransformer'
import { IdentityDataProcessingConsentInputTransformer } from '../private/transformers/identityDataProcessingConsentInputTransformer'

/**
 * Client interface for accessing Secure ID Verification service.
 */
export interface SudoSecureIdVerificationClient {
  /**
   * Resets internal state and clear any cached data.
   */
  reset(): Promise<void>

  /**
   * Sets an optional callback to handle sign-in when operations are attempted
   * while not signed in.
   *
   * When set, all operations (excepting subscriptions and initialization/reset) will
   * check sign-in status before performing their normal behavior. If the client is
   * not signed in, the callback will be invoked to allow the host app to perform
   * sign-in. Once the callback completes, then the client will attempt the original
   * operation that triggered the callback.
   * If the callback throws an error, then the error will be propagated to the caller
   * and the original operation will not be attempted.
   * To clear the callback, call this method with no arguments or undefined.
   */
  setSignInCallback(callback?: SudoPlatformSignInCallback): void

  /**
   * Retrieves the list of countries for which secure ID verification is supported in the
   * environment.
   *
   * @returns List of ISO 3166-1 alpha-2 country codes.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  listSupportedCountries(): Promise<string[]>

  /**
   * Retrieves whether face images must be provided as part of ID document
   * verification.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  isFaceImageRequiredWithDocumentVerification(): Promise<boolean>

  /**
   * Retrieves whether face images must be provided as part of ID document
   * capture.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  isFaceImageRequiredWithDocumentCapture(): Promise<boolean>

  /**
   * Retrieves whether initiateIdentityDocumentCapture() can be called in the configured
   * service environment.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  isDocumentCaptureInitiationEnabled(): Promise<boolean>

  /**
   * Retrieves whether consent is required before identity verification can succeed in the configured
   * service environment.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  isConsentRequiredForVerification(): Promise<boolean>

  /**
   * Retrieves whether identity can be verified with a digital credential,
   * such as a mobile driver's licence, in this browser. True when the service
   * accepts digital credentials and the browser exposes the Digital
   * Credentials API with a protocol the service requests credentials in.
   *
   * Does not reveal whether the user holds a credential; browsers deliberately
   * make that undetectable.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  isDigitalCredentialVerificationAvailable(): Promise<boolean>

  /**
   * Queries the current identity verification status for the signed in user.
   *
   * @returns Verified identity results.
   *
   * @throws NotSignedInError
   * @throws ServiceError
   * @throws UnknownGraphQLError
   * @throws FatalError
   */
  checkIdentityVerification(): Promise<VerifiedIdentity>

  /**
   * Attempts to verify identity based on provided personally identifiable information (PII).
   *
   * @param {VerifyIdentityInput} pii Dictionary of personally identifiable information required to verify identity.
   *
   * @returns Verified identity results.
   *
   * @throws NotSignedInError
   * @throws {@link ImplausibleAgeError}
   * @throws {@link InvalidAgeError}
   * @throws {@link UnsupportedVerificationMethodError}
   * @throws {@link UnsupportedCountryError}
   * @throws {@link UnsupportedNetworkLocationError}
   * @throws ServiceError
   * @throws UnknownGraphQLError
   * @throws FatalError
   */
  verifyIdentity(pii: VerifyIdentityInput): Promise<VerifiedIdentity>

  /**
   * Attempts to verify identity based on provided identity documents.
   *
   * @returns Verified identity results.
   *
   * @param {VerifyIdentityDocumentInput} idDocumentInfo Identity document information
   *
   * @throws NotSignedInError
   * @throws {@link ImplausibleAgeError}
   * @throws {@link InvalidAgeError}
   * @throws {@link UnsupportedVerificationMethodError}
   * @throws {@link UnsupportedCountryError}
   * @throws {@link UnsupportedNetworkLocationError}
   * @throws ServiceError
   * @throws UnknownGraphQLError
   * @throws FatalError
   */
  verifyIdentityDocument(
    idDocumentInfo: VerifyIdentityDocumentInput,
  ): Promise<VerifiedIdentity>

  /**
   * Attempts to extracts identity information from provided identity documents,
   * and then use that to verify identity.
   *
   * @returns Verified identity results.
   *
   * @param {VerifyIdentityDocumentInput} idDocumentInfo Identity document information
   *
   * @throws NotSignedInError
   * @throws {@link ImplausibleAgeError}
   * @throws {@link InvalidAgeError}
   * @throws {@link UnsupportedVerificationMethodError}
   * @throws {@link UnsupportedCountryError}
   * @throws {@link UnsupportedNetworkLocationError}
   * @throws ServiceError
   * @throws UnknownGraphQLError
   * @throws FatalError
   */
  captureAndVerifyIdentityDocument(
    idDocumentInfo: VerifyIdentityDocumentInput,
  ): Promise<VerifiedIdentity>

  /**
   * Attempt to initiate ID document capture using underlying provider's web
   * based method.
   *
   * @returns Information a client can use to initiate document capture.
   *
   * @throws NotSignedInError
   * @throws {@link IdentityAlreadyVerifiedError}
   * @throws ServiceError
   * @throws UnknownGraphQLError
   * @throws FatalError
   */
  initiateIdentityDocumentCapture(): Promise<IdDocumentCaptureInitiationInfo>

  /**
   * Fetches a digital credential presentation request bound to the page's
   * origin, filtered to the protocols this browser supports.
   *
   * Call this ahead of the user's click, then call
   * {@link verifyIdentityWithDigitalCredential} from the click handler, so that
   * the browser's credential prompt opens within the click's user activation.
   * While a request is pending, the service returns the same request again,
   * so calling this again before `expiresAt` is cheap.
   *
   * @returns The prepared request.
   *
   * @throws NotSignedInError
   * @throws {@link DigitalCredentialNotSupportedError}
   *     if this browser cannot present a digital credential for the service.
   * @throws {@link IdentityAlreadyVerifiedError}
   * @throws {@link IdentityCaptureRetriesExceededError}
   * @throws {@link UnsupportedVerificationMethodError}
   *     if the service does not accept digital credentials.
   * @throws {@link ConsentRequiredError}
   * @throws IllegalArgumentError
   *     if the service does not permit the page's origin.
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  prepareDigitalCredentialVerification(): Promise<DigitalCredentialVerificationRequest>

  /**
   * Presents a prepared request through the browser's credential prompt, then
   * submits the presented credential to the service for verification.
   *
   * Must be called synchronously from a user gesture handler, such as a click
   * handler, without awaiting anything first: browsers only open the prompt
   * within the gesture's user activation.
   *
   * A successful verification completes identity verification on its own;
   * {@link verifyIdentity} is not required.
   *
   * Where the service requires a residential address and the presented
   * credential carries none, such as a Google Wallet ID pass, the outcome is
   * `residentialAddressRequired`. Collect the user's address and pass the
   * outcome's `pending` verification to
   * {@link completeDigitalCredentialVerification}.
   *
   * @param {DigitalCredentialVerificationRequest} request
   *     A request returned by {@link prepareDigitalCredentialVerification}.
   * @param {VerifyIdentityWithDigitalCredentialOptions} options
   *     Abort signal for the browser's credential prompt.
   *
   * @returns Verification outcome.
   *
   * @throws NotSignedInError
   * @throws IllegalArgumentError
   *     if the request was not returned by
   *     {@link prepareDigitalCredentialVerification}.
   * @throws {@link DigitalCredentialRequestExpiredError}
   * @throws {@link DigitalCredentialCancelledError}
   * @throws {@link DigitalCredentialRequestFailedError}
   * @throws {@link DigitalCredentialVerificationFailedError}
   * @throws {@link DigitalCredentialIssuerNotTrustedError}
   * @throws {@link DigitalCredentialNotAcceptedError}
   * @throws {@link DigitalCredentialNoLongerValidError}
   * @throws {@link UnsupportedCountryError}
   * @throws {@link RequiredIdentityInformationNotProvidedError}
   *     if the request's presentations were submitted without a residential
   *     address too many times; prepare a new request.
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  verifyIdentityWithDigitalCredential(
    request: DigitalCredentialVerificationRequest,
    options?: VerifyIdentityWithDigitalCredentialOptions,
  ): Promise<DigitalCredentialVerificationOutcome>

  /**
   * Completes a digital credential verification that requires the user's
   * residential address, by submitting the presentation again with the
   * address. The user does not present a credential again.
   *
   * The service verifies the address against the identity verification
   * provider's records, using the name and date of birth from the credential.
   *
   * @param {PendingDigitalCredentialVerification} pending
   *     The pending verification from a `residentialAddressRequired` outcome
   *     of {@link verifyIdentityWithDigitalCredential}.
   * @param {DigitalCredentialResidentialAddress} address
   *     The user's residential address.
   *
   * @returns Verified identity results, which are unverified if the address
   *     was not verified.
   *
   * @throws NotSignedInError
   * @throws IllegalArgumentError
   *     if the pending verification was not returned by
   *     {@link verifyIdentityWithDigitalCredential}, or the
   *     address omits a required field; a corrected address may be submitted
   *     again.
   * @throws {@link DigitalCredentialRequestExpiredError}
   *     if the pending verification has expired; prepare a new request.
   * @throws {@link UnsupportedCountryError}
   *     if the address is not in a supported country; it may be corrected and
   *     submitted again.
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  completeDigitalCredentialVerification(
    pending: PendingDigitalCredentialVerification,
    address: DigitalCredentialResidentialAddress,
  ): Promise<VerifiedIdentity>

  /**
   * Retrieves the content for identity data processing consent, for a given preferred language
   * (in RFC 5646 format) and content type.
   *
   * @param {IdentityDataProcessingConsentContentInput} input
   *     Preferred content type and language for consent content.
   * @returns Consent content for the given preferences.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  getIdentityDataProcessingConsentContent(
    input: IdentityDataProcessingConsentContentInput,
  ): Promise<IdentityDataProcessingConsentContent>

  /**
   * Withdraws the user's identity data processing consent.
   *
   * @returns Response indicating if the withdrawal was processed.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  withdrawIdentityDataProcessingConsent(): Promise<IdentityDataProcessingConsentResponse>

  /**
   * Retrieves the user's current identity data processing consent status.
   *
   * @returns Consent status for the user.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  getIdentityDataProcessingConsentStatus(): Promise<IdentityDataProcessingConsentStatus>

  /**
   * Provides the user's identity data processing consent.
   *
   * @param {IdentityDataProcessingConsentInput} input
   *     Consent content, content type, and language.
   * @returns Response indicating if the consent was processed.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  provideIdentityDataProcessingConsent(
    input: IdentityDataProcessingConsentInput,
  ): Promise<IdentityDataProcessingConsentResponse>
}

/**
 * Implementation of Secure ID Verification client.
 */
export class DefaultSudoSecureIdVerificationClient implements SudoSecureIdVerificationClient {
  private readonly sudoUserClient: SudoUserClient
  private readonly apiClient: ApiClient
  private readonly identityVerificationServiceConfig: IdentityVerificationServiceConfig
  private readonly signInGuard: SignInGuard
  private readonly logger: Logger
  private readonly digitalCredentialBrowser: DigitalCredentialBrowser

  /**
   * Initializes the Secure ID Verification client.
   *
   * @param {SudoSecureIdVerificationClientOptions} options
   *    Specify the SudoUserClient and Logger to use. If no Logger is
   *    specified, a new one is constructed.
   *
   * @throws ConfigurationSetNotFoundError
   *     If identity verification service is not configured in the environment
   */
  constructor(options: SudoSecureIdVerificationClientOptions) {
    this.sudoUserClient = options.sudoUserClient
    this.logger =
      options.logger ?? new DefaultLogger('Sudo Secure Id Verification', 'info')
    this.logger.info('Initializing the client.')

    const privateOptions =
      options as SudoSecureIdVerificationClientPrivateOptions

    this.identityVerificationServiceConfig =
      privateOptions.identityVerificationServiceConfig ??
      getIdentityVerificationServiceConfig()

    this.apiClient = privateOptions.apiClient ?? new ApiClient()
    this.signInGuard =
      privateOptions.signInGuard ?? new SignInGuard(this.sudoUserClient)
    this.digitalCredentialBrowser =
      privateOptions.digitalCredentialBrowser ??
      new DefaultDigitalCredentialBrowser()
  }

  /**
   * Resets internal state and clear any cached data.
   */
  reset(): Promise<void> {
    return this.apiClient.reset()
  }

  /**
   * Sets an optional callback to handle sign-in when operations are attempted
   * while not signed in.
   */
  public setSignInCallback(callback?: SudoPlatformSignInCallback): void {
    this.signInGuard.setCallback(callback)
  }

  /**
   * Retrieves the list of countries for which secure ID verification is supported in the
   * environment.
   *
   * @returns List of ISO 3166-1 alpha-2 country codes.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async listSupportedCountries(): Promise<string[]> {
    await this.ensureSignedIn()

    this.logger.info('Listing supported countries for identity verification')
    const capabilities = await this.apiClient.getCapabilities()
    return capabilities.supportedCountries
  }

  /**
   * Retrieves whether face images must be provided as part of ID document
   * verification.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async isFaceImageRequiredWithDocumentVerification(): Promise<boolean> {
    await this.ensureSignedIn()

    this.logger.info(
      'Determining requirement to provide face image with ID document verification.',
    )
    const capabilities = await this.apiClient.getCapabilities()
    return capabilities.faceImageRequiredWithDocumentVerification
  }

  /**
   * Retrieves whether face images must be provided as part of ID document
   * capture.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async isFaceImageRequiredWithDocumentCapture(): Promise<boolean> {
    await this.ensureSignedIn()

    this.logger.info(
      'Determining requirement to provide face image with ID document capture.',
    )
    const capabilities = await this.apiClient.getCapabilities()
    return capabilities.faceImageRequiredWithDocumentCapture
  }

  /**
   * Retrieves whether initiateIdentityDocumentCapture() can be called in the configured
   * service environment.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async isDocumentCaptureInitiationEnabled(): Promise<boolean> {
    await this.ensureSignedIn()

    this.logger.info(
      'Determining requirement to provide face image with ID document',
    )
    const capabilities = await this.apiClient.getCapabilities()
    return capabilities.canInitiateDocumentCapture
  }

  /**
   * Retrieves whether consent is required before identity verification can succeed in the configured
   * service environment.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async isConsentRequiredForVerification(): Promise<boolean> {
    await this.ensureSignedIn()
    this.logger.info(
      'Determining requirement to provide consent before identity verification may proceed',
    )
    const capabilities = await this.apiClient.getCapabilities()
    return capabilities.consentRequired
  }

  /**
   * Retrieves whether identity can be verified with a digital credential in
   * this browser.
   *
   * @returns Boolean
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async isDigitalCredentialVerificationAvailable(): Promise<boolean> {
    await this.ensureSignedIn()

    this.logger.info(
      'Determining availability of digital credential verification',
    )
    const browser = this.digitalCredentialBrowser
    const browserCanRequest =
      browser.isApiAvailable() &&
      SERVICE_DIGITAL_CREDENTIAL_PROTOCOLS.some((protocol) =>
        browser.allowsProtocol(protocol),
      )
    if (!browserCanRequest) {
      return false
    }

    const capabilities = await this.apiClient.getCapabilities()
    return capabilities.canVerifyWithDigitalCredential
  }

  /**
   * Queries the current identity verification status for the signed in user.
   *
   * @returns Verified identity results.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async checkIdentityVerification(): Promise<VerifiedIdentity> {
    await this.ensureSignedIn()

    this.logger.info('Retrieving current identity verification status')
    const verifiedIdentity = await this.apiClient.checkIdentityVerification()
    return VerifiedIdentityTransformer.toEntity(verifiedIdentity)
  }

  /**
   * Attempts to verify identity based on provided personally identifiable information (PII).
   *
   * @param {VerifyIdentityInput} pii
   *     Dictionary of personally identifiable information required to
   *     verify identity. The verificationMethod property must be absent
   *     or set to {@link VerificationMethod.KnowledgeOfPII}
   *
   * @returns Verified identity results.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async verifyIdentity(pii: VerifyIdentityInput): Promise<VerifiedIdentity> {
    await this.ensureSignedIn()

    this.logger.info('Verifying identity using PII')
    if (!pii.verificationMethod) {
      pii.verificationMethod = VerificationMethod.KnowledgeOfPII
    }
    if (pii.verificationMethod !== VerificationMethod.KnowledgeOfPII) {
      throw new IllegalArgumentError(
        `${pii.verificationMethod} is not a supported verification method for verifyIdentity`,
      )
    }

    const input = VerifyIdentityInputTransformer.toGraphQL(pii)

    const verifiedIdentity = await this.apiClient.verifyIdentity(input)

    return VerifiedIdentityTransformer.toEntity(verifiedIdentity)
  }

  /**
   * Attempts to verify identity based on provided identity documents.
   *
   * @returns Verified identity results.
   *
   * @param {VerifyIdentityDocumentInput} idDocumentInfo
   *     Identity document information. The verificationMethod property must
   *     be absent or set to {@link VerificationMethod.GovernmentID}
   *
   * @throws NotSignedInError
   * @throws ConsentRequiredError
   * @throws IllegalArgumentError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async verifyIdentityDocument(
    idDocumentInfo: VerifyIdentityDocumentInput,
  ): Promise<VerifiedIdentity> {
    await this.ensureSignedIn()

    this.logger.info('Verifying identity using document')

    if (!idDocumentInfo.verificationMethod) {
      idDocumentInfo.verificationMethod = VerificationMethod.GovernmentID
    }
    if (idDocumentInfo.verificationMethod !== VerificationMethod.GovernmentID) {
      throw new IllegalArgumentError(
        `${idDocumentInfo.verificationMethod} is not a supported verification method for verifyIdentityDocument`,
      )
    }

    const input =
      VerifyIdentityDocumentInputTransformer.toGraphQL(idDocumentInfo)

    const verifiedIdentity = await this.apiClient.verifyIdentityDocument(input)

    return VerifiedIdentityTransformer.toEntity(verifiedIdentity)
  }

  /**
   * Attempts to extracts identity information from provided identity documents,
   * and then use that to verify identity.
   *
   * @returns Verified identity results.
   *
   * @param {VerifyIdentityDocumentInput} idDocumentInfo
   *     Identity document information. The verificationMethod property must
   *     be absent or set to {@link VerificationMethod.GovernmentID}
   *
   * @throws NotSignedInError
   * @throws IllegalArgumentError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async captureAndVerifyIdentityDocument(
    idDocumentInfo: VerifyIdentityDocumentInput,
  ): Promise<VerifiedIdentity> {
    await this.ensureSignedIn()

    this.logger.info('Capture identity from document and verify')

    if (!idDocumentInfo.verificationMethod) {
      idDocumentInfo.verificationMethod = VerificationMethod.GovernmentID
    }
    if (idDocumentInfo.verificationMethod !== VerificationMethod.GovernmentID) {
      throw new IllegalArgumentError(
        `${idDocumentInfo.verificationMethod} is not a supported verification method for verifyIdentityDocument`,
      )
    }

    const input =
      VerifyIdentityDocumentInputTransformer.toGraphQL(idDocumentInfo)

    const verifiedIdentity =
      await this.apiClient.captureAndVerifyIdentityDocument(input)

    return VerifiedIdentityTransformer.toEntity(verifiedIdentity)
  }

  /**
   * Attempt to initiate ID document capture using underlying provider's web
   * based method.
   *
   * @returns Information a client can use to initiate document capture.
   *
   * @throws NotSignedInError
   * @throws {@link IdentityAlreadyVerifiedError}
   * @throws ServiceError
   * @throws UnknownGraphQLError
   * @throws FatalError
   */
  async initiateIdentityDocumentCapture(): Promise<IdDocumentCaptureInitiationInfo> {
    await this.ensureSignedIn()

    this.logger.info('Initiate identity document capture')

    const idDocumentCaptureInitiationInfo =
      await this.apiClient.initiateIdentityDocumentCapture()

    return IdentityDocumentCaptureInfoTransformer.toEntity(
      idDocumentCaptureInitiationInfo,
    )
  }

  /**
   * Fetches a digital credential presentation request bound to the page's
   * origin, filtered to the protocols this browser supports.
   *
   * @returns The prepared request.
   *
   * @throws NotSignedInError
   * @throws {@link DigitalCredentialNotSupportedError}
   * @throws {@link IdentityAlreadyVerifiedError}
   * @throws {@link IdentityCaptureRetriesExceededError}
   * @throws {@link UnsupportedVerificationMethodError}
   * @throws {@link ConsentRequiredError}
   * @throws IllegalArgumentError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async prepareDigitalCredentialVerification(): Promise<DigitalCredentialVerificationRequest> {
    await this.ensureSignedIn()

    this.logger.info('Preparing digital credential verification')
    const browser = this.digitalCredentialBrowser
    if (!browser.isApiAvailable()) {
      throw new DigitalCredentialNotSupportedError(
        'This browser does not support the Digital Credentials API',
      )
    }

    const initiated =
      await this.apiClient.initiateDigitalCredentialVerification({
        flow: DigitalCredentialFlow.DcApi,
        origin: browser.origin(),
      })
    if (initiated.flow.__typename !== 'DcApiFlowRequest') {
      throw new FatalError(
        `Unexpected digital credential flow: ${initiated.flow.__typename}`,
      )
    }

    // Some browsers reject the whole call if any entry has a protocol they do
    // not recognise, so only the entries the browser allows are presented.
    const requests = parseDigitalCredentialRequests(
      initiated.flow.requestJson,
    ).filter((entry) => browser.allowsProtocol(entry.protocol))
    if (requests.length === 0) {
      throw new DigitalCredentialNotSupportedError(
        'This browser supports none of the protocols the service requested a digital credential in',
      )
    }

    return new DigitalCredentialVerificationRequest(
      new Date(initiated.expiryAtEpochSeconds * 1000),
      requests,
    )
  }

  /**
   * Presents a prepared request through the browser's credential prompt, then
   * submits the presented credential to the service for verification. Must be
   * called synchronously from a user gesture handler.
   *
   * @param {DigitalCredentialVerificationRequest} request
   *     A request returned by {@link prepareDigitalCredentialVerification}.
   * @param {VerifyIdentityWithDigitalCredentialOptions} options
   *     Abort signal for the browser's credential prompt.
   *
   * @returns Verification outcome.
   *
   * @throws NotSignedInError
   * @throws IllegalArgumentError
   * @throws {@link DigitalCredentialRequestExpiredError}
   * @throws {@link DigitalCredentialCancelledError}
   * @throws {@link DigitalCredentialRequestFailedError}
   * @throws {@link DigitalCredentialVerificationFailedError}
   * @throws {@link DigitalCredentialIssuerNotTrustedError}
   * @throws {@link DigitalCredentialNotAcceptedError}
   * @throws {@link DigitalCredentialNoLongerValidError}
   * @throws {@link UnsupportedCountryError}
   * @throws {@link RequiredIdentityInformationNotProvidedError}
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async verifyIdentityWithDigitalCredential(
    request: DigitalCredentialVerificationRequest,
    options: VerifyIdentityWithDigitalCredentialOptions = {},
  ): Promise<DigitalCredentialVerificationOutcome> {
    // Nothing is awaited before the browser is asked for a credential, so the
    // request is made within the calling user gesture's activation. Sign-in is
    // checked afterwards, before the credential is submitted.
    this.logger.info('Verifying identity with a digital credential')
    if (!(request instanceof DigitalCredentialVerificationRequest)) {
      throw new IllegalArgumentError(
        'Digital credential request was not prepared by prepareDigitalCredentialVerification',
      )
    }
    if (isExpired(request.expiresAt)) {
      throw new DigitalCredentialRequestExpiredError(
        'Digital credential request has expired',
      )
    }
    if (this.digitalCredentialBrowser.hasTransientActivation() === false) {
      throw new DigitalCredentialRequestFailedError(
        'verifyIdentityWithDigitalCredential must be called from a user gesture handler',
      )
    }

    const response = await this.presentDigitalCredential(
      request.requests,
      options.signal,
    )

    // The service rejects a response for an expired request too, but not with
    // a typed error.
    if (isExpired(request.expiresAt)) {
      throw new DigitalCredentialRequestExpiredError(
        'Digital credential request expired before a credential was presented',
      )
    }
    await this.ensureSignedIn()

    const result = await this.apiClient.finalizeDigitalCredentialVerification({
      response,
    })
    if (!result.residentialAddressRequired) {
      return {
        type: 'completed',
        verifiedIdentity: VerifiedIdentityTransformer.toEntity(
          result.verifiedIdentity,
        ),
      }
    }

    return {
      type: 'residentialAddressRequired',
      pending: new PendingDigitalCredentialVerification(
        request.expiresAt,
        response,
      ),
    }
  }

  /**
   * Completes a digital credential verification that requires the user's
   * residential address, by submitting the presentation again with the
   * address.
   *
   * @param {PendingDigitalCredentialVerification} pending
   *     The pending verification from a `residentialAddressRequired` outcome
   *     of {@link verifyIdentityWithDigitalCredential}.
   * @param {DigitalCredentialResidentialAddress} address
   *     The user's residential address.
   *
   * @returns Verified identity results.
   *
   * @throws NotSignedInError
   * @throws IllegalArgumentError
   * @throws {@link DigitalCredentialRequestExpiredError}
   * @throws {@link UnsupportedCountryError}
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async completeDigitalCredentialVerification(
    pending: PendingDigitalCredentialVerification,
    address: DigitalCredentialResidentialAddress,
  ): Promise<VerifiedIdentity> {
    await this.ensureSignedIn()

    this.logger.info(
      'Completing digital credential verification with a residential address',
    )
    if (!(pending instanceof PendingDigitalCredentialVerification)) {
      throw new IllegalArgumentError(
        'Pending digital credential verification was not returned by verifyIdentityWithDigitalCredential',
      )
    }
    // The service rejects a response for an expired request too, but not with
    // a typed error.
    if (isExpired(pending.expiresAt)) {
      throw new DigitalCredentialRequestExpiredError(
        'Pending digital credential verification has expired',
      )
    }

    const result = await this.apiClient.finalizeDigitalCredentialVerification({
      response: pending.response,
      residentialAddress:
        DigitalCredentialResidentialAddressTransformer.toGraphQL(address),
    })
    // The service only asks for an address when a submission has none.
    if (result.residentialAddressRequired) {
      throw new FatalError(
        'Service required a residential address although one was supplied',
      )
    }
    return VerifiedIdentityTransformer.toEntity(result.verifiedIdentity)
  }

  /**
   * Retrieves the content for identity data processing consent, for a given preferred language
   * (in RFC 5646 format) and content type.
   *
   * @param {IdentityDataProcessingConsentContentInput} input
   *     Preferred content type and language for consent content.
   * @returns Consent content for the given preferences.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async getIdentityDataProcessingConsentContent(
    input: IdentityDataProcessingConsentContentInput,
  ): Promise<IdentityDataProcessingConsentContent> {
    await this.ensureSignedIn()
    this.logger.info('Retrieving identity data processing consent content')
    // The input shape for the public API matches the GraphQL input so no explicit conversion is required
    const content =
      await this.apiClient.getIdentityDataProcessingConsentContent(input)
    return IdentityDataProcessingConsentContentTransformer.toEntity(content)
  }

  /**
   * Withdraws the user's identity data processing consent.
   *
   * @returns Response indicating if the withdrawal was processed.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async withdrawIdentityDataProcessingConsent(): Promise<IdentityDataProcessingConsentResponse> {
    await this.ensureSignedIn()
    this.logger.info('Withdrawing identity data processing consent')
    const response =
      await this.apiClient.withdrawIdentityDataProcessingConsent()
    return { processed: response.processed }
  }

  /**
   * Retrieves the user's current identity data processing consent status.
   *
   * @returns Consent status for the user.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async getIdentityDataProcessingConsentStatus(): Promise<IdentityDataProcessingConsentStatus> {
    await this.ensureSignedIn()
    this.logger.info('Retrieving identity data processing consent status')
    const status = await this.apiClient.getIdentityDataProcessingConsentStatus()
    return IdentityDataProcessingConsentStatusTransformer.toEntity(status)
  }

  /**
   * Provides the user's identity data processing consent.
   *
   * @param {IdentityDataProcessingConsentContentInput} input
   *     Consent content, content type, and language.
   * @returns Response indicating if the consent was processed.
   *
   * @throws NotSignedInError
   * @throws UnknownGraphQLError
   * @throws ServiceError
   * @throws FatalError
   */
  async provideIdentityDataProcessingConsent(
    input: IdentityDataProcessingConsentInput,
  ): Promise<IdentityDataProcessingConsentResponse> {
    await this.ensureSignedIn()
    this.logger.info('Providing identity data processing consent')
    const gqlInput =
      IdentityDataProcessingConsentInputTransformer.toGraphQL(input)
    const response =
      await this.apiClient.provideIdentityDataProcessingConsent(gqlInput)
    return { processed: response.processed }
  }

  /**
   * Requests a credential from the browser for the given requests. The browser
   * is called before this first awaits, so it runs within the caller's user
   * activation.
   *
   * @returns The presented credential, serialised for the service.
   */
  private async presentDigitalCredential(
    requests: readonly DigitalCredentialGetRequest[],
    signal?: AbortSignal,
  ): Promise<string> {
    let credential: unknown
    try {
      credential = await this.digitalCredentialBrowser.get(requests, signal)
    } catch (err) {
      // An abort the caller requested rejects with the caller's own reason.
      if (signal?.aborted) {
        throw signal.reason
      }
      throw toPresentationError(err)
    }
    return serializePresentedCredential(credential)
  }

  /**
   * Checks if user is signed in and invokes callback if needed.
   * Only performs check if callback is configured.
   *
   * Throws: Any error thrown by the sign-in callback
   */
  private async ensureSignedIn(): Promise<void> {
    await this.signInGuard.ensureSignedIn()

    if (!(await this.sudoUserClient.isSignedIn())) {
      throw new NotSignedInError()
    }
  }
}

function isExpired(expiresAt: Date): boolean {
  return Date.now() >= expiresAt.getTime()
}
