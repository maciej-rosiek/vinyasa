import { z } from 'zod';
import type { Priority } from './model.ts';
import { richNodeSchema } from './rich-text.ts';

const id = z.string().min(1).max(100);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const priority: z.ZodType<Priority> = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const title = z.string().trim().min(1).max(1024);
const propertyValue = z.union([z.string(), z.number(), z.array(z.string()), z.null()]);

export const commandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('createTask'),
    taskId: id,
    projectId: id.nullable(),
    statusId: id.nullable(),
    parentId: id.nullable(),
    title,
    description: richNodeSchema.nullable(),
    assigneeId: id.nullable(),
    priority,
    estimate: z.number().nullable(),
    dueOn: day.nullable(),
    labelIds: z.array(id),
  }),
  z.object({
    type: z.literal('updateTask'),
    taskId: id,
    changes: z.object({
      title: title.optional(),
      assigneeId: id.nullable().optional(),
      startOn: day.nullable().optional(),
      dueOn: day.nullable().optional(),
      priority: priority.optional(),
      estimate: z.number().nullable().optional(),
      properties: z.record(z.string(), propertyValue).optional(),
    }),
  }),
  z.object({ type: z.literal('describeTask'), taskId: id, body: richNodeSchema }),
  z.object({
    type: z.literal('placeTask'),
    taskId: id,
    projectId: id.nullable(),
    statusId: id,
    beforeId: id.nullable(),
    afterId: id.nullable(),
  }),
  z.object({ type: z.literal('placeSubIssue'), taskId: id, parentId: id.nullable(), beforeId: id.nullable(), afterId: id.nullable() }),
  z.object({ type: z.literal('addToProject'), taskId: id, projectId: id, statusId: id.nullable() }),
  z.object({ type: z.literal('removeFromProject'), taskId: id, projectId: id }),
  z.object({ type: z.literal('setLabel'), taskId: id, labelId: id, on: z.boolean() }),
  z.object({ type: z.literal('setSubscriber'), taskId: id, userId: id, on: z.boolean() }),
  z.object({ type: z.literal('setBlockedBy'), taskId: id, blockerId: id, on: z.boolean() }),
  z.object({ type: z.literal('deleteTask'), taskId: id }),
  z.object({ type: z.literal('addComment'), taskId: id, commentId: id, body: richNodeSchema }),
  z.object({ type: z.literal('editComment'), taskId: id, commentId: id, body: richNodeSchema }),
  z.object({ type: z.literal('deleteComment'), taskId: id, commentId: id }),
  z.object({ type: z.literal('markNotifications'), notificationIds: z.array(id).min(1), read: z.boolean() }),
  z.object({ type: z.literal('changeProjectSetting'), projectId: id, key: z.string(), value: z.string() }),
  z.object({
    type: z.literal('saveView'),
    view: z.object({
      id,
      name: z.string().trim().min(1).max(200),
      source: z.string(),
      display: z.string().max(10_000),
      createdAt: z.string(),
      ownerId: id.optional(),
      sharing: z.enum(['readable', 'editable']).optional(),
    }),
  }),
  z.object({ type: z.literal('deleteView'), viewId: id }),
  z.object({ type: z.literal('addFavorite'), favorite: z.object({ id, projectId: id, createdAt: z.string() }) }),
  z.object({ type: z.literal('removeFavorite'), favoriteId: id }),
]);

export type Command = z.infer<typeof commandSchema>;

export type CommandOf<Type extends Command['type']> = Extract<Command, { type: Type }>;

export type TaskCommand = Exclude<
  Command,
  | CommandOf<'markNotifications'>
  | CommandOf<'changeProjectSetting'>
  | CommandOf<'saveView'>
  | CommandOf<'deleteView'>
  | CommandOf<'addFavorite'>
  | CommandOf<'removeFavorite'>
>;

export const TEMPORARY_ID_PREFIX = 'new-';

export function isTemporaryId(value: string): boolean {
  return value.startsWith(TEMPORARY_ID_PREFIX);
}
