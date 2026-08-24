import { IsIn, IsString, IsUUID, MaxLength } from 'class-validator';

/**
 * Unlike ListSharesQueryDto (used by the owner-scoped GET /shares), both
 * fields here are required — this endpoint intentionally only ever answers
 * "who has access to this one resource," never "list everything."
 */
export class InternalListSharesQueryDto {
  @IsString()
  @IsIn(['file', 'folder', 'trip', 'room'])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;
}
