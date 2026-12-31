import { RECORD_KINDS } from '@vinyasa/core';
import { z } from 'zod';

export const changedRow = z.object({ kind: z.enum(RECORD_KINDS), id: z.string(), revision: z.number(), data: z.string().nullable() });

export const CHANGES = `
  WITH changed AS (
    SELECT e.kind AS kind, e.id AS id, max(e.revision) AS revision
    FROM grants g CROSS JOIN entries e
    WHERE g.replica = ? AND g.user_id = ? AND e.replica = g.replica AND e.scope = g.scope
      AND e.revision > CASE WHEN g.revision > CAST(? AS BIGINT) THEN 0 ELSE CAST(? AS BIGINT) END
    GROUP BY e.kind, e.id
  )
  SELECT c.kind AS kind, c.id AS id, coalesce(r.revision, c.revision) AS revision,
    CASE WHEN EXISTS (
      SELECT 1 FROM entries v CROSS JOIN grants w
      WHERE v.replica = ? AND v.kind = c.kind AND v.id = c.id AND v.active = 1
        AND w.replica = v.replica AND w.user_id = ? AND w.scope = v.scope AND w.active = 1
    ) THEN r.data END AS data
  FROM changed c
  LEFT JOIN records r ON r.replica = ? AND r.kind = c.kind AND r.id = c.id`;
