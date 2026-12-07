import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class QueryModuleUsersDto {
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Z_]+$/, {
    message: 'module must be an upper-case resource module, e.g. MARKETING',
  })
  module!: string;

  /** Narrows to one area of a module, e.g. operations.inventory. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[a-z.-]+$/, { message: 'resourcePrefix must be a resource name' })
  resourcePrefix?: string;
}
