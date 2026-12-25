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

import { CacheManager, ISnapshot, PREVIEW_DATASHEET_ID } from '@apitable/core';

type IDatasheetFieldProperty = {
  datasheetId?: string;
  foreignDatasheetId?: string;
};

export const prepareTimeMachinePreviewSnapshot = (snapshot: ISnapshot): ISnapshot => {
  const sourceDatasheetId = snapshot.datasheetId;

  CacheManager.clearDsCache(PREVIEW_DATASHEET_ID);
  snapshot.datasheetId = PREVIEW_DATASHEET_ID;
  Object.values(snapshot.meta.fieldMap).forEach((field) => {
    const property = field.property as IDatasheetFieldProperty | null;
    if (!property) {
      return;
    }

    // Computed fields use their owning datasheet id to resolve source cell values.
    if (property.datasheetId === sourceDatasheetId) {
      property.datasheetId = PREVIEW_DATASHEET_ID;
    }

    // Keep self-referencing link fields inside the preview snapshot as well.
    if (property.foreignDatasheetId === sourceDatasheetId) {
      property.foreignDatasheetId = PREVIEW_DATASHEET_ID;
    }
  });

  return snapshot;
};
