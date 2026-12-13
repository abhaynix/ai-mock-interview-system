import { jest } from '@jest/globals';
import { createShutdownHandler } from '../config/shutdown.js';

const makeLogger = () => ({ info: jest.fn(), error: jest.fn() });

const makeServer = ({ closeError } = {}) => ({
  close: jest.fn((cb) => setImmediate(() => cb(closeError))),
  closeIdleConnections: jest.fn(),
});

describe('graceful shutdown', () => {
  it('stops the HTTP server, closes the database, then exits 0', async () => {
    const order = [];
    const server = makeServer();
    server.close.mockImplementation((cb) => { order.push('server.close'); setImmediate(() => cb()); });
    const closeDb = jest.fn(async () => { order.push('closeDb'); });
    const exit = jest.fn();

    const shutdown = createShutdownHandler({ getServer: () => server, closeDb, logger: makeLogger(), exit });
    await shutdown('SIGTERM');

    expect(order).toEqual(['server.close', 'closeDb']);
    expect(server.closeIdleConnections).toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('ignores a second signal while shutting down', async () => {
    const server = makeServer();
    const closeDb = jest.fn(async () => {});
    const exit = jest.fn();
    const shutdown = createShutdownHandler({ getServer: () => server, closeDb, logger: makeLogger(), exit });

    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);

    expect(server.close).toHaveBeenCalledTimes(1);
    expect(closeDb).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('still closes the database when the server never started (signal during boot)', async () => {
    const closeDb = jest.fn(async () => {});
    const exit = jest.fn();
    const shutdown = createShutdownHandler({ getServer: () => null, closeDb, logger: makeLogger(), exit });

    await shutdown('SIGINT');

    expect(closeDb).toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('exits 1 when closing fails', async () => {
    const server = makeServer({ closeError: new Error('boom') });
    const exit = jest.fn();
    const logger = makeLogger();
    const shutdown = createShutdownHandler({ getServer: () => server, closeDb: jest.fn(), logger, exit });

    await shutdown('SIGTERM');

    expect(logger.error).toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('forces exit 1 if shutdown hangs past the timeout', async () => {
    jest.useFakeTimers();
    try {
      const server = { close: jest.fn(), closeIdleConnections: jest.fn() }; // never calls back
      const exit = jest.fn();
      const shutdown = createShutdownHandler({
        getServer: () => server, closeDb: jest.fn(), logger: makeLogger(), exit, timeoutMs: 5000,
      });

      shutdown('SIGTERM');
      await jest.advanceTimersByTimeAsync(5000);

      expect(exit).toHaveBeenCalledWith(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
