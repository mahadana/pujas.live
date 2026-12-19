/**
 * @jest-environment node
 */
import { renderToStaticMarkup } from "react-dom/server";

import MenuItem from "@material-ui/core/MenuItem";

import ButtonLink from "@/components/ButtonLink";
import CloseButtonLink from "@/components/CloseButtonLink";
import Link from "@/components/Link";

describe("Link", () => {
  test("renders a real link", () => {
    const html = renderToStaticMarkup(<Link href="/about">About</Link>);
    expect(html).toMatch(/^<a [^>]*href="\/about"[^>]*>About<\/a>$/);
    expect(html).not.toMatch(/role=/);
  });

  test("shows `as` in the address, not the Next-style href object", () => {
    const html = renderToStaticMarkup(
      <Link
        as="/channel/5/foo/recordings"
        href={{ pathname: "/", query: { channelRecordingsModalChannelId: 5 } }}
      >
        Foo
      </Link>
    );
    expect(html).toContain('href="/channel/5/foo/recordings"');
  });

  test("a button link is an <a> and not role=button", () => {
    const html = renderToStaticMarkup(<ButtonLink href="/x">Go</ButtonLink>);
    expect(html).toMatch(/^<a [^>]*href="\/x"/);
    expect(html).toContain("MuiButton-root");
    expect(html).not.toMatch(/role=/);
  });

  test("a MenuItem link keeps role=menuitem", () => {
    const html = renderToStaticMarkup(
      <MenuItem component={Link} href="/x">
        Go
      </MenuItem>
    );
    expect(html).toMatch(/^<a [^>]*href="\/x"/);
    expect(html).toContain('role="menuitem"');
  });

  test("an external link keeps its url", () => {
    const html = renderToStaticMarkup(
      <Link href="https://example.com/a?b=1">Ext</Link>
    );
    expect(html).toContain('href="https://example.com/a?b=1"');
  });
});

describe("CloseButtonLink", () => {
  test("renders a real link", () => {
    const html = renderToStaticMarkup(
      <CloseButtonLink as="/" href={{ pathname: "/", query: {} }} />
    );
    expect(html).toMatch(/^<a [^>]*href="\/"/);
    expect(html).not.toMatch(/role=/);
  });
});
