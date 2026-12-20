// Plain-JavaScript entry of an analysis worker thread. Registers the tsx
// loader in this thread, then loads the TypeScript worker. This works the same
// whether the parent runs under tsx (the servers) or another runner (vitest).
import { register } from 'tsx/esm/api';

register();
await import('./worker.ts');
