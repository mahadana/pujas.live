import { useEffect, useState } from "react";
import ReactPlayer from "react-player";

// react-player 2.16 renders nothing on the server but a <Suspense> in the
// browser, which React 18 reports as a hydration mismatch (and then throws away
// the server HTML for the whole page). The player has no server output anyway,
// so render it only after mounting.
const ClientReactPlayer = (props) => {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? <ReactPlayer {...props} /> : null;
};

export default ClientReactPlayer;
