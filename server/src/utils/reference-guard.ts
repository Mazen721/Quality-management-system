import mongoose, { type Query, type Schema, type Types } from 'mongoose';
import { API_ERROR_CODES } from '@qms/shared';
import { AppError } from './app-error.js';

export interface ReferenceCheck {
  collection: string;
  buildFilter: (ids: Types.ObjectId[]) => Record<string, unknown>;
}

export async function hasReferencingDocument(
  collectionName: string,
  filter: Record<string, unknown>,
): Promise<boolean> {
  if (mongoose.connection.readyState !== 1) {
    return false;
  }
  const doc = await mongoose.connection
    .collection(collectionName)
    .findOne(filter, { projection: { _id: 1 } });
  return doc !== null;
}

async function assertNoReferences(
  ids: Types.ObjectId[],
  checks: readonly ReferenceCheck[],
  messageAr: string,
): Promise<void> {
  if (ids.length === 0) return;

  for (const check of checks) {
    const exists = await hasReferencingDocument(
      check.collection,
      check.buildFilter(ids),
    );
    if (exists) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.ENTITY_HAS_HISTORY,
        messageAr,
      });
    }
  }
}

export function attachPreDeleteReferenceGuard<T>(
  schema: Schema<T>,
  checks: readonly ReferenceCheck[],
  messageAr: string,
): void {
  schema.pre(
    'deleteOne',
    { document: true, query: false },
    async function () {
      const docId = (this as unknown as { _id?: Types.ObjectId })._id;
      if (docId) {
        await assertNoReferences([docId], checks, messageAr);
      }
    },
  );

  schema.pre(
    ['deleteOne', 'deleteMany', 'findOneAndDelete'],
    { document: false, query: true },
    async function () {
      const query = this as unknown as Query<unknown, unknown>;
      const docs = await query.model
        .find(query.getFilter(), { _id: 1 })
        .lean<Array<{ _id: Types.ObjectId }>>();
      const ids = docs.map((doc) => doc._id);
      await assertNoReferences(ids, checks, messageAr);
    },
  );
}
