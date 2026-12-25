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

import { cloneDeep } from 'lodash';
import { CacheManager } from 'cache_manager';
import { IReduxState, ISnapshot, IViewProperty } from 'exports/store/interfaces';
import { ViewType } from 'modules/shared/store/constants';
import { FieldType, ILinkField, IOneWayLinkField, IStandardValue } from 'types/field_types';
import { FilterConjunction, FOperator } from 'types/view_types';
import { Field } from '../index';

const datasheetId = 'dstLinkPaste';
const titleFieldId = 'fldTitle';
const typeFieldId = 'fldType';
const dataViewId = 'viwData';
const emptyViewId = 'viwEmpty';

function createState(): IReduxState {
  // The excluded duplicate comes last, reproducing the original title-map overwrite.
  const records = [
    { id: 'recData111', title: '111', type: 'optData' },
    { id: 'recData222', title: '222', type: 'optData' },
    { id: 'recEmpty111', title: '111', type: 'optEmpty' },
    { id: 'recEmpty333', title: '333', type: 'optEmpty' },
  ];
  const rows = records.map(record => ({ recordId: record.id }));
  const columns = [{ fieldId: titleFieldId }, { fieldId: typeFieldId }];
  const filteredView = (id: string, option: string): IViewProperty => ({
    id,
    name: id,
    type: ViewType.Grid,
    columns,
    rows,
    filterInfo: {
      conjunction: FilterConjunction.And,
      conditions: [{ fieldId: typeFieldId, fieldType: FieldType.SingleSelect, operator: FOperator.Is, value: [option] }],
    },
  } as IViewProperty);
  const snapshot = {
    datasheetId,
    meta: {
      fieldMap: {
        [titleFieldId]: { id: titleFieldId, name: 'Title', type: FieldType.Text, property: null },
        [typeFieldId]: {
          id: typeFieldId,
          name: 'Type',
          type: FieldType.SingleSelect,
          property: { options: [{ id: 'optData', name: '有数据', color: 0 }, { id: 'optEmpty', name: '无数据', color: 1 }] },
        },
      },
      views: [
        { id: 'viwAll', name: 'All', type: ViewType.Grid, columns, rows },
        filteredView(dataViewId, 'optData'),
        filteredView(emptyViewId, 'optEmpty'),
      ],
    },
    recordMap: Object.fromEntries(records.map(record => [record.id, {
      id: record.id,
      commentCount: 0,
      data: { [titleFieldId]: [{ type: 1, text: record.title }], [typeFieldId]: record.type },
    }])),
  } as ISnapshot;
  return {
    pageParams: { datasheetId, viewId: emptyViewId },
    datasheetMap: { [datasheetId]: { datasheet: { id: datasheetId, snapshot }, client: {} } },
    mirrorMap: {},
  } as unknown as IReduxState;
}

function paste(state: IReduxState, type: FieldType.Link | FieldType.OneWayLink, text: string, limitToView?: string) {
  const field = {
    id: 'fldLink',
    name: 'Link',
    type,
    property: { foreignDatasheetId: datasheetId, limitToView },
  } as ILinkField | IOneWayLinkField;
  const value: IStandardValue = { sourceType: FieldType.Text, data: [{ text }] };
  return Field.bindContext(field, state).stdValueToCellValue(value);
}

const linkFieldTypes: { name: string; type: FieldType.Link | FieldType.OneWayLink }[] = [
  { name: 'two-way links', type: FieldType.Link },
  { name: 'one-way links', type: FieldType.OneWayLink },
];

describe.each(linkFieldTypes)('Text paste for $name', ({ type }) => {
  let state: IReduxState;

  beforeEach(() => {
    CacheManager.clear();
    state = createState();
  });

  it('matches the duplicate title inside the configured view, independently of the active view', () => {
    expect(paste(state, type, '111', dataViewId)).toEqual(['recData111']);
  });

  it('does not link a title that exists only outside the configured view', () => {
    expect(paste(state, type, '333', dataViewId)).toBeNull();
  });

  it('restricts each title in a multi-record paste to the configured view', () => {
    expect(paste(state, type, '111, 222, 333', dataViewId)).toEqual(['recData111', 'recData222']);
  });

  it('keeps title maps separate for different views of the same state', () => {
    expect(paste(state, type, '111', dataViewId)).toEqual(['recData111']);
    expect(paste(state, type, '111', emptyViewId)).toEqual(['recEmpty111']);
    expect(paste(state, type, '111', dataViewId)).toEqual(['recData111']);
  });

  it('returns no match when the configured view has no matching rows', () => {
    const snapshot = state.datasheetMap[datasheetId]!.datasheet!.snapshot;
    snapshot.meta.views[1]!.filterInfo!.conditions[0]!.value = ['optMissing'];
    expect(paste(state, type, '111', dataViewId)).toBeNull();
  });

  it('ignores the temporary search keyword when matching the configured view', () => {
    state.datasheetMap[datasheetId]!.client!.searchKeyword = '333';
    expect(paste(state, type, '111', dataViewId)).toEqual(['recData111']);
  });

  it('preserves matching for partially loaded foreign datasheets', () => {
    state.datasheetMap[datasheetId]!.datasheet!.isPartOfData = true;
    expect(paste(state, type, '111', dataViewId)).toEqual(['recEmpty111']);
  });

  it('retains unrestricted matching when no view is configured', () => {
    expect(paste(state, type, '111')).toEqual(['recEmpty111']);
  });

  it('falls back to unrestricted matching when the configured view was deleted', () => {
    expect(paste(state, type, '111', 'viwDeleted')).toEqual(['recEmpty111']);
  });

  it('uses updated view filters after the state changes', () => {
    expect(paste(state, type, '111', dataViewId)).toEqual(['recData111']);
    const nextState = cloneDeep(state);
    nextState.datasheetMap[datasheetId]!.datasheet!.snapshot.meta.views[1]!.filterInfo!.conditions[0]!.value = ['optEmpty'];
    expect(paste(nextState, type, '111', dataViewId)).toEqual(['recEmpty111']);
  });

  it('preserves record IDs when copying existing links from the same foreign datasheet', () => {
    const field = {
      id: 'fldLink', name: 'Link', type,
      property: { foreignDatasheetId: datasheetId, limitToView: dataViewId },
    } as ILinkField | IOneWayLinkField;
    expect(Field.bindContext(field, state).stdValueToCellValue({
      sourceType: FieldType.Link,
      data: [{ text: '111', recordId: 'recEmpty111', datasheetId }],
    })).toEqual(['recEmpty111']);
  });
});
