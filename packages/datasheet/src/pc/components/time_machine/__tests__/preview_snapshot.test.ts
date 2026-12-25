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

import { CacheManager, FieldType, NO_CACHE, PREVIEW_DATASHEET_ID } from '@apitable/core';
import { prepareTimeMachinePreviewSnapshot } from '../preview_snapshot';

describe('prepareTimeMachinePreviewSnapshot', () => {
  it('redirects local field references to the preview without changing external links', () => {
    const sourceDatasheetId = 'dstSource';
    const snapshot = {
      datasheetId: sourceDatasheetId,
      meta: {
        fieldMap: {
          fldLookup: {
            id: 'fldLookup',
            name: 'Lookup',
            type: FieldType.LookUp,
            property: {
              datasheetId: sourceDatasheetId,
              relatedLinkFieldId: 'fldLink',
              lookUpTargetFieldId: 'fldTarget',
            },
          },
          fldLink: {
            id: 'fldLink',
            name: 'Link',
            type: FieldType.Link,
            property: {
              foreignDatasheetId: 'dstForeign',
            },
          },
          fldSelfLink: {
            id: 'fldSelfLink',
            name: 'Self link',
            type: FieldType.Link,
            property: {
              foreignDatasheetId: sourceDatasheetId,
            },
          },
        },
      },
    } as any;

    const previewSnapshot = prepareTimeMachinePreviewSnapshot(snapshot);

    expect(previewSnapshot.datasheetId).toBe(PREVIEW_DATASHEET_ID);
    expect((previewSnapshot.meta.fieldMap.fldLookup!.property as any).datasheetId).toBe(PREVIEW_DATASHEET_ID);
    expect((previewSnapshot.meta.fieldMap.fldLink!.property as any).foreignDatasheetId).toBe('dstForeign');
    expect((previewSnapshot.meta.fieldMap.fldSelfLink!.property as any).foreignDatasheetId).toBe(PREVIEW_DATASHEET_ID);
  });

  it('clears cell values cached by a previous preview', () => {
    CacheManager.setCellCache(PREVIEW_DATASHEET_ID, 'fldLookup', 'rec1', {
      cellValue: 'latest value',
      cellStr: 'latest value',
    });

    prepareTimeMachinePreviewSnapshot({
      datasheetId: 'dstSource',
      meta: { fieldMap: {} },
      recordMap: {},
    } as any);

    expect(CacheManager.getCellCache(PREVIEW_DATASHEET_ID, 'fldLookup', 'rec1')).toBe(NO_CACHE);
  });
});
