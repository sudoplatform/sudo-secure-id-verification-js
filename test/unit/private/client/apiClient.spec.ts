/*
 * Copyright © 2026 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { ApiClientManager } from '@sudoplatform/sudo-api-client'
import { GraphQLClient } from '@sudoplatform/sudo-user'
import { GraphQLError } from 'graphql'
import { anything, instance, mock, reset, when } from 'ts-mockito'
import { DigitalCredentialVerificationFailedError } from '../../../../src'
import { ApiClient } from '../../../../src/private/client/apiClient'

describe('ApiClient', () => {
  const graphQLClientMock = mock<GraphQLClient>()
  const apiClientManagerMock = mock<ApiClientManager>()
  let apiClient: ApiClient

  const input = { response: '{"protocol":"p","data":{}}' }
  const verifiedIdentity = { owner: 'owner-id', verified: true }

  function serviceError(errorType: string): GraphQLError {
    return Object.assign(new GraphQLError('service error'), { errorType })
  }

  beforeEach(() => {
    reset(graphQLClientMock)
    reset(apiClientManagerMock)
    when(apiClientManagerMock.getClient(anything())).thenReturn(
      instance(graphQLClientMock),
    )
    apiClient = new ApiClient(instance(apiClientManagerMock))
  })

  describe('finalizeDigitalCredentialVerification()', () => {
    const addressRequiredErrorType =
      'sudoplatform.IV.DigitalCredentialResidentialAddressRequiredError'

    it('returns the verified identity', async () => {
      when(graphQLClientMock.mutate(anything())).thenResolve({
        data: { finalizeDigitalCredentialVerification: verifiedIdentity },
      })
      await expect(
        apiClient.finalizeDigitalCredentialVerification(input),
      ).resolves.toEqual({
        residentialAddressRequired: false,
        verifiedIdentity,
      })
    })

    it('reports a residential address required error returned in the result', async () => {
      when(graphQLClientMock.mutate(anything())).thenResolve({
        data: null,
        errors: [serviceError(addressRequiredErrorType)],
      })
      await expect(
        apiClient.finalizeDigitalCredentialVerification(input),
      ).resolves.toEqual({ residentialAddressRequired: true })
    })

    it('reports a residential address required error thrown by the GraphQL client', async () => {
      when(graphQLClientMock.mutate(anything())).thenReject(
        Object.assign(new Error('failed'), {
          graphQLErrors: [serviceError(addressRequiredErrorType)],
        }),
      )
      await expect(
        apiClient.finalizeDigitalCredentialVerification(input),
      ).resolves.toEqual({ residentialAddressRequired: true })
    })

    it('throws other service errors', async () => {
      when(graphQLClientMock.mutate(anything())).thenResolve({
        data: null,
        errors: [
          serviceError(
            'sudoplatform.IV.DigitalCredentialVerificationFailedError',
          ),
        ],
      })
      await expect(
        apiClient.finalizeDigitalCredentialVerification(input),
      ).rejects.toBeInstanceOf(DigitalCredentialVerificationFailedError)
    })
  })
})
