import MaterialLink from "@material-ui/core/Link";
import NextLink from "next/link";
import { createElement, forwardRef } from "react";

// Since Next 13 `next/link` renders its own <a>, so it becomes the root element
// of the MUI component (a link, a button, ...) instead of wrapping it.
//
// MUI v4 validates its own `href` prop as a string, but we pass Next-style
// `{ pathname, query }` hrefs. So MUI is given the Next props under other names
// (`nextHref`, ...) and this adapter turns them back into a real <NextLink>.
export const NextLinkAdapter = forwardRef(
  ({ nextHref, as, prefetch, replace, scroll, shallow, ...props }, ref) => (
    <NextLink
      {...props}
      as={as}
      href={nextHref}
      prefetch={prefetch}
      ref={ref}
      replace={replace}
      scroll={scroll}
      shallow={shallow}
    />
  )
);

NextLinkAdapter.displayName = "NextLinkAdapter";

// MUI v4's ButtonBase gives every non-"a" root `role="button"`. The root here is
// a real link, so `role` is passed on explicitly: undefined (which overrides
// ButtonBase's own) unless the caller set one, e.g. MenuItem's "menuitem".
export const nextLinkProps = ({ as, href, role, ...props }) => ({
  ...props,
  as,
  component: NextLinkAdapter,
  nextHref: href,
  role,
});

export const Link = forwardRef(({ component = MaterialLink, ...props }, ref) =>
  createElement(component, { ...nextLinkProps(props), ref })
);

Link.displayName = "Link";

export default Link;
