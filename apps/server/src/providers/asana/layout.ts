import type { Priority, Project, ProjectSetting, Property, PropertyType, Status } from '@vinyasa/core';
import type { ProjectSummary } from '../port.ts';
import { colorOf, healthOf, looksLikeWorkflow, priorityOf, statusKindOf } from './classification.ts';
import type { AsanaProject, FieldDefinition, Named } from './schemas.ts';

const SECTIONS = 'sections';
const NOTHING = 'none';
const SECTION_LABEL = 'Section';
export const DONE_STATUS: Status = { id: 'done', name: 'Done', kind: 'completed' };
export const EMPTY_FIELD_STATUS: Status = { id: 'none', name: 'No status', kind: 'backlog' };

const UNNAMED_SECTION = /^\(?(untitled section|no section)\)?$/i;
const STATUS_FIELD = /^(task )?(status|stage|state|progress)$/i;
export const PRIORITY_FIELD = /priority/i;
export const ESTIMATE_FIELD = /^(estimate|story points?|points|effort|size)\b/i;

export interface PriorityField {
  id: string;
  levels: { priority: Priority; optionId: string }[];
}

export interface ProjectLayout {
  project: Project;
  statusFieldId: string | null;
  priorityField: PriorityField | null;
  estimateFieldId: string | null;
}

export function layoutOf(asana: AsanaProject, sections: Named[], settings: Record<string, string>): ProjectLayout {
  const fields = asana.custom_field_settings.map(({ custom_field }) => custom_field);
  const selects = fields.filter((field) => propertyTypeOf(field) === 'select');
  const numbers = fields.filter((field) => propertyTypeOf(field) === 'number');
  const statusField = chosenField(selects, settings.status, () => suggestedStatusField(selects, sections));
  const priorityField = chosenField(selects, settings.priority, () => selects.find(({ name }) => PRIORITY_FIELD.test(name)));
  const estimateField = chosenField(numbers, settings.estimate, () => numbers.find(({ name }) => ESTIMATE_FIELD.test(name)));
  const hidden = new Set([statusField?.gid, priorityField?.gid, estimateField?.gid]);
  const priority = priorityField ? priorityFieldOf(priorityField) : null;
  const separateStatusFields = statusField ? [] : selects.filter(({ gid, name }) => STATUS_FIELD.test(name) && !hidden.has(gid));
  return {
    statusFieldId: statusField?.gid ?? null,
    priorityField: priority,
    estimateFieldId: estimateField?.gid ?? null,
    project: {
      ...summaryOf(asana),
      statuses: statusField ? fieldStatuses(statusField) : sectionStatuses(sections),
      properties: fields.filter((field) => !hidden.has(field.gid) && !isTaskKey(field)).map(propertyOf),
      statusField: statusField ? propertyOf(statusField) : null,
      ...(separateStatusFields.length > 0
        ? { statusLabel: SECTION_LABEL, keyPropertyIds: separateStatusFields.map(({ gid }) => gid) }
        : {}),
      priorities: priority?.levels.map((level) => level.priority) ?? [],
      hasEstimate: estimateField !== undefined,
      settings: [
        settingOf('status', 'Status', 'What moves a task through the workflow', statusField, selects, {
          value: SECTIONS,
          label: 'Sections',
        }),
        settingOf('priority', 'Priority', 'The field that holds the priority', priorityField, selects, { value: NOTHING, label: 'None' }),
        settingOf('estimate', 'Estimate', 'The number field that holds the estimate', estimateField, numbers, {
          value: NOTHING,
          label: 'None',
        }),
      ],
      loaded: false,
    },
  };
}

export function summaryOf(asana: AsanaProject): ProjectSummary {
  return {
    id: asana.gid,
    teamId: asana.team,
    name: asana.name,
    color: colorOf(asana.color),
    ownerId: asana.owner,
    memberIds: asana.members,
    startOn: asana.start_on,
    dueOn: asana.due_on,
    health: healthOf(asana.current_status?.color ?? ''),
    url: asana.permalink_url,
  };
}

export function sectionStatusOf(section: Named): Status {
  const name = UNNAMED_SECTION.test(section.name) ? 'To do' : section.name;
  return { id: section.gid, name, kind: statusKindOf(name) };
}

export function isTaskKey(field: { resource_subtype: string; representation_type: string }): boolean {
  return field.representation_type === 'custom_id' || field.resource_subtype === 'custom_id';
}

export function propertyTypeOf(
  field: Pick<FieldDefinition, 'representation_type' | 'resource_subtype' | 'is_value_read_only'>,
): PropertyType {
  if (field.is_value_read_only === true) {
    return 'readOnly';
  }
  switch (field.representation_type || field.resource_subtype) {
    case 'enum':
      return 'select';
    case 'multi_enum':
      return 'multiSelect';
    case 'number':
    case 'text':
    case 'date':
    case 'people':
      return field.representation_type === '' ? toPropertyType(field.resource_subtype) : toPropertyType(field.representation_type);
    default:
      return 'readOnly';
  }
}

function toPropertyType(asanaType: string): PropertyType {
  return asanaType === 'number' || asanaType === 'text' || asanaType === 'date' || asanaType === 'people' ? asanaType : 'readOnly';
}

function chosenField(
  candidates: FieldDefinition[],
  setting: string | undefined,
  suggest: () => FieldDefinition | undefined,
): FieldDefinition | undefined {
  if (setting === undefined) {
    return suggest();
  }
  return candidates.find(({ gid }) => gid === setting);
}

function suggestedStatusField(selects: FieldDefinition[], sections: Named[]): FieldDefinition | undefined {
  return looksLikeWorkflow(sections.map(({ name }) => name)) ? undefined : selects.find(({ name }) => STATUS_FIELD.test(name));
}

function sectionStatuses(sections: Named[]): Status[] {
  return withDone(sections.map(sectionStatusOf));
}

function fieldStatuses(field: FieldDefinition): Status[] {
  const options = field.enum_options.map(({ gid, name }): Status => ({ id: gid, name, kind: statusKindOf(name) }));
  return withDone([EMPTY_FIELD_STATUS, ...options]);
}

function withDone(statuses: Status[]): Status[] {
  return statuses.some(({ kind }) => kind === 'completed') ? statuses : [...statuses, DONE_STATUS];
}

function priorityFieldOf(field: FieldDefinition): PriorityField {
  const levels = new Map<Priority, string>();
  for (const option of field.enum_options) {
    const priority = priorityOf(option.name);
    if (priority !== 0 && !levels.has(priority)) {
      levels.set(priority, option.gid);
    }
  }
  return {
    id: field.gid,
    levels: [...levels].map(([priority, optionId]) => ({ priority, optionId })).toSorted((left, right) => left.priority - right.priority),
  };
}

function propertyOf(field: FieldDefinition): Property {
  return {
    id: field.gid,
    name: field.name,
    type: propertyTypeOf(field),
    options: field.enum_options.map(({ gid, name, color }) => ({ id: gid, name, color: colorOf(color) })),
  };
}

function settingOf(
  key: string,
  label: string,
  help: string,
  chosen: FieldDefinition | undefined,
  fields: FieldDefinition[],
  fallback: { value: string; label: string },
): ProjectSetting {
  return {
    key,
    label,
    help,
    value: chosen?.gid ?? fallback.value,
    choices: [fallback, ...fields.map(({ gid, name }) => ({ value: gid, label: name }))],
  };
}
