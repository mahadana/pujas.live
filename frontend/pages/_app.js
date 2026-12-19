// See https://github.com/mui-org/material-ui/blob/master/examples/nextjs/pages/_app.js

import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import { ApolloProvider } from "@apollo/client";
import CssBaseline from "@material-ui/core/CssBaseline";
import { ThemeProvider } from "@material-ui/core/styles";
import PropTypes from "prop-types";
import Head from "next/head";
import { useEffect, useState } from "react";

import ChannelRecordingsModal from "@/components/ChannelRecordingsModal";
import ChantingBooksModal from "@/components/ChantingBooksModal";
import LoadingProvider from "@/components/LoadingProvider";
import SnackbarProvider from "@/components/SnackbarProvider";
import UserProvider from "@/components/UserProvider";
import VideoModal from "@/components/VideoModal";
import { getApolloClient } from "@/lib/apollo";
import theme from "@/lib/theme";
import { apiUrl, cdnDomain, s3Domain, siteName } from "@/lib/util";

if (typeof window !== "undefined") {
  import("fullscreen-polyfill");
}

const MyApp = ({ Component, pageProps }) => {
  // One client per server render, one shared client in the browser.
  const [apolloClient] = useState(getApolloClient);

  useEffect(() => {
    // Remove the server-side injected CSS.
    const jssStyles = document.querySelector("#jss-server-side");
    if (jssStyles) {
      jssStyles.parentElement.removeChild(jssStyles);
    }
  }, []);

  return (
    <>
      <Head>
        <title>{siteName}</title>
        <meta
          name="viewport"
          content="minimum-scale=1, initial-scale=1, width=device-width"
        />
        <meta
          name="description"
          content="Livestreams and meditation groups in the Thai Forest tradition"
        />
        <link rel="dns-prefetch" href={`${apiUrl}/`} />
        {cdnDomain && <link rel="dns-prefetch" href={`//${cdnDomain}/`} />}
        {s3Domain && <link rel="dns-prefetch" href={`//${s3Domain}/`} />}
      </Head>
      <style jsx global>
        {`
          body {
            overflow-y: scroll;
          }
        `}
      </style>
      <ApolloProvider client={apolloClient}>
        <ThemeProvider theme={theme}>
          <UserProvider>
            <SnackbarProvider>
              <LoadingProvider>
                <ChantingBooksModal>
                  <VideoModal>
                    <ChannelRecordingsModal>
                      <CssBaseline />
                      <Component {...pageProps} />
                    </ChannelRecordingsModal>
                  </VideoModal>
                </ChantingBooksModal>
              </LoadingProvider>
            </SnackbarProvider>
          </UserProvider>
        </ThemeProvider>
      </ApolloProvider>
    </>
  );
};

MyApp.propTypes = {
  Component: PropTypes.elementType.isRequired,
  pageProps: PropTypes.object.isRequired,
};

export default MyApp;
