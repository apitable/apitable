/**
 * APITable <https://github.com/apitable/apitable>
 * Copyright (C) 2022 APITable Ltd. <https://apitable.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString } from 'class-validator';
import { stringToArray } from 'shared/helpers/fusion.helper';

export class CascaderSnapshotQueryRo {

  @ApiProperty({
    type: [String],
    description: 'linked field id',
  })
  @Transform(value => stringToArray(value), { toClassOnly: true })
  @IsOptional()
    linkedFieldIds!: string[];

  @ApiProperty({ type: String, required: false, description: 'share id or embed link id of the page' })
  @IsOptional()
  @IsString()
    shareId?: string;

  @ApiProperty({ type: String, required: false, description: 'node shown by the page, when the datasheet is linked from it' })
  @IsOptional()
  @IsString()
    sourceId?: string;
}
