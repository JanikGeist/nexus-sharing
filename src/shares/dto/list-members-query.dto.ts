import { IsIn, IsString, IsUUID } from 'class-validator';
import { COLLABORATIVE_RESOURCE_TYPES } from '../resource-types';

/**
 * Both fields are required: this endpoint only ever answers "who else is on
 * this one resource", never "list everything". resourceType is restricted to
 * collaborative types — see resource-types.ts for why files/folders are not.
 */
export class ListMembersQueryDto {
  @IsString()
  @IsIn(COLLABORATIVE_RESOURCE_TYPES as unknown as string[])
  resourceType!: string;

  @IsUUID()
  resourceId!: string;
}
