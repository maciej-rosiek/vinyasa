import type { CheckObject, FileObject, Opinion } from './world.ts';

export interface Sample {
  summary: string;
  checks: CheckObject['state'];
  files: FileObject[];
  isMine?: boolean;
  isDraft?: boolean;
  isMerged?: boolean;
  opinion?: Opinion;
  remark?: { path: string; line: number; body: string; reply: string };
}

const FOCUS_PATCH = `@@ -1,12 +1,17 @@
 import { useEffect, useRef } from 'react';
 
-export function useFocusReturn(isOpen: boolean) {
-  const previous = useRef<Element | null>(null);
+export function useFocusReturn(isOpen: boolean, fallback?: () => HTMLElement | null) {
+  const previous = useRef<HTMLElement | null>(null);
 
   useEffect(() => {
     if (isOpen) {
-      previous.current = document.activeElement;
+      const { activeElement } = document;
+      previous.current = activeElement instanceof HTMLElement ? activeElement : null;
+      return;
     }
-  }, [isOpen]);
+    const target = previous.current?.isConnected ? previous.current : fallback?.();
+    target?.focus({ preventScroll: true });
+    previous.current = null;
+  }, [isOpen, fallback]);
 }
@@ -31,7 +36,7 @@ export function Dialog({ children, isOpen, onClose }: DialogProps) {
   const panel = useRef<HTMLDivElement>(null);
-  useFocusReturn(isOpen);
+  useFocusReturn(isOpen, () => panel.current);
 
   return (
     <div ref={panel} role="dialog" aria-modal="true">
       {children}
     </div>`;

const TEST_PATCH = `@@ -0,0 +1,14 @@
+import { expect, test } from '@playwright/test';
+
+test('the focus returns to the button that opened the dialog', async ({ page }) => {
+  // given
+  const button = page.getByRole('button', { name: 'Open' });
+  await button.click();
+
+  // when
+  await page.keyboard.press('Escape');
+
+  // then
+  await expect(button).toBeFocused();
+});
+`;

const RETRY_PATCH = `@@ -8,16 +8,22 @@ const MAX_ATTEMPTS = 8;
 
 export async function deliver(event: WebhookEvent, target: Target): Promise<void> {
-  while (true) {
+  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
     const answer = await send(event, target);
     if (answer.ok) {
+      await markDelivered(event, target);
       return;
     }
-    await sleep(1_000);
+    await sleep(backoff(attempt));
   }
+  await disable(target, 'too many failed deliveries');
+}
+
+function backoff(attempt: number): number {
+  return Math.min(60_000, 500 * 2 ** attempt);
 }`;

const SQL_PATCH = `@@ -0,0 +1,4 @@
+create index concurrently if not exists activity_by_project
+  on activity (project_id, created_at desc);
+
+drop index if exists activity_project_id;`;

const STYLE_PATCH = `@@ -14,9 +14,9 @@
 :root[data-theme='dark'] {
   --surface: #151518;
-  --text-secondary: #6b6b76;
+  --text-secondary: #9a9aa6;
   --text-primary: #ededf0;
-  --border: #202024;
+  --border: #2b2b31;
 }`;

const DELETED_PATCH = `@@ -1,5 +0,0 @@
-export function legacyFocus(element: HTMLElement) {
-  setTimeout(() => {
-    element.focus();
-  }, 50);
-}`;

const FOCUS_FILES: FileObject[] = [
  { path: 'src/ui/dialog.tsx', status: 'modified', patch: FOCUS_PATCH },
  { path: 'src/ui/legacy-focus.ts', status: 'removed', patch: DELETED_PATCH },
  { path: 'e2e/dialog.spec.ts', status: 'added', patch: TEST_PATCH },
];

const RETRY_FILES: FileObject[] = [
  { path: 'src/webhooks/deliver.ts', status: 'modified', patch: RETRY_PATCH },
  { path: 'migrations/0042_activity_index.sql', status: 'added', patch: SQL_PATCH },
];

const STYLE_FILES: FileObject[] = [
  { path: 'src/styles/theme.css', status: 'modified', patch: STYLE_PATCH },
  { path: 'assets/preview.png', status: 'modified', patch: null },
];

export const SAMPLES: Sample[] = [
  {
    summary:
      '## What changed\n\nThe dialog remembers what had the focus and gives it back when it closes.\n\n- [x] Works with a menu inside of a dialog\n- [x] No timers\n- [ ] Check with a screen reader\n\n```ts\nuseFocusReturn(isOpen, () => panel.current);\n```',
    checks: 'SUCCESS',
    files: FOCUS_FILES,
    remark: {
      path: 'src/ui/dialog.tsx',
      line: 14,
      body: 'What happens when the button is **gone** at this point?',
      reply: 'Then the fallback gets the focus, see `isConnected`.',
    },
  },
  {
    summary: 'Failed deliveries wait longer after each attempt. After 8 attempts the target is switched off and its owner gets a mail.',
    checks: 'FAILURE',
    files: RETRY_FILES,
    isMine: true,
    opinion: 'CHANGES_REQUESTED',
  },
  {
    summary: 'The secondary text now has a contrast of 6.2 on the dark surface.',
    checks: 'SUCCESS',
    files: STYLE_FILES,
    isMine: true,
    opinion: 'APPROVED',
  },
  { summary: 'First version, not ready yet. The measuring comes next.', checks: 'PENDING', files: FOCUS_FILES, isDraft: true },
  { summary: 'Adds the index that the slow query needs.', checks: 'SUCCESS', files: RETRY_FILES, opinion: 'APPROVED', isMerged: true },
];
