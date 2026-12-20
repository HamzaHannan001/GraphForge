import { parentPort } from 'node:worker_threads';
import { serializeError } from './errors';
import { executeAnalysis, type AnalysisTask } from './tasks';

// Entry point of an analysis worker thread: runs one task per message.
parentPort!.on('message', (message: { id: number; task: AnalysisTask }) => {
  try {
    parentPort!.postMessage({ id: message.id, ok: true, value: executeAnalysis(message.task) });
  } catch (error) {
    parentPort!.postMessage({ id: message.id, ok: false, error: serializeError(error) });
  }
});
