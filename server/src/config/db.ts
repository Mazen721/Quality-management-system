import mongoose from 'mongoose';

mongoose.set('strict', 'throw');

export type DatabaseHealthState =
  | 'connected'
  | 'connecting'
  | 'disconnecting'
  | 'disconnected';

const READY_STATE_MAP: Record<number, DatabaseHealthState> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export function getDatabaseHealthState(): DatabaseHealthState {
  return READY_STATE_MAP[mongoose.connection.readyState] ?? 'disconnected';
}

export async function connectDatabase(mongoUri: string): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }
  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 5000,
  });
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }
  await mongoose.disconnect();
}
