import { startDemoStack } from './demo-stack.ts';

const stack = await startDemoStack({ port: Number(process.env.PORT ?? 4800) });
console.log(`The demo runs on ${stack.url}, against a simulated Asana on ${stack.asanaUrl}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void stack.close().then(() => process.exit(0)));
}
