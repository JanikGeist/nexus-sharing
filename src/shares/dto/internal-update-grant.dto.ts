import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";

/**
 * Changes what an existing member of a group resource may do, for a service
 * that has authorised it. Room-only, like the grant, and it only touches
 * write and grant: creating a membership is the grant, never this.
 */
export class InternalUpdateGrantDto {
  @IsString()
  @IsIn(["room"])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;

  @IsUUID()
  granteeUserId!: string;

  @IsOptional()
  @IsBoolean()
  write?: boolean;

  @IsOptional()
  @IsBoolean()
  grant?: boolean;
}
