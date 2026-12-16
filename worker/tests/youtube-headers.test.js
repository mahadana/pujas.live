import fetch from "cross-fetch";

import YouTube from "@/youtube";

jest.mock("cross-fetch", () => jest.fn());

const CHANNEL_ID = "UCFAuQ5fmYYVv5_Dim0EQpVA";
const LIVE_URL = `https://www.youtube.com/channel/${CHANNEL_ID}/live`;
const CANONICAL_PAGE =
  '<html><head><link rel="canonical" href="https://www.youtube.com/watch?v=abc123"></head></html>';

const okResponse = (text) => ({ ok: true, text: async () => text });

const pageHeaders = () => ({
  headers: expect.objectContaining({
    "Accept-Language": expect.any(String),
    "User-Agent": expect.stringContaining("Mozilla"),
  }),
});

beforeEach(() => {
  fetch.mockReset();
  fetch.mockResolvedValue(okResponse(CANONICAL_PAGE));
});

describe("request headers", () => {
  test("the channel live page request sends browser headers", async () => {
    const yt = new YouTube();
    expect(await yt.getLatestVideoIdFromChannelId(CHANNEL_ID)).toBe("abc123");
    expect(fetch).toHaveBeenCalledWith(LIVE_URL, pageHeaders());
  });

  test("the headers also reach fetch through the cached path", async () => {
    const cache = { get: async () => null, setex: jest.fn(), quit: jest.fn() };
    const yt = new YouTube({ cache });
    expect(await yt.getLatestVideoIdFromChannelId(CHANNEL_ID)).toBe("abc123");
    expect(fetch).toHaveBeenCalledWith(LIVE_URL, pageHeaders());
    expect(cache.setex).toHaveBeenCalled();
  });

  test("the YouTube API request sends no extra headers", async () => {
    fetch.mockResolvedValue(okResponse(JSON.stringify({ items: [] })));
    const yt = new YouTube({ apiKey: "test-key" });
    await yt.getVideoDataFromVideoIds(["abc123"]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toMatch(/^https:\/\/www\.googleapis\.com\/youtube\/v3\/videos/);
    expect(options).toBeUndefined();
  });
});

describe("getChannelIdFromUrl cache", () => {
  test("a cached failed lookup returns false, not the string", async () => {
    const cache = {
      get: async () => "false",
      setex: jest.fn(),
      quit: jest.fn(),
    };
    const yt = new YouTube({ cache });
    expect(await yt.getChannelIdFromUrl("https://youtube.com/c/nobody")).toBe(
      false
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  test("a cached channel ID is returned as is", async () => {
    const cache = {
      get: async () => "UCFAuQ5fmYYVv5_Dim0EQpVA",
      setex: jest.fn(),
      quit: jest.fn(),
    };
    const yt = new YouTube({ cache });
    expect(
      await yt.getChannelIdFromUrl("https://youtube.com/c/abhayagiri")
    ).toBe("UCFAuQ5fmYYVv5_Dim0EQpVA");
    expect(fetch).not.toHaveBeenCalled();
  });
});
