/**
 * @jest-environment node
 */
import { ApolloLink } from "@apollo/client";

import { getApolloClient } from "@/lib/apollo";

jest.mock("apollo-upload-client/createUploadLink.mjs", () => ({
  __esModule: true,
  default: () => ApolloLink.empty(),
}));

describe("getApolloClient (server)", () => {
  test("gives every call its own client, so no data is shared between requests", () => {
    expect(typeof window).toBe("undefined");
    expect(getApolloClient()).not.toBe(getApolloClient());
  });
});
