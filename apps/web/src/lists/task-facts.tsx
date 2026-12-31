import type { Task } from '@vinyasa/core';
import { dayLabel, isFilled } from '@vinyasa/lists';
import { useRecord } from '../replica/index.ts';
import { TaskPullRequests } from '../reviews/task-pull-requests.tsx';
import type { ShownFields } from './shown-fields.ts';
import { EmptyKeyProperties, Estimate, TaskDueDate, TaskLabels, TaskProject, TaskProperty, TextChip } from './task-parts.tsx';

interface TaskFactsProps {
  task: Task;
  fields: ShownFields;
  isActive?: boolean;
}

export function TaskFacts({ task, fields: { shown, properties }, isActive = false }: TaskFactsProps) {
  const creator = useRecord('user', shown.has('creator') ? task.creatorId : null);
  return (
    <>
      {isActive && <EmptyKeyProperties task={task} properties={properties} />}
      {properties
        .filter(({ id }) => isFilled(task.properties[id]))
        .map((property) => (
          <TaskProperty key={property.id} task={task} property={property} />
        ))}
      {shown.has('label') && <TaskLabels task={task} />}
      {shown.has('project') && <TaskProject task={task} />}
      {shown.has('start') && task.startOn !== null && <TextChip name="Start date" text={`Starts ${dayLabel(task.startOn)}`} />}
      {shown.has('due') && <TaskDueDate task={task} />}
      {shown.has('estimate') && task.estimate !== null && <Estimate points={task.estimate} />}
      {shown.has('pullRequest') && <TaskPullRequests taskId={task.id} />}
      {creator && <TextChip name="Creator" text={`By ${creator.name}`} />}
    </>
  );
}
