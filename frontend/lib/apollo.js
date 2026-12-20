import { ApolloClient, InMemoryCache } from "@apollo/client";
import { setContext } from "@apollo/client/link/context";
import createUploadLink from "apollo-upload-client/createUploadLink.mjs";
import JsCookie from "js-cookie";

import { apiUrl } from "@/lib/util";

const backendUrl =
  typeof window === "undefined"
    ? "http://backend:1337" // server
    : apiUrl; // client;

const httpLink = createUploadLink({
  uri: `${backendUrl}/graphql`,
});

const authLink = setContext((_, { headers }) => {
  const jwt = JsCookie.get("jwt");
  if (jwt) {
    return {
      headers: {
        ...headers,
        Authorization: `Bearer ${jwt}`,
      },
    };
  } else {
    return { headers };
  }
});

const createApolloClient = () =>
  new ApolloClient({
    cache: new InMemoryCache(),
    link: authLink.concat(httpLink),
  });

let browserClient = null;

// On the server (getStaticProps) every call gets a fresh client, so cached data
// is never shared between requests. In the browser there is one client, and so
// one cache, for the whole session.
export const getApolloClient = () => {
  if (typeof window === "undefined") {
    return createApolloClient();
  }
  if (!browserClient) {
    browserClient = createApolloClient();
  }
  return browserClient;
};
