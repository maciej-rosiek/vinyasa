import type { Task } from '@vinyasa/core';
import { useRecord } from '../replica/index.ts';
import { dayLabel } from '../ui/dates.ts';
import type { ShownFields } from './shown-fields.ts';
import { Estimate, TaskDueDate, TaskLabels, TaskProject, TaskProperty, TextChip } from './task-parts.tsx';

export function TaskFacts({ task, fields: { shown, properties } }: { task: Task; fields: ShownFields }) {
  const creator = useRecord('user', shown.has('creator') ? task.creatorId : null);
  return (
    <>
      {properties.map((property) => (
        <TaskProperty key={property.id} task={task} property={property} />
      ))}
      {shown.has('label') && <TaskLabels task={task} />}
      {shown.has('project') && <TaskProject task={task} />}
      {shown.has('start') && task.startOn !== null && <TextChip name="Start date" text={`Starts ${dayLabel(task.startOn)}`} />}
      {shown.has('due') && <TaskDueDate task={task} />}
      {shown.has('estimate') && task.estimate !== null && <Estimate points={task.estimate} />}
      {creator && <TextChip name="Creator" text={`By ${creator.name}`} />}
    </>
  );
}
