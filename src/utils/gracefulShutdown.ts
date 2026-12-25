export interface ClosableServer {
  close(callback: (error?: Error) => void): void;
}

export interface GracefulShutdownOptions {
  server: ClosableServer;
  disconnect: () => Promise<void>;
  exit: (code: number) => void;
  log?: (message: string, meta?: Record<string, unknown>) => void;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;

// Returns an idempotent shutdown function: repeated signals reuse the in-flight
// promise, and a hung close/disconnect is bounded by a forced exit timeout.
export function createGracefulShutdown(
  options: GracefulShutdownOptions,
): (reason: string, exitCode?: number) => Promise<void> {
  let inProgress: Promise<void> | null = null;

  return (reason, exitCode = 0) => {
    if (inProgress) return inProgress;

    inProgress = (async () => {
      const log = options.log ?? (() => undefined);
      log(`[server] Shutting down (${reason})...`);

      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Shutdown timed out.')),
          options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        );
        timer.unref();
      });

      try {
        await Promise.race([
          (async () => {
            await new Promise<void>((resolve, reject) => {
              options.server.close((error) => (error ? reject(error) : resolve()));
            });
            await options.disconnect();
          })(),
          timeout,
        ]);
        options.exit(exitCode);
      } catch (error: unknown) {
        log('[server] Graceful shutdown failed; forcing exit.', {
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        options.exit(1);
      } finally {
        if (timer) clearTimeout(timer);
      }
    })();

    return inProgress;
  };
}
