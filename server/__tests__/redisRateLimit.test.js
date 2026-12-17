import { jest } from "@jest/globals";

const createFakeClient = () => {
  let resolveConnect;
  let rejectConnect;
  const connectPromise = new Promise((resolve, reject) => {
    resolveConnect = resolve;
    rejectConnect = reject;
  });

  const client = {
    isReady: false,
    isOpen: false,
    on: jest.fn(),
    connect: jest.fn(() => connectPromise),
    sendCommand: jest.fn(async (args) => {
      if (!client.isReady) {
        throw new Error("The client is offline");
      }
      if (args[0] === "SCRIPT" && args[1] === "LOAD") {
        return "sha1-script";
      }
      return [1, Date.now() + 60_000];
    }),
    destroy: jest.fn(),
    __resolveConnect: () => {
      client.isReady = true;
      client.isOpen = true;
      resolveConnect();
    },
    __rejectConnect: (err) => {
      client.isReady = false;
      client.isOpen = false;
      rejectConnect(err);
    },
  };
  return client;
};

const capturedSendCommands = [];
let fakeClient;
let capturedCreateClientOpts;

jest.unstable_mockModule("redis", () => ({
  createClient: jest.fn((opts) => {
    capturedCreateClientOpts = opts;
    return fakeClient;
  }),
}));

jest.unstable_mockModule("rate-limit-redis", () => ({
  RedisStore: class MockRedisStore {
    constructor({ prefix, sendCommand }) {
      this.prefix = prefix;
      this.sendCommand = sendCommand;
      capturedSendCommands.push(sendCommand);
    }
  },
}));

describe("redis rate-limit store startup race", () => {
  const originalRedisUrl = process.env.REDIS_URL;

  beforeEach(() => {
    jest.resetModules();
    capturedSendCommands.length = 0;
    fakeClient = createFakeClient();
    capturedCreateClientOpts = undefined;
    process.env.REDIS_URL = "redis://valkey:6379";
  });

  afterAll(() => {
    if (originalRedisUrl === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = originalRedisUrl;
    }
  });

  it("keeps disableOfflineQueue enabled and awaits initial connect before SCRIPT LOAD", async () => {
    const { createStoreOptions, closeRedis } = await import("../config/redis.js");
    const { store, passOnStoreError } = createStoreOptions("rl:auth:");

    expect(passOnStoreError).toBe(true);
    expect(capturedCreateClientOpts).toMatchObject({
      url: "redis://valkey:6379",
      disableOfflineQueue: true,
      socket: { connectTimeout: expect.any(Number) },
    });

    // Simulate SCRIPT LOAD firing immediately while socket handshake is still pending
    const scriptLoad = store.sendCommand("SCRIPT", "LOAD", "return 1");
    await Promise.resolve();
    expect(fakeClient.sendCommand).not.toHaveBeenCalled();

    fakeClient.__resolveConnect();
    await expect(scriptLoad).resolves.toBe("sha1-script");
    expect(fakeClient.sendCommand).toHaveBeenCalledWith(["SCRIPT", "LOAD", "return 1"]);

    // Subsequent runtime disconnect must fail fast without awaiting initial connect
    fakeClient.isReady = false;
    await expect(store.sendCommand("EVALSHA", "sha1-script")).rejects.toThrow("The client is offline");

    await closeRedis();
  });

  it("fails fast after initial connect rejects instead of hanging", async () => {
    const { createStoreOptions, closeRedis } = await import("../config/redis.js");
    const { store } = createStoreOptions("rl:session:");

    const scriptLoad = store.sendCommand("SCRIPT", "LOAD", "return 1");
    fakeClient.__rejectConnect(new Error("ECONNREFUSED"));

    await expect(scriptLoad).rejects.toThrow("The client is offline");
    expect(fakeClient.sendCommand).toHaveBeenCalledTimes(1);

    await closeRedis();
  });
});
