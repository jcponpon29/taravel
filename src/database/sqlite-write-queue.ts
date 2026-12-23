export interface SqliteTransactionCapable {
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export interface AsyncWriteQueue {
  run<T>(task: () => Promise<T>): Promise<T>;
  runTransaction<T>(db: SqliteTransactionCapable, task: () => Promise<T>): Promise<T>;
}

/**
 * FIFO async write/transaction serializer for a single shared `expo-sqlite` connection.
 *
 * `expo-sqlite`'s `withTransactionAsync` executes raw `BEGIN`/`COMMIT` statements on the
 * shared handle without queueing concurrent callers. Running all mutations and batch
 * transactions through this queue prevents `Error: cannot start a transaction within a
 * transaction` and stops standalone writes from interleaving into an active transaction.
 */
export function createAsyncWriteQueue(): AsyncWriteQueue {
  let tail: Promise<void> = Promise.resolve();

  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const previous = tail;
    let release: () => void = () => {};
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });

    return previous
      .catch(() => undefined)
      .then(async () => {
        try {
          return await task();
        } finally {
          release();
        }
      });
  };

  const runTransaction = <T>(
    db: SqliteTransactionCapable,
    task: () => Promise<T>
  ): Promise<T> =>
    run(async () => {
      let result!: T;
      await db.withTransactionAsync(async () => {
        result = await task();
      });
      return result;
    });

  return {
    run,
    runTransaction,
  };
}
