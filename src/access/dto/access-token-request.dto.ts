import { IsIn, IsString, IsUUID, MaxLength } from 'class-validator';

export class AccessTokenRequestDto {
  @IsString()
  @IsIn(['file', 'folder', 'trip'])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;
}
