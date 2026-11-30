/*
 * Copyright © 2023 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/// <reference types="vitest/globals" />

/**
 * These tests currently assume execution against an IDV instance using the Platform internal
 * simulator. Some tests may not pass when run against an IDV instance using IDology in sandbox
 * mode, and all tests will likely fail against an IDV instance in production mode.
 */
import { DefaultApiClientManager } from '@sudoplatform/sudo-api-client'
import {
  DefaultConfigurationManager,
  NotSignedInError,
} from '@sudoplatform/sudo-common'
import { DefaultSudoEntitlementsClient } from '@sudoplatform/sudo-entitlements'
import { DefaultSudoEntitlementsAdminClient } from '@sudoplatform/sudo-entitlements-admin'
import {
  DefaultSudoUserClient,
  TESTAuthenticationProvider,
} from '@sudoplatform/sudo-user'
import { existsSync, readFileSync } from 'fs'
import { v4 } from 'uuid'
import {
  DefaultSudoSecureIdVerificationClient,
  DigitalCredentialNotSupportedError,
  DocumentVerificationStatus,
  IdDocument,
  IdDocumentType,
  IdentityDataProcessingConsentContent,
  VerificationMethod,
  VerifiedIdentity,
  VerifyIdentityDocumentInput,
} from '../../src'
import * as SimulatorDocuments from '../data/simulatorIdDocuments'
import * as SimulatorPII from '../data/simulatorPII'

