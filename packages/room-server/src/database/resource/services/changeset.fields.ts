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

import type { IJOTAction, IOperation } from '@apitable/core';

type Scope = 'snapshot' | 'meta' | 'records' | 'record' | 'recordMeta' | 'fields' | 'hidden' | 'value';

// Use the same rules for an action path and for fields inside an inserted/deleted object.
// A visible cell is opaque: keys in a JSON cell are not datasheet field IDs.
function childScope(scope: Scope, key: string, readable: ReadonlySet<string>): Scope {
  switch (scope) {
    case 'snapshot':
      if (key === 'recordMap') return 'records';
      if (key === 'meta') return 'meta';
      break;
    case 'meta':
      if (key === 'fieldMap') return 'fields';
      break;
    case 'records':
      return 'record';
    case 'record':
      if (key === 'data') return 'fields';
      if (key === 'recordMeta') return 'recordMeta';
      if (key === 'changesets') return 'hidden';
      break;
    case 'recordMeta':
      if (key === 'fieldUpdatedMap' || key === 'fieldExtraMap') return 'fields';
      break;
    case 'fields':
      return readable.has(key) ? 'value' : 'hidden';
  }
  return 'value';
}

function projectValue(scope: Scope, value: unknown, readable: ReadonlySet<string>): unknown {
  if (scope === 'value' || value == null || typeof value !== 'object') {
    return value;
  }
  const entries = [];
  for (const [key, child] of Object.entries(value)) {
    const next = childScope(scope, key, readable);
    if (next !== 'hidden') {
      entries.push([key, projectValue(next, child, readable)]);
    }
  }
  return Object.fromEntries(entries);
}

function projectAction(action: IJOTAction, readable: ReadonlySet<string>): IJOTAction | undefined {
  let scope: Scope = 'snapshot';
  for (const key of action.p) {
    scope = childScope(scope, String(key), readable);
    if (scope === 'hidden') return undefined;
    if (scope === 'value') return action;
  }
  const result = { ...action };
  if ('oi' in result) result.oi = projectValue(scope, result.oi, readable);
  if ('od' in result) result.od = projectValue(scope, result.od, readable);
  return result;
}

export function filterChangesetFields(operations: IOperation[], readable: ReadonlySet<string>): IOperation[] {
  const result: IOperation[] = [];
  for (const operation of operations) {
    const actions = operation.actions.map(action => projectAction(action, readable))
      .filter((action): action is IJOTAction => action !== undefined);
    if (actions.length) {
      const filtered = { ...operation, actions };
      if (operation.fieldTypeMap) {
        filtered.fieldTypeMap = Object.fromEntries(Object.entries(operation.fieldTypeMap).filter(([id]) => readable.has(id)));
      }
      result.push(filtered);
    }
  }
  return result;
}
