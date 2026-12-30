import { z } from 'zod';

const nullishText = z
  .string()
  .nullish()
  .transform((value) => value ?? '');

const nullableText = z
  .string()
  .nullish()
  .transform((value) => value ?? null);

export const referenceSchema = z.object({ gid: z.string() });

const reference = referenceSchema.nullish().transform((value) => value?.gid ?? null);

const references = z
  .array(referenceSchema)
  .nullish()
  .transform((value) => (value ?? []).map(({ gid }) => gid));

export const namedSchema = z.object({ gid: z.string(), name: nullishText });

export type Named = z.infer<typeof namedSchema>;

export const USER_FIELDS = ['name', 'email', 'photo.image_60x60'] as const;

export const userSchema = z.object({
  gid: z.string(),
  name: nullishText,
  email: nullableText,
  photo: z.object({ image_60x60: nullableText }).nullish(),
});

export const accountSchema = userSchema.extend({ workspaces: z.array(namedSchema) });

export const membershipSchema = z.object({ workspace: referenceSchema, is_guest: z.boolean().nullish() });

export const tagSchema = z.object({ gid: z.string(), name: nullishText, color: nullableText });

const enumOptionSchema = z.object({
  gid: z.string(),
  name: z.string(),
  enabled: z.boolean().nullish(),
  color: nullableText,
});

export const fieldDefinitionSchema = z.object({
  gid: z.string(),
  name: z.string(),
  resource_subtype: nullishText,
  representation_type: nullishText,
  is_value_read_only: z.boolean().nullish(),
  enum_options: z
    .array(enumOptionSchema)
    .nullish()
    .transform((value) => (value ?? []).filter(({ enabled }) => enabled !== false)),
});

export type FieldDefinition = z.infer<typeof fieldDefinitionSchema>;

export const PROJECT_FIELDS = [
  'name',
  'color',
  'team',
  'owner',
  'members',
  'start_on',
  'due_on',
  'permalink_url',
  'current_status.color',
] as const;

const FIELD_DEFINITION_FIELDS = [
  'name',
  'resource_subtype',
  'representation_type',
  'is_value_read_only',
  'enum_options.name',
  'enum_options.enabled',
  'enum_options.color',
];

export const PROJECT_LAYOUT_FIELDS = [
  ...PROJECT_FIELDS,
  ...FIELD_DEFINITION_FIELDS.map((field) => `custom_field_settings.custom_field.${field}`),
];

export const projectSchema = z.object({
  gid: z.string(),
  name: nullishText,
  color: nullableText,
  team: reference,
  owner: reference,
  members: references,
  start_on: nullableText,
  due_on: nullableText,
  permalink_url: nullishText,
  current_status: z.object({ color: nullishText }).nullish(),
  custom_field_settings: z
    .array(z.object({ custom_field: fieldDefinitionSchema }))
    .nullish()
    .transform((value) => value ?? []),
});

export type AsanaProject = z.infer<typeof projectSchema>;

export const TASK_FIELDS = [
  'name',
  'completed',
  'completed_at',
  'created_at',
  'modified_at',
  'created_by',
  'assignee',
  'followers',
  'start_on',
  'due_on',
  'parent',
  'num_subtasks',
  'permalink_url',
  'html_notes',
  'tags',
  'memberships.project',
  'memberships.section.name',
  'custom_fields.name',
  'custom_fields.resource_subtype',
  'custom_fields.representation_type',
  'custom_fields.display_value',
  'custom_fields.enum_value',
  'custom_fields.multi_enum_values',
  'custom_fields.number_value',
  'custom_fields.text_value',
  'custom_fields.date_value',
  'custom_fields.people_value',
] as const;

export const fieldValueSchema = z.object({
  gid: z.string(),
  name: z.string(),
  resource_subtype: nullishText,
  representation_type: nullishText,
  display_value: nullableText,
  enum_value: reference,
  multi_enum_values: references,
  number_value: z.number().nullish(),
  text_value: nullableText,
  date_value: z.object({ date: nullableText }).nullish(),
  people_value: references,
});

export type FieldValue = z.infer<typeof fieldValueSchema>;

export const taskSchema = z.object({
  gid: z.string(),
  name: nullishText,
  completed: z
    .boolean()
    .nullish()
    .transform((value) => value ?? false),
  completed_at: nullableText,
  created_at: nullishText,
  modified_at: nullishText,
  created_by: reference,
  assignee: reference,
  followers: references,
  start_on: nullableText,
  due_on: nullableText,
  parent: reference,
  num_subtasks: z
    .number()
    .nullish()
    .transform((value) => value ?? 0),
  permalink_url: nullishText,
  html_notes: nullishText,
  tags: references,
  memberships: z
    .array(z.object({ project: referenceSchema, section: namedSchema.nullish() }))
    .nullish()
    .transform((value) => value ?? []),
  custom_fields: z
    .array(fieldValueSchema)
    .nullish()
    .transform((value) => value ?? []),
});

export type AsanaTask = z.infer<typeof taskSchema>;

export const STORY_FIELDS = ['type', 'resource_subtype', 'text', 'html_text', 'created_at', 'created_by.name'] as const;

export const storySchema = z.object({
  gid: z.string(),
  type: nullishText,
  resource_subtype: nullishText,
  text: nullishText,
  html_text: nullishText,
  created_at: nullishText,
  created_by: namedSchema.nullish(),
});

export const ATTACHMENT_FIELDS = ['name', 'created_at', 'download_url', 'view_url', 'permanent_url'] as const;

export const attachmentSchema = z.object({
  gid: z.string(),
  name: nullishText,
  created_at: nullishText,
  download_url: nullableText,
  view_url: nullableText,
  permanent_url: nullableText,
});

export const NOTIFICATION_FIELDS = [
  'created_at',
  'created_by',
  'created_by.name',
  'is_read',
  'story_resource_subtype',
  'work_objects',
  'work_objects.name',
  'work_objects.resource_type',
] as const;

export const notificationSchema = z.object({
  gid: z.string(),
  created_at: nullishText,
  created_by: namedSchema.nullish(),
  is_read: z
    .boolean()
    .nullish()
    .transform((value) => value ?? false),
  story_resource_subtype: nullishText,
  work_objects: z
    .array(namedSchema.extend({ resource_type: nullishText }))
    .nullish()
    .transform((value) => value ?? []),
});

export const eventsSchema = z.object({
  data: z
    .array(
      z.object({
        action: nullishText,
        resource: z.object({ gid: z.string(), resource_type: nullishText }).nullish(),
        parent: z.object({ gid: z.string(), resource_type: nullishText }).nullish(),
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
  sync: z.string(),
  has_more: z.boolean().nullish(),
});

export type AsanaEvents = z.infer<typeof eventsSchema>;
