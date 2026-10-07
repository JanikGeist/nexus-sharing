import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";

/**
 * A grant made by a service that has already authorised it.
 *
 * Distinct from CreateShareDto because the owner is explicit rather than
 * inferred from the caller: the calling service knows who owns the resource
 * (nexus-realtime knows who opened a room; nexus-sharing cannot), and stamping
 * the acting user would let whoever grants first become the owner of record.
 */
export class InternalGrantDto {
  @IsString()
  @IsIn(["room"])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;

  /** The resource's owner of record, as the calling service understands it. */
  @IsUUID()
  ownerUserId!: string;

  /** Either identifies the grantee. Username is what a person types. */
  @IsOptional()
  @IsString()
  @MaxLength(150)
  granteeUsername?: string;

  @IsOptional()
  @IsUUID()
  granteeUserId?: string;

  @IsOptional()
  @IsBoolean()
  write?: boolean;

  @IsOptional()
  @IsBoolean()
  grant?: boolean;
}
