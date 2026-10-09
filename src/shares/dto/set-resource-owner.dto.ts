import { IsIn, IsString, IsUUID, MaxLength } from "class-validator";
import { OWNED_RESOURCE_TYPES } from "../resource-types";

/**
 * A service declaring that it owns a resource it just created.
 *
 * Restricted to the types on OWNED_RESOURCE_TYPES because a registry row is
 * what authorises granting: an unconstrained type here would let a caller claim
 * anything. The route is DelegationGuard-only and unroutable from a browser, so
 * the trust boundary is ALLOWED_CALLERS, not the user. The owner is not a body
 * field: it is the delegation token's `sub`.
 */
export class SetResourceOwnerDto {
  @IsString()
  @IsIn([...OWNED_RESOURCE_TYPES])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;
}
