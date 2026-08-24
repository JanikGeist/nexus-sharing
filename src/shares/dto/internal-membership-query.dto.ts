import { IsIn, IsString, IsUUID, MaxLength } from 'class-validator';

/**
 * "May this one user act on this one resource?" — the single-subject form of
 * InternalListSharesQueryDto, for callers authorizing a request rather than
 * rendering a member list.
 */
export class InternalMembershipQueryDto {
  @IsString()
  @IsIn(['file', 'folder', 'trip', 'room'])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;

  @IsUUID()
  userId!: string;
}
