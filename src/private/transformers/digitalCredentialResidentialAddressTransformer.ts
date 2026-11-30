/*
 * Copyright © 2026 Anonyome Labs, Inc. All rights reserved.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { DigitalCredentialResidentialAddress } from '../../public/types'
import { DigitalCredentialResidentialAddressInput } from '../../gen/graphql-types'

export class DigitalCredentialResidentialAddressTransformer {
  public static toGraphQL(
    entity: DigitalCredentialResidentialAddress,
  ): DigitalCredentialResidentialAddressInput {
    return {
      address: entity.address,
      city: entity.city,
      state: entity.state,
      postalCode: entity.postalCode,
      country: entity.country,
    }
  }
}
