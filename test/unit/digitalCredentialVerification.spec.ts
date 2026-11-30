/*
 * Copyright © 2026 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DefaultConfigurationManager,
  FatalError,
  IllegalArgumentError,
  NotSignedInError,
} from '@sudoplatform/sudo-common'
import { SignInGuard, SudoUserClient } from '@sudoplatform/sudo-user'
import {
  anything,
  capture,
  instance,
  mock,
  reset,
  verify,
  when,
} from 'ts-mockito'
import { Mock } from 'vitest'
import {
  DefaultSudoSecureIdVerificationClient,
  DigitalCredentialCancelledError,
  DigitalCredentialNotSupportedError,
  DigitalCredentialRequestExpiredError,
  DigitalCredentialRequestFailedError,
  DigitalCredentialVerificationFailedError,
  DigitalCredentialVerificationOutcome,
  DigitalCredentialVerificationRequest,
  PendingDigitalCredentialVerification,
  SudoSecureIdVerificationClient,
  UnsupportedCountryError,
} from '../../src'
import { DigitalCredentialFlow } from '../../src/gen/graphql-types'
import {
  ApiClient,
  InitiatedDigitalCredentialRequest,
} from '../../src/private/client/apiClient'
import {
  DigitalCredentialBrowser,
  DigitalCredentialGetRequest,
} from '../../src/private/digitalCredential/digitalCredentialBrowser'
import { SudoSecureIdVerificationClientPrivateOptions } from '../../src/private/privateOptions'

const ORIGIN = 'https://app.example.com'
const OPENID4VP = 'openid4vp-v1-signed'
const ISO_MDOC = 'org-iso-mdoc'

const openId4VpEntry: DigitalCredentialGetRequest = {
  protocol: OPENID4VP,
  data: { request: 'signed.jws.request' },
}
const isoMdocEntry: DigitalCredentialGetRequest = {
  protocol: ISO_MDOC,
  data: { deviceRequest: 'dr', encryptionInfo: 'ei' },
}

const presentedCredential = {
  protocol: OPENID4VP,
  data: { response: 'encrypted.jwe.response' },
}
const presentedResponse = JSON.stringify(presentedCredential)

const residentialAddress = {
  address: '222333 Peachtree Place',
  city: 'Atlanta',
  state: 'GA',
  postalCode: '30318',
  country: 'US',
}

const verifiedIdentity = {
  owner: 'owner-id',
  verified: true,
  verifiedAtEpochMs: 1,
  verificationMethod: 'GOVERNMENT_ID',
  canAttemptVerificationAgain: false,
  idScanUrl: null,
  requiredVerificationMethod: null,
  acceptableDocumentTypes: [],
  documentVerificationStatus: 'succeeded',
  verificationLastAttemptedAtEpochMs: 1,
  attemptsRemaining: 0,
  consented: null,
}

const completed = {
  residentialAddressRequired: false,
  verifiedIdentity,
} as const
const addressRequired = { residentialAddressRequired: true } as const

const capabilities = {
  supportedCountries: ['US'],
  faceImageRequiredWithDocumentCapture: false,
  faceImageRequiredWithDocumentVerification: false,
  canInitiateDocumentCapture: false,
  consentRequired: false,
  canVerifyWithDigitalCredential: true,
}

function initiatedRequest(
  entries: DigitalCredentialGetRequest[],
  expiryAtEpochSeconds = Math.floor(Date.now() / 1000) + 300,
): InitiatedDigitalCredentialRequest {
  return {
    flow: {
      __typename: 'DcApiFlowRequest',
      requestJson: JSON.stringify({ requests: entries }),
    },
    expiryAtEpochSeconds,
  }
}

type FakeBrowser = {
  [K in keyof DigitalCredentialBrowser]: Mock<DigitalCredentialBrowser[K]>
}

function fakeBrowser(): FakeBrowser {
  return {
    isApiAvailable: vi.fn(() => true),
    allowsProtocol: vi.fn(() => true),
    hasTransientActivation: vi.fn((): boolean | undefined => true),
    origin: vi.fn(() => ORIGIN),
    get: vi.fn(() => Promise.resolve<unknown>(presentedCredential)),
  }
}

describe('SudoSecureIdVerificationClient digital credential verification', () => {
  const sudoUserClientMock = mock<SudoUserClient>()
  const apiClientMock = mock<ApiClient>()
  const signInGuardMock = mock<SignInGuard>()
  let browser: FakeBrowser
  let client: SudoSecureIdVerificationClient

  DefaultConfigurationManager.getInstance().setConfig(
    JSON.stringify({ region: '', apiUrl: '' }),
  )

  beforeEach(() => {
    reset(sudoUserClientMock)
    reset(apiClientMock)
    reset(signInGuardMock)
    vi.useRealTimers()

    when(sudoUserClientMock.isSignedIn()).thenResolve(true)
    when(signInGuardMock.ensureSignedIn()).thenResolve()
    when(apiClientMock.getCapabilities()).thenResolve(capabilities)
    when(
      apiClientMock.initiateDigitalCredentialVerification(anything()),
    ).thenResolve(initiatedRequest([openId4VpEntry]))
    when(
      apiClientMock.finalizeDigitalCredentialVerification(anything()),
    ).thenResolve(completed)

    browser = fakeBrowser()
    const options: SudoSecureIdVerificationClientPrivateOptions = {
      sudoUserClient: instance(sudoUserClientMock),
      apiClient: instance(apiClientMock),
      signInGuard: instance(signInGuardMock),
      identityVerificationServiceConfig: {},
      digitalCredentialBrowser: browser,
    }
    client = new DefaultSudoSecureIdVerificationClient(options)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('isDigitalCredentialVerificationAvailable()', () => {
    it('throws NotSignedInError if not signed in', async () => {
      when(sudoUserClientMock.isSignedIn()).thenResolve(false)
      await expect(
        client.isDigitalCredentialVerificationAvailable(),
      ).rejects.toEqual(new NotSignedInError())
    })

    it('returns the service capability when the browser can request a credential', async () => {
      await expect(
        client.isDigitalCredentialVerificationAvailable(),
      ).resolves.toBe(true)

      when(apiClientMock.getCapabilities()).thenResolve({
        ...capabilities,
        canVerifyWithDigitalCredential: false,
      })
      await expect(
        client.isDigitalCredentialVerificationAvailable(),
      ).resolves.toBe(false)
      expect(browser.allowsProtocol).toHaveBeenCalledWith(OPENID4VP)
    })

    it('returns false without calling the service when the browser lacks the API', async () => {
      browser.isApiAvailable.mockReturnValue(false)
      await expect(
        client.isDigitalCredentialVerificationAvailable(),
      ).resolves.toBe(false)
      verify(apiClientMock.getCapabilities()).never()
    })

    it('is available when the browser allows only org-iso-mdoc', async () => {
      browser.allowsProtocol.mockImplementation((p) => p === ISO_MDOC)
      await expect(
        client.isDigitalCredentialVerificationAvailable(),
      ).resolves.toBe(true)
    })

    it('returns false without calling the service when the browser allows no service protocol', async () => {
      browser.allowsProtocol.mockReturnValue(false)
      await expect(
        client.isDigitalCredentialVerificationAvailable(),
      ).resolves.toBe(false)
      verify(apiClientMock.getCapabilities()).never()
    })
  })

  describe('prepareDigitalCredentialVerification()', () => {
    it('throws NotSignedInError if not signed in', async () => {
      when(sudoUserClientMock.isSignedIn()).thenResolve(false)
      await expect(
        client.prepareDigitalCredentialVerification(),
      ).rejects.toEqual(new NotSignedInError())
    })

    it('initiates a DC_API flow bound to the page origin', async () => {
      const expiryAtEpochSeconds = Math.floor(Date.now() / 1000) + 300
      when(
        apiClientMock.initiateDigitalCredentialVerification(anything()),
      ).thenResolve(initiatedRequest([openId4VpEntry], expiryAtEpochSeconds))

      const request = await client.prepareDigitalCredentialVerification()

      const [input] = capture(
        apiClientMock.initiateDigitalCredentialVerification,
      ).last()
      expect(input).toEqual({
        flow: DigitalCredentialFlow.DcApi,
        origin: ORIGIN,
      })
      expect(request.expiresAt).toEqual(new Date(expiryAtEpochSeconds * 1000))
      expect(request.protocols).toEqual([OPENID4VP])
    })

    it('keeps only the entries whose protocol the browser allows, in order', async () => {
      const otherMdocEntry = { protocol: ISO_MDOC, data: { other: true } }
      when(
        apiClientMock.initiateDigitalCredentialVerification(anything()),
      ).thenResolve(
        initiatedRequest([isoMdocEntry, openId4VpEntry, otherMdocEntry]),
      )
      browser.allowsProtocol.mockImplementation((p) => p === ISO_MDOC)

      const request = await client.prepareDigitalCredentialVerification()
      expect(request.protocols).toEqual([ISO_MDOC, ISO_MDOC])

      await client.verifyIdentityWithDigitalCredential(request)
      expect(browser.get).toHaveBeenCalledWith(
        [isoMdocEntry, otherMdocEntry],
        undefined,
      )
    })

    it('throws DigitalCredentialNotSupportedError without initiating when the browser lacks the API', async () => {
      browser.isApiAvailable.mockReturnValue(false)
      await expect(
        client.prepareDigitalCredentialVerification(),
      ).rejects.toBeInstanceOf(DigitalCredentialNotSupportedError)
      verify(
        apiClientMock.initiateDigitalCredentialVerification(anything()),
      ).never()
    })

    it('throws DigitalCredentialNotSupportedError when the browser allows none of the protocols', async () => {
      browser.allowsProtocol.mockReturnValue(false)
      await expect(
        client.prepareDigitalCredentialVerification(),
      ).rejects.toBeInstanceOf(DigitalCredentialNotSupportedError)
    })

    it('throws FatalError for a flow other than DC_API', async () => {
      when(
        apiClientMock.initiateDigitalCredentialVerification(anything()),
      ).thenResolve({
        flow: { __typename: 'AppleVerifyWithWalletFlowRequest' },
        expiryAtEpochSeconds: 0,
      })
      await expect(
        client.prepareDigitalCredentialVerification(),
      ).rejects.toBeInstanceOf(FatalError)
    })

    it.each([
      ['not JSON', 'nope'],
      ['no requests', JSON.stringify({})],
      ['empty requests', JSON.stringify({ requests: [] })],
      ['entry without protocol', JSON.stringify({ requests: [{ data: {} }] })],
      [
        'entry without data object',
        JSON.stringify({ requests: [{ protocol: OPENID4VP, data: 'x' }] }),
      ],
      [
        'entry with array data',
        JSON.stringify({ requests: [{ protocol: OPENID4VP, data: [] }] }),
      ],
    ])('throws FatalError for a request with %s', async (_, requestJson) => {
      when(
        apiClientMock.initiateDigitalCredentialVerification(anything()),
      ).thenResolve({
        flow: { __typename: 'DcApiFlowRequest', requestJson },
        expiryAtEpochSeconds: 0,
      })
      await expect(
        client.prepareDigitalCredentialVerification(),
      ).rejects.toBeInstanceOf(FatalError)
    })

    it('presents only the protocol and data of each entry', async () => {
      when(
        apiClientMock.initiateDigitalCredentialVerification(anything()),
      ).thenResolve(
        initiatedRequest([
          {
            ...openId4VpEntry,
            extra: 'ignored',
          } as DigitalCredentialGetRequest,
        ]),
      )

      const request = await client.prepareDigitalCredentialVerification()
      await client.verifyIdentityWithDigitalCredential(request)

      expect(browser.get).toHaveBeenCalledWith([openId4VpEntry], undefined)
    })
  })

  describe('verifyIdentityWithDigitalCredential()', () => {
    let request: DigitalCredentialVerificationRequest

    beforeEach(async () => {
      request = await client.prepareDigitalCredentialVerification()
    })

    it('requests the credential before yielding to the event loop', () => {
      const result = client.verifyIdentityWithDigitalCredential(request)
      expect(browser.get).toHaveBeenCalledTimes(1)
      return result
    })

    it('presents the prepared request and returns the completed verification', async () => {
      const controller = new AbortController()

      const outcome = await client.verifyIdentityWithDigitalCredential(
        request,
        { signal: controller.signal },
      )

      expect(outcome.type).toBe('completed')
      expect(
        outcome.type === 'completed' && outcome.verifiedIdentity.verified,
      ).toBe(true)
      expect(browser.get).toHaveBeenCalledWith(
        [openId4VpEntry],
        controller.signal,
      )
      const [input] = capture(
        apiClientMock.finalizeDigitalCredentialVerification,
      ).last()
      expect(input).toEqual({ response: presentedResponse })
    })

    it('submits an org-iso-mdoc response from the two-entry request', async () => {
      when(
        apiClientMock.initiateDigitalCredentialVerification(anything()),
      ).thenResolve(initiatedRequest([openId4VpEntry, isoMdocEntry]))
      browser.allowsProtocol.mockImplementation((p) => p === ISO_MDOC)
      const isoMdocCredential = {
        protocol: ISO_MDOC,
        data: { response: 'base64url.encrypted.response' },
      }
      browser.get.mockResolvedValue(isoMdocCredential)
      const isoMdocRequest = await client.prepareDigitalCredentialVerification()

      const outcome =
        await client.verifyIdentityWithDigitalCredential(isoMdocRequest)

      expect(outcome.type).toBe('completed')
      expect(browser.get).toHaveBeenCalledWith([isoMdocEntry], undefined)
      const [input] = capture(
        apiClientMock.finalizeDigitalCredentialVerification,
      ).last()
      expect(input).toEqual({ response: JSON.stringify(isoMdocCredential) })
    })

    it('returns a pending verification when a residential address is required', async () => {
      when(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).thenResolve(addressRequired)

      const outcome = await client.verifyIdentityWithDigitalCredential(request)

      expect(outcome.type).toBe('residentialAddressRequired')
      expect(
        outcome.type === 'residentialAddressRequired' &&
          outcome.pending.expiresAt,
      ).toEqual(request.expiresAt)
    })

    it('throws IllegalArgumentError for a request prepareDigitalCredentialVerification did not return', async () => {
      await expect(
        client.verifyIdentityWithDigitalCredential({ ...request }),
      ).rejects.toBeInstanceOf(IllegalArgumentError)
      expect(browser.get).not.toHaveBeenCalled()
    })

    it('throws DigitalCredentialRequestExpiredError for an expired request', async () => {
      vi.useFakeTimers({ now: request.expiresAt })
      await expect(
        client.verifyIdentityWithDigitalCredential(request),
      ).rejects.toBeInstanceOf(DigitalCredentialRequestExpiredError)
      expect(browser.get).not.toHaveBeenCalled()
    })

    it('throws DigitalCredentialRequestExpiredError when the request expires during presentation', async () => {
      browser.get.mockImplementation(() => {
        vi.useFakeTimers({ now: request.expiresAt })
        return Promise.resolve(presentedCredential)
      })
      await expect(
        client.verifyIdentityWithDigitalCredential(request),
      ).rejects.toBeInstanceOf(DigitalCredentialRequestExpiredError)
      verify(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).never()
    })

    it('throws DigitalCredentialRequestFailedError outside a user gesture', async () => {
      browser.hasTransientActivation.mockReturnValue(false)
      await expect(
        client.verifyIdentityWithDigitalCredential(request),
      ).rejects.toBeInstanceOf(DigitalCredentialRequestFailedError)
      expect(browser.get).not.toHaveBeenCalled()
    })

    it('presents when the browser does not report user activation', async () => {
      browser.hasTransientActivation.mockReturnValue(undefined)
      await expect(
        client.verifyIdentityWithDigitalCredential(request),
      ).resolves.toBeDefined()
    })

    it.each(['NotAllowedError', 'AbortError'])(
      'maps %s to DigitalCredentialCancelledError',
      async (name) => {
        browser.get.mockRejectedValue(new DOMException('declined', name))
        await expect(
          client.verifyIdentityWithDigitalCredential(request),
        ).rejects.toBeInstanceOf(DigitalCredentialCancelledError)
      },
    )

    it.each([
      new DOMException('blocked', 'SecurityError'),
      new DOMException('failed', 'OperationError'),
      new TypeError('malformed'),
    ])(
      'maps %s to DigitalCredentialRequestFailedError with the cause',
      async (err) => {
        browser.get.mockRejectedValue(err)
        const thrown = await client
          .verifyIdentityWithDigitalCredential(request)
          .catch((e: unknown) => e)
        expect(thrown).toBeInstanceOf(DigitalCredentialRequestFailedError)
        expect((thrown as DigitalCredentialRequestFailedError).cause).toBe(err)
      },
    )

    it("rejects with the signal's reason when the caller aborts", async () => {
      const controller = new AbortController()
      const reason = new Error('page navigated')
      browser.get.mockImplementation(() => {
        controller.abort(reason)
        return Promise.reject(new DOMException('aborted', 'AbortError'))
      })
      await expect(
        client.verifyIdentityWithDigitalCredential(request, {
          signal: controller.signal,
        }),
      ).rejects.toBe(reason)
    })

    it('throws DigitalCredentialRequestFailedError when the browser returns no digital credential', async () => {
      browser.get.mockResolvedValue(null)
      await expect(
        client.verifyIdentityWithDigitalCredential(request),
      ).rejects.toBeInstanceOf(DigitalCredentialRequestFailedError)
    })

    it('checks sign-in before finalizing', async () => {
      when(sudoUserClientMock.isSignedIn()).thenResolve(false)
      await expect(
        client.verifyIdentityWithDigitalCredential(request),
      ).rejects.toEqual(new NotSignedInError())
      expect(browser.get).toHaveBeenCalledTimes(1)
      verify(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).never()
    })

    it('propagates service errors', async () => {
      when(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).thenReject(new DigitalCredentialVerificationFailedError())
      await expect(
        client.verifyIdentityWithDigitalCredential(request),
      ).rejects.toBeInstanceOf(DigitalCredentialVerificationFailedError)
    })
  })

  describe('completeDigitalCredentialVerification()', () => {
    let request: DigitalCredentialVerificationRequest
    let pending: PendingDigitalCredentialVerification

    beforeEach(async () => {
      request = await client.prepareDigitalCredentialVerification()
      when(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).thenResolve(addressRequired)
      const outcome: DigitalCredentialVerificationOutcome =
        await client.verifyIdentityWithDigitalCredential(request)
      if (outcome.type !== 'residentialAddressRequired') {
        throw new Error('expected residentialAddressRequired')
      }
      pending = outcome.pending
      when(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).thenResolve(completed)
    })

    it('throws NotSignedInError if not signed in', async () => {
      when(sudoUserClientMock.isSignedIn()).thenResolve(false)
      await expect(
        client.completeDigitalCredentialVerification(
          pending,
          residentialAddress,
        ),
      ).rejects.toEqual(new NotSignedInError())
    })

    it('submits the presented credential again with the address', async () => {
      const result = await client.completeDigitalCredentialVerification(
        pending,
        residentialAddress,
      )

      expect(result.verified).toBe(true)
      expect(browser.get).toHaveBeenCalledTimes(1)
      const [input] = capture(
        apiClientMock.finalizeDigitalCredentialVerification,
      ).last()
      expect(input).toEqual({
        response: presentedResponse,
        residentialAddress,
      })
    })

    it('can submit again after a rejected address', async () => {
      when(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).thenReject(new UnsupportedCountryError())
      await expect(
        client.completeDigitalCredentialVerification(
          pending,
          residentialAddress,
        ),
      ).rejects.toBeInstanceOf(UnsupportedCountryError)

      when(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).thenResolve(completed)
      await expect(
        client.completeDigitalCredentialVerification(
          pending,
          residentialAddress,
        ),
      ).resolves.toBeDefined()
    })

    it('throws IllegalArgumentError for a pending verification verifyIdentityWithDigitalCredential did not return', async () => {
      await expect(
        client.completeDigitalCredentialVerification(
          { ...pending },
          residentialAddress,
        ),
      ).rejects.toBeInstanceOf(IllegalArgumentError)
      verify(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).once()
    })

    it('throws DigitalCredentialRequestExpiredError once the pending verification expires', async () => {
      vi.useFakeTimers({ now: pending.expiresAt })
      await expect(
        client.completeDigitalCredentialVerification(
          pending,
          residentialAddress,
        ),
      ).rejects.toBeInstanceOf(DigitalCredentialRequestExpiredError)
      verify(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).once()
    })

    it('throws FatalError if the service asks for an address although one was supplied', async () => {
      when(
        apiClientMock.finalizeDigitalCredentialVerification(anything()),
      ).thenResolve(addressRequired)
      await expect(
        client.completeDigitalCredentialVerification(
          pending,
          residentialAddress,
        ),
      ).rejects.toBeInstanceOf(FatalError)
    })
  })
})