describe('SudoSecureIdVerificationClient', () => {
  const configFilePath = 'config/sudoplatformconfig.json'
  const testKeyPath = 'config/register_key.private'
  const testKeyIdPath = 'config/register_key.id'
  const adminApiKeyPath = 'config/api.key'
  const adminApiKey =
    (existsSync(adminApiKeyPath) &&
      readFileSync(adminApiKeyPath, 'ascii').trim()) ||
    'IAM'

  if (
    existsSync(configFilePath) &&
    existsSync(testKeyPath) &&
    existsSync(testKeyIdPath)
  ) {
    const verifyIdentityUserEntitledName =
      'sudoplatform.identity-verification.verifyIdentityUserEntitled'
    const config = readFileSync(configFilePath, 'utf8')
    const testKey = readFileSync(testKeyPath, 'ascii').trim()
    const testKeyId = readFileSync(testKeyIdPath, 'ascii').trim()
    const testAuthenticationProvider = new TESTAuthenticationProvider(
      'mytest',
      testKey,
      testKeyId,
    )

    DefaultConfigurationManager.getInstance().setConfig(config)

    const sudoUserClient = new DefaultSudoUserClient()
    DefaultApiClientManager.getInstance().setAuthClient(sudoUserClient)
    const sudoEntitlementsClient = new DefaultSudoEntitlementsClient(
      sudoUserClient,
    )
    const sudoEntitlementsAdminClient = new DefaultSudoEntitlementsAdminClient(
      process.env.ADMIN_API_KEY || adminApiKey,
    )
    const client = new DefaultSudoSecureIdVerificationClient({ sudoUserClient })
    let consentRequired = false // reasonable default

    /**
     * New user for each test, so we can exercise different verification scenarios.
     */
    beforeEach(async () => {
      await sudoUserClient.registerWithAuthenticationProvider(
        testAuthenticationProvider,
        v4(),
      )
      await sudoUserClient.signInWithKey()
      // somewhat redundant, doing this multiple times, but we can't determine
      // the answer until the user is signed in.
      consentRequired = await client.isConsentRequiredForVerification()
      const externalId = await sudoEntitlementsClient.getExternalId()
      await sudoEntitlementsAdminClient.applyEntitlementsToUser(externalId, [
        { name: verifyIdentityUserEntitledName, value: 1 },
      ])
      await sudoEntitlementsClient.redeemEntitlements()

      await expect(sudoUserClient.isSignedIn()).resolves.toEqual(true)
      await client.reset()
      await expect(sudoUserClient.isSignedIn()).resolves.toEqual(true)
    }, 30000)

    afterEach(async () => {
      try {
        await sudoUserClient.deregister()
      } catch (err: unknown) {
        // Ignore notSignedIn errors
        if ((err as Error) instanceof NotSignedInError) {
          await sudoUserClient.signInWithKey()
          await sudoUserClient.deregister()
        }
      }
    }, 20000)

    /**
     * Helpers
     */

    async function grantConsentIfRequired() {
      const consentRequired = await client.isConsentRequiredForVerification()
      if (!consentRequired) {
        return
      }
      const consentStatus =
        await client.getIdentityDataProcessingConsentStatus()
      if (consentStatus.consented) {
        return
      }
      const consentContent =
        await client.getIdentityDataProcessingConsentContent({
          preferredContentType: 'text/html',
          preferredLanguage: 'en-US',
        })
      await client.provideIdentityDataProcessingConsent(consentContent)
      const grantedConsentStatus =
        await client.getIdentityDataProcessingConsentStatus()
      expect(grantedConsentStatus.consented).toBe(true)
    }

    async function revokeConsentIfRequired() {
      const consentRequired = await client.isConsentRequiredForVerification()
      if (!consentRequired) {
        return
      }
      const consentStatus =
        await client.getIdentityDataProcessingConsentStatus()
      if (!consentStatus.consented) {
        return
      }
      await client.withdrawIdentityDataProcessingConsent()

      const revokedConsentStatus =
        await client.getIdentityDataProcessingConsentStatus()
      expect(revokedConsentStatus.consented).toBe(false)
    }

    async function validateUnverifiedResponse(
      verifiedIdentity: VerifiedIdentity,
      options?: {
        expectedAcceptableDocumentTypes?: IdDocumentType[]
        expectedDocumentVerificationStatus?: DocumentVerificationStatus
        expectedRequiredVerificationMethod?: VerificationMethod
        expectedConsent?: boolean
      },
    ): Promise<void> {
      const expectedConsent = options?.expectedConsent ?? true
      const subject = await sudoUserClient.getSubject()
      const sortedExpectedAcceptableDocumentTypes = [
        ...(options?.expectedAcceptableDocumentTypes ?? []),
      ].sort()

      const expectedDocumentVerificationStatus =
        options?.expectedDocumentVerificationStatus ??
        DocumentVerificationStatus.NotRequired
      const expectedRequiredVerificationMethod =
        options?.expectedRequiredVerificationMethod ??
        VerificationMethod.KnowledgeOfPII
      expect(verifiedIdentity).toEqual({
        owner: subject,
        verified: false,
        canAttemptVerificationAgain: true,
        verificationMethod: VerificationMethod.None,
        verifiedAt: expect.any(Date),
        idScanUrl: verifiedIdentity.idScanUrl,
        acceptableDocumentTypes: expect.arrayContaining(
          sortedExpectedAcceptableDocumentTypes,
        ),
        requiredVerificationMethod: expectedRequiredVerificationMethod,
        documentVerificationStatus: expectedDocumentVerificationStatus,
        verificationLastAttemptedAt: expect.any(Date),
        attemptsRemaining: expect.any(Number),
        consented: consentRequired ? expectedConsent : undefined,
      })
      expect(verifiedIdentity.idScanUrl).toBeFalsy()
      expect(
        [...(verifiedIdentity.acceptableDocumentTypes ?? [])].sort(),
      ).toEqual(sortedExpectedAcceptableDocumentTypes)
      expect(verifiedIdentity.verifiedAt.getTime()).toEqual(0)
      expect(verifiedIdentity.attemptsRemaining).toBeGreaterThan(0)
    }

    async function validatePiiVerifiedResponse(
      verifiedIdentity: VerifiedIdentity,
    ): Promise<void> {
      const subject = await sudoUserClient.getSubject()
      expect(verifiedIdentity).toEqual({
        owner: subject,
        verified: true,
        canAttemptVerificationAgain: false,
        verificationMethod: VerificationMethod.KnowledgeOfPII,
        verifiedAt: expect.any(Date),
        idScanUrl: verifiedIdentity.idScanUrl,
        acceptableDocumentTypes: [],
        requiredVerificationMethod: VerificationMethod.KnowledgeOfPII,
        documentVerificationStatus: DocumentVerificationStatus.NotRequired,
        verificationLastAttemptedAt: expect.any(Date),
        attemptsRemaining: 0,
        consented: consentRequired ? true : undefined,
      })
      expect(verifiedIdentity.idScanUrl).toBeFalsy()
      expect(verifiedIdentity.verifiedAt.getTime()).toBeGreaterThan(0)
      expect(
        verifiedIdentity.verificationLastAttemptedAt.getTime(),
      ).toBeGreaterThan(0)
    }

    async function validateIdDocumentVerifiedResponse(
      verifiedIdentity: VerifiedIdentity,
    ): Promise<void> {
      const subject = await sudoUserClient.getSubject()
      expect(verifiedIdentity).toEqual({
        owner: subject,
        verified: true,
        canAttemptVerificationAgain: false,
        verificationMethod: VerificationMethod.GovernmentID,
        verifiedAt: expect.any(Date),
        idScanUrl: verifiedIdentity.idScanUrl,
        acceptableDocumentTypes: [],
        requiredVerificationMethod: VerificationMethod.GovernmentID,
        documentVerificationStatus: DocumentVerificationStatus.Succeeded,
        verificationLastAttemptedAt: expect.any(Date),
        attemptsRemaining: 0,
        consented: consentRequired ? true : undefined,
      })
      expect(verifiedIdentity.idScanUrl).toBeFalsy()
      expect(verifiedIdentity.verifiedAt?.getTime()).toBeGreaterThan(0)
      expect(
        verifiedIdentity.verificationLastAttemptedAt.getTime(),
      ).toBeGreaterThan(0)
    }

    /**
     * Tests
     */
    describe('Capabilities', () => {
      it('smoke_ list supported countries', async () => {
        const supportedCountries: string[] =
          await client.listSupportedCountries()

        // Regardless of the environment, the supported countries list should
        // be non-empty and contain ISO 3166-2 character country codes.
        expect(supportedCountries).toBeDefined()
        expect(supportedCountries.length).toBeGreaterThanOrEqual(1)
        supportedCountries.forEach((element) => {
          expect(element.length).toBe(2)
        })
      }, 20000)

      it('smoke_ face image requirement capability', async () => {
        await expect(
          client.isFaceImageRequiredWithDocumentCapture(),
        ).resolves.toBeDefined()
        await expect(
          client.isFaceImageRequiredWithDocumentVerification(),
        ).resolves.toBeDefined()
      }, 20000)

      it('document capture initiation capability', async () => {
        await expect(
          client.isDocumentCaptureInitiationEnabled(),
        ).resolves.toBeDefined()
      }, 20000)

      it('is consent required', async () => {
        const consentRequired: boolean =
          await client.isConsentRequiredForVerification()
        expect(typeof consentRequired).toBe('boolean')
      }, 20000)

      it('digital credential verification is unavailable without the Digital Credentials API', async () => {
        await expect(
          client.isDigitalCredentialVerificationAvailable(),
        ).resolves.toBe(false)
        await expect(
          client.prepareDigitalCredentialVerification(),
        ).rejects.toBeInstanceOf(DigitalCredentialNotSupportedError)
      }, 20000)
    })

    describe('simple verifyIdentity', () => {
      beforeEach(async () => {
        await grantConsentIfRequired()
      }, 12000)
      it('smoke_ check idv status for newly registered user', async () => {
        const verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)
      }, 20000)

      it('successful pii idv with test data, with city and state omitted', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.verifyIdentity(
          SimulatorPII.VALID_IDENTITY,
        )
        await validatePiiVerifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.checkIdentityVerification()
        await validatePiiVerifiedResponse(verifiedIdentity)
      }, 45000)

      it('smoke_ successful pii idv with test data, including city and state', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.verifyIdentity(
          SimulatorPII.VALID_IDENTITY_WITH_CITY_STATE,
        )
        await validatePiiVerifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.checkIdentityVerification()
        await validatePiiVerifiedResponse(verifiedIdentity)
      }, 30000)

      it('successful pii idv with test data, including null city and state', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.verifyIdentity(
          Object.assign({}, SimulatorPII.VALID_IDENTITY, {
            city: undefined,
            state: undefined,
          }),
        )
        await validatePiiVerifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.checkIdentityVerification()
        await validatePiiVerifiedResponse(verifiedIdentity)
      }, 30000)

      it('successful pii idv with test data, including undefined city and state', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.verifyIdentity(
          Object.assign({}, SimulatorPII.VALID_IDENTITY, {
            city: undefined,
            state: undefined,
          }),
        )
        await validatePiiVerifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.checkIdentityVerification()
        await validatePiiVerifiedResponse(verifiedIdentity)
      }, 30000)

      it('smoke_ unsuccessful pii idv with test data', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        verifiedIdentity = await client.verifyIdentity(
          SimulatorPII.INVALID_IDENTITY,
        )
        let expectedAcceptableDocumentTypes = [
          IdDocumentType.IdCard,
          IdDocumentType.DriverLicense,
        ]

        await validateUnverifiedResponse(verifiedIdentity, {
          expectedAcceptableDocumentTypes,
        })

        verifiedIdentity = await client.checkIdentityVerification()
        expectedAcceptableDocumentTypes = []
        await validateUnverifiedResponse(verifiedIdentity, {
          expectedAcceptableDocumentTypes,
        })
      }, 30000)

      it('repeated unsuccessful pii idv with test data, reaching max retries', async () => {
        // Needs different data for each invocation otherwise repeated attempts with the same data
        // in a small time frame are ignored by the IDV service.
        let attempt = 1
        let lastAttemptsRemaining = 999 // for checking that attemptsRemaining is monotonic decreasing
        while (true) {
          const verifiedIdentity = await client.verifyIdentity(
            Object.assign({}, SimulatorPII.INVALID_IDENTITY, {
              lastName: `${SimulatorPII.INVALID_IDENTITY.lastName}${attempt}`,
            }),
          )
          expect(verifiedIdentity.verified).toBeFalsy()
          if (!verifiedIdentity.canAttemptVerificationAgain) {
            expect(verifiedIdentity.attemptsRemaining).toBe(0)
            break
          } else {
            expect(verifiedIdentity.attemptsRemaining).toBeGreaterThan(0)
            expect(verifiedIdentity.attemptsRemaining).toBeLessThan(
              lastAttemptsRemaining,
            )
          }
          attempt++
          lastAttemptsRemaining = verifiedIdentity.attemptsRemaining
        }
      }, 60000)

      it('unsuccessful pii idv due to bad verification method', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        try {
          verifiedIdentity = await client.verifyIdentity(
            Object.assign({}, SimulatorPII.VALID_IDENTITY, {
              verificationMethod: 'PII_OR_SOMETHING' as VerificationMethod,
            }),
          )
          throw new Error('Expected exception was not thrown.')
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
        } catch (UnknownGraphQLError) {
          // expected
        }
      }, 30000)
    })
    describe('identity verification with identity documents', () => {
      beforeEach(async () => {
        await grantConsentIfRequired()
      }, 10000)
      it('successful idv using driver license after PII', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        // verification using id document must be on top of an attempt
        // using PII
        verifiedIdentity = await client.verifyIdentity(
          SimulatorPII.INVALID_IDENTITY,
        )
        await validateUnverifiedResponse(verifiedIdentity, {
          expectedAcceptableDocumentTypes: [
            IdDocumentType.DriverLicense,
            IdDocumentType.IdCard,
          ],
        })

        const isFaceImageRequired: boolean =
          await client.isFaceImageRequiredWithDocumentVerification()

        let idDocument: VerifyIdentityDocumentInput
        if (isFaceImageRequired) {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.VALID_DRIVERS_LICENSE_WITH_FACE_IMAGE,
          )
        } else {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.VALID_DRIVERS_LICENSE,
          )
        }

        verifiedIdentity = await client.verifyIdentityDocument(idDocument)
        await validateIdDocumentVerifiedResponse(verifiedIdentity)
      }, 60000)

      it('smoke_ successful idv using passport after PII', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        // verification using id document must be on top of an attempt
        // using PII
        verifiedIdentity = await client.verifyIdentity(
          SimulatorPII.VALID_IDENTITY,
        )
        await validatePiiVerifiedResponse(verifiedIdentity)

        const isFaceImageRequired: boolean =
          await client.isFaceImageRequiredWithDocumentVerification()

        let idDocument: VerifyIdentityDocumentInput
        if (isFaceImageRequired) {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.VALID_PASSPORT_WITH_FACE_IMAGE,
          )
        } else {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.VALID_PASSPORT,
          )
        }

        verifiedIdentity = await client.verifyIdentityDocument(idDocument)
        await validateIdDocumentVerifiedResponse(verifiedIdentity)
      }, 60000)

      it('unsuccessful idv using unreadable driver license after PII', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        // verification using id document must be on top of an attempt
        // using PII
        verifiedIdentity = await client.verifyIdentity(
          SimulatorPII.INVALID_IDENTITY,
        )
        await validateUnverifiedResponse(verifiedIdentity, {
          expectedAcceptableDocumentTypes: [
            IdDocumentType.DriverLicense,
            IdDocumentType.IdCard,
          ],
        })

        const isFaceImageRequired: boolean =
          await client.isFaceImageRequiredWithDocumentVerification()

        let idDocument: VerifyIdentityDocumentInput
        if (isFaceImageRequired) {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.UNREADABLE_DRIVERS_LICENSE_WITH_FACE_IMAGE,
          )
        } else {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.UNREADABLE_DRIVERS_LICENSE,
          )
        }

        verifiedIdentity = await client.verifyIdentityDocument(idDocument)
        await validateUnverifiedResponse(verifiedIdentity, {
          expectedAcceptableDocumentTypes: [
            IdDocumentType.DriverLicense,
            IdDocumentType.IdCard,
          ],
          expectedRequiredVerificationMethod: VerificationMethod.GovernmentID,
          expectedDocumentVerificationStatus:
            DocumentVerificationStatus.DocumentUnreadable,
        })
      }, 60000)

      it('unsuccessful idv using driver license without prior PII attempt', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)
        const isFaceImageRequired: boolean =
          await client.isFaceImageRequiredWithDocumentVerification()

        const idDocument = await IdDocument.buildDocumentVerificationRequest(
          SimulatorDocuments.VALID_DRIVERS_LICENSE,
        )

        try {
          verifiedIdentity = await client.verifyIdentityDocument(idDocument)
          throw new Error('Expected exception was not thrown.')
        } catch (err: unknown) {
          const error = err as Error
          expect(error.name).toBe(
            isFaceImageRequired
              ? 'RequiredIdentityInformationNotProvidedError'
              : 'IdentityVerificationRecordNotFoundError',
          )
          // expected
        }
      }, 60000)

      it('smoke_ successful capture and verification using driver license', async () => {
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity)

        const isFaceImageRequired: boolean =
          await client.isFaceImageRequiredWithDocumentCapture()

        let idDocument: VerifyIdentityDocumentInput
        if (isFaceImageRequired) {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.VALID_DRIVERS_LICENSE_WITH_FACE_IMAGE,
          )
        } else {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.VALID_DRIVERS_LICENSE,
          )
        }

        verifiedIdentity =
          await client.captureAndVerifyIdentityDocument(idDocument)
        await validateIdDocumentVerifiedResponse(verifiedIdentity)
      }, 60000)
    })
    describe('Document Capture', () => {
      it('smoke_ initiate document capture', async () => {
        const isDocumentCaptureInitiationEnabled =
          await client.isDocumentCaptureInitiationEnabled()
        if (!isDocumentCaptureInitiationEnabled) {
          console.log(
            'Document capture initiation is not enabled in this environment.',
          )
          return
        }

        const documentCaptureInfo =
          await client.initiateIdentityDocumentCapture()
        expect(documentCaptureInfo.documentCaptureUrl).toBeDefined()
        expect(documentCaptureInfo.documentCaptureUrl).toMatch(
          /^https:\/\/.*\//,
        )
        expect(documentCaptureInfo.expiryAtEpochSeconds).toBeDefined()
        expect(documentCaptureInfo.expiryAtEpochSeconds).toBeGreaterThan(
          Date.now() / 1000,
        )
      })
    })

    describe('Consent Content', () => {
      function validateConsentContent(
        content: IdentityDataProcessingConsentContent,
      ) {
        expect(content).toBeDefined()
        expect(content.content).toBeDefined()
        expect(content.contentType).toBeDefined()
        expect(content.contentType.length).toBeGreaterThan(0)
        const contentTypeSplitter = content.contentType.split('/')
        expect(contentTypeSplitter).toHaveLength(2)
        expect(contentTypeSplitter[0].length).toBeGreaterThan(0)
        expect(contentTypeSplitter[1].length).toBeGreaterThan(0)
        expect(content.language).toBeDefined()
        expect(content.language).toHaveLength(5)
        const languageSplitter = content.language.split('-')
        expect(languageSplitter).toHaveLength(2)
        expect(languageSplitter[0]).toHaveLength(2)
        expect(languageSplitter[1]).toHaveLength(2)
      }

      it('smoke_ get identity data processing consent content', async () => {
        const input = {
          preferredContentType: 'text/plain',
          preferredLanguage: 'en-US',
        }
        const content =
          await client.getIdentityDataProcessingConsentContent(input)
        validateConsentContent(content)
      }, 20000)
    })

    describe('Consent is required', () => {
      it('smoke_ idv fails when consent is required and not granted, but succeeds when it is', async () => {
        if (!consentRequired) {
          console.log(
            'Skipping test: consent is not required in this environment.',
          )
          return
        }
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity, {
          expectedConsent: false,
        })

        const consentStatus =
          await client.getIdentityDataProcessingConsentStatus()
        expect(consentStatus.consented).toBe(false)
        try {
          verifiedIdentity = await client.verifyIdentity(
            SimulatorPII.VALID_IDENTITY,
          )
          throw new Error('Expected exception was not thrown.')
        } catch (err: unknown) {
          const error = err as Error
          expect(error.name).toBe('ConsentRequiredError')
          // expected
        }
        await grantConsentIfRequired()
        verifiedIdentity = await client.verifyIdentity(
          SimulatorPII.VALID_IDENTITY,
        )
        await validatePiiVerifiedResponse(verifiedIdentity)
      }, 45000)

      it('smoke_ revocation of consent prevents presentation of identity documents', async () => {
        if (!consentRequired) {
          console.log(
            'Skipping test: consent is not required in this environment.',
          )
          return
        }
        let verifiedIdentity = await client.checkIdentityVerification()
        await validateUnverifiedResponse(verifiedIdentity, {
          expectedConsent: false,
        })

        await grantConsentIfRequired()
        // verification using id document must be on top of an attempt
        // using PII
        verifiedIdentity = await client.verifyIdentity(
          SimulatorPII.INVALID_IDENTITY,
        )
        await validateUnverifiedResponse(verifiedIdentity, {
          expectedAcceptableDocumentTypes: [
            IdDocumentType.DriverLicense,
            IdDocumentType.IdCard,
          ],
        })

        const isFaceImageRequired: boolean =
          await client.isFaceImageRequiredWithDocumentVerification()

        let idDocument: VerifyIdentityDocumentInput
        if (isFaceImageRequired) {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.VALID_DRIVERS_LICENSE_WITH_FACE_IMAGE,
          )
        } else {
          idDocument = await IdDocument.buildDocumentVerificationRequest(
            SimulatorDocuments.VALID_DRIVERS_LICENSE,
          )
        }
        await revokeConsentIfRequired()

        try {
          verifiedIdentity = await client.verifyIdentityDocument(idDocument)
          throw new Error('Expected exception was not thrown.')
        } catch (err: unknown) {
          const error = err as Error
          expect(error.name).toBe('ConsentRequiredError')
          // expected
        }
      }, 60000)
    })

    describe('SignIn Callback', () => {
      it('smoke_ signIn callback is invoked when user is not signed in', async () => {
        // Sign out the user
        await sudoUserClient.globalSignOut()
        await expect(sudoUserClient.isSignedIn()).resolves.toEqual(false)

        // Set up a callback that signs the user back in
        let callbackInvoked = false
        client.setSignInCallback({
          signIn: async () => {
            callbackInvoked = true
            await sudoUserClient.signInWithKey()
          },
        })

        // Call a method that requires sign-in
        const supportedCountries = await client.listSupportedCountries()

        // Verify the callback was invoked and the operation succeeded
        expect(callbackInvoked).toBe(true)
        expect(supportedCountries).toBeDefined()
        expect(supportedCountries.length).toBeGreaterThan(0)
        await expect(sudoUserClient.isSignedIn()).resolves.toEqual(true)
      }, 20000)

      it('signIn callback is not invoked when user is already signed in', async () => {
        // Ensure user is signed in
        await expect(sudoUserClient.isSignedIn()).resolves.toEqual(true)

        // Set up a callback that should not be invoked
        let callbackInvoked = false
        client.setSignInCallback({
          signIn: async () => {
            callbackInvoked = true
            await sudoUserClient.signInWithKey()
          },
        })

        // Call a method that requires sign-in
        const supportedCountries = await client.listSupportedCountries()

        // Verify the callback was NOT invoked but the operation succeeded
        expect(callbackInvoked).toBe(false)
        expect(supportedCountries).toBeDefined()
        expect(supportedCountries.length).toBeGreaterThan(0)
      }, 20000)

      it('operations fail when callback is not set and user is not signed in', async () => {
        await sudoUserClient.globalSignOut()
        await expect(sudoUserClient.isSignedIn()).resolves.toEqual(false)

        // Don't set a callback
        client.setSignInCallback(undefined)

        // Attempt to call a method - should throw NotSignedInError
        await expect(client.listSupportedCountries()).rejects.toThrow(
          NotSignedInError,
        )
      }, 20000)

      it('callback error is propagated to caller', async () => {
        await sudoUserClient.globalSignOut()
        await expect(sudoUserClient.isSignedIn()).resolves.toEqual(false)

        // Set up a callback that throws an error
        const callbackError = new Error('Sign-in not allowed')
        client.setSignInCallback({
          signIn: () => {
            throw callbackError
          },
        })

        // Attempt to call a method - should propagate the callback error
        await expect(client.listSupportedCountries()).rejects.toThrow(
          'Sign-in not allowed',
        )
      }, 20000)
    })
  } else {
    it('Skip all tests.', () => {
      console.log(
        'No sudoplatformconfig.json, test key and test key ID file found. Skipping all integration tests.',
      )
    })
  }
})
