const policy = require("../config/policies/noReplaceUpload");

describe("noReplaceUpload policy", () => {
  beforeEach(() => {
    global.strapi = {
      errors: {
        forbidden: (message) =>
          Object.assign(new Error(message), { status: 403 }),
      },
    };
  });
  afterEach(() => {
    delete global.strapi;
  });

  const run = (ctx) => {
    const next = jest.fn().mockResolvedValue("next");
    return policy(ctx, next).then(
      (result) => ({ result, next }),
      (error) => ({ error, next })
    );
  };

  test("a normal upload passes for a registered user", async () => {
    const { result, next } = await run({
      query: {},
      state: { user: { id: 1 } },
    });
    expect(result).toBe("next");
    expect(next).toHaveBeenCalled();
  });

  test("replacing a file (?id=) is forbidden for a registered user", async () => {
    const { error, next } = await run({
      query: { id: "5" },
      state: { user: { id: 1 } },
    });
    expect(error.status).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  test("replacing a file is forbidden without any state", async () => {
    const { error } = await run({ query: { id: "5" } });
    expect(error.status).toBe(403);
  });

  test("an admin can replace a file", async () => {
    const { result } = await run({
      query: { id: "5" },
      state: { isAuthenticatedAdmin: true },
    });
    expect(result).toBe("next");
  });
});
