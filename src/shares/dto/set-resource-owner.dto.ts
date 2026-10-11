import { IsIn, IsString, IsUUID, MaxLength } from "class-validator";
import { OWNED_RESOURCE_TYPES } from "../resource-types";

/**
 * A service declaring that it owns a resource it just created.
 *
 * Restricted to the types on OWNED_RESOURCE_TYPES because a registry row is
 * what authorises granting: an unconstrained type here would let a caller claim
 * anything. The route is ServiceTokenGuard-only and unroutable from a browser, so
 * the trust boundary is ALLOWED_CALLERS plus mayDeclareOwner, not the user: the
 * owning service names the owner from its own records (TKT-125).
 */
export class SetResourceOwnerDto {
  @IsString()
  @IsIn([...OWNED_RESOURCE_TYPES])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;

  @IsUUID()
  ownerUserId!: string;
}
