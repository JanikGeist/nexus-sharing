import { IsIn, IsString, IsUUID, MaxLength } from "class-validator";
import { OWNED_RESOURCE_TYPES } from "../resource-types";

/** A service declaring that a resource it owned no longer exists. */
export class ClearResourceOwnerDto {
  @IsString()
  @IsIn([...OWNED_RESOURCE_TYPES])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;
}
