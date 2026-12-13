// Graceful shutdown: stop accepting new connections, let in-flight requests
// finish, close the database, then exit. Dependencies are injected so the
// sequence can be unit-tested without killing the test process.
export function createShutdownHandler({
  getServer,
  closeDb,
  logger,
  exit = process.exit,
  timeoutMs = 10000,
}) {
  let shuttingDown = false;

  return async function shutdown(signal) {
    // A second Ctrl+C / SIGTERM must not start a second shutdown
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info({ signal }, "shutdown signal received, closing server");

    // If something hangs (a stuck request, a dead DB), do not hang forever
    const forceTimer = setTimeout(() => {
      logger.error({ timeoutMs }, "graceful shutdown timed out, forcing exit");
      exit(1);
    }, timeoutMs);
    forceTimer.unref?.();

    try {
      const server = getServer();

      if (server) {
        await new Promise((resolve, reject) => {
          // close() stops accepting new connections and resolves once the
          // existing ones have ended
          server.close((error) => (error ? reject(error) : resolve()));
          // Idle keep-alive sockets would otherwise hold close() open
          server.closeIdleConnections?.();
        });
        logger.info("http server closed");
      }

      await closeDb();
      logger.info("database connection closed");

      clearTimeout(forceTimer);
      exit(0);
    } catch (error) {
      logger.error({ err: error }, "error during shutdown");
      clearTimeout(forceTimer);
      exit(1);
    }
  };
}
