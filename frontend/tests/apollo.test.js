import { ApolloLink } from "@apollo/client";

import { getApolloClient } from "@/lib/apollo";

// The real module is ESM-only, which jest does not load.
jest.mock("apollo-upload-client/createUploadLink.mjs", () => ({
  __esModule: true,
  default: () => ApolloLink.empty(),
}));

describe("getApolloClient (browser)", () => {
  test("reuses one client, so one cache, for the whole session", () => {
    expect(getApolloClient()).toBe(getApolloClient());
  });
});
