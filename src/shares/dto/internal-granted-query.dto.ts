import { IsOptional, IsString, IsUUID, MaxLength } from "class-validator";

/**
 * "What does this user have access to?" — the inverse of the resource-scoped
 * queries, for callers that must render a user's own list rather than one
 * resource's roster.
 */
export class InternalGrantedQueryDto {
  @IsUUID()
  userId!: string;

  /** Narrows to one type. Omit for everything the user holds. */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  resourceType?: string;
}
