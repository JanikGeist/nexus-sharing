import { IsIn, IsString, IsUUID, MaxLength } from "class-validator";

export class InternalRevokeDto {
  @IsString()
  @IsIn(["room"])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;

  @IsUUID()
  granteeUserId!: string;
}
