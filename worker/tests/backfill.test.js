import { backfillChannel, backfillRecordings, parseArgs } from "@/backfill";
import { makeRecordingValuesFromData } from "@/automate";

const NOW = new Date("2026-12-16T12:00:00Z");
const day = (n) => new Date(NOW.getTime() - n * 86400000).toISOString();

const stream = (id, startDaysAgo, extra = {}) => ({
  id,
  snippet: { title: `Stream ${id}`, liveBroadcastContent: "none" },
  status: { embeddable: true },
  liveStreamingDetails: {
    actualStartTime: day(startDaysAgo),
    actualEndTime: day(startDaysAgo - 0.05),
  },
  ...extra,
});

const mockYt = {
  destroy: jest.fn(),
  getChannelIdFromUrl: jest.fn(),
  getUploadsFromChannelId: jest.fn(),
  getVideoDataFromVideoIds: jest.fn(),
};

jest.mock("@/youtube", () => jest.fn().mockImplementation(() => mockYt));
jest.mock("@/logger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
  cleanMessage: (m) => String(m),
}));
jest.mock("@/db", () => ({ __esModule: true, default: { init: jest.fn() } }));

// Fake chainable knex: `existingIds` are video IDs that already have a recording.
const makeKnex = (existingIds = [], channels = []) => {
  const inserted = [];
  const knex = jest.fn();
  knex.inserted = inserted;
  knex.select = () => {
    const q = {
      _video: null,
      from(table) {
        q.table = table;
        return q;
      },
      whereRaw(sql, [videoId]) {
        q._video = videoId;
        return q;
      },
      where: () => q,
      whereNotNull: () => q,
      orderBy: () => Promise.resolve(channels),
      first: async () =>
        existingIds.includes(q._video) ? { id: 99 } : undefined,
    };
    return q;
  };
  knex.insert = (row) => ({
    into: () => ({
      returning: async () => {
        inserted.push(row);
        return [{ id: 1000 + inserted.length }];
      },
    }),
  });
  return knex;
};

const options = { days: 28, perChannel: 10, apply: true, now: NOW };
const channel = { id: 5, title: "Test", channelUrl: "u" };

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  mockYt.getChannelIdFromUrl.mockResolvedValue("UCFAuQ5fmYYVv5_Dim0EQpVA");
});

afterEach(() => jest.restoreAllMocks());

const withVideos = (videos) => {
  mockYt.getUploadsFromChannelId.mockResolvedValue(
    videos.map((v) => ({ videoId: v.id }))
  );
  mockYt.getVideoDataFromVideoIds.mockResolvedValue(
    Object.fromEntries(videos.map((v) => [v.id, v]))
  );
};

describe("backfillChannel", () => {
  test("creates finished livestreams from the window with worker values", async () => {
    const videos = [
      stream("recent", 3),
      stream("old", 40),
      { ...stream("upload", 5), liveStreamingDetails: undefined },
      stream("upcoming", 1, {
        snippet: { title: "x", liveBroadcastContent: "upcoming" },
      }),
      {
        ...stream("liveNow", 0.1),
        snippet: { title: "x", liveBroadcastContent: "live" },
        liveStreamingDetails: { actualStartTime: day(0.1) },
      },
    ];
    withVideos(videos);
    const knex = makeKnex();
    const result = await backfillChannel(knex, mockYt, channel, options);
    expect(result).toEqual({ created: 1, wouldCreate: 0, skippedExisting: 0 });
    expect(knex.inserted).toHaveLength(1);
    const row = knex.inserted[0];
    expect(row.recordingUrl).toBe("https://youtu.be/recent");
    expect(row.channel).toBe(5);
    expect(row.live).toBe(false);
    const expected = makeRecordingValuesFromData(videos[0]);
    expect(row.title).toBe(expected.title);
    expect(row.startAt).toBe(expected.startAt);
    expect(row.endAt).toBe(expected.endAt);
    expect(row.automate).toBe("youtube");
  });

  test("dry run inserts nothing", async () => {
    withVideos([stream("a", 2), stream("b", 3)]);
    const knex = makeKnex();
    const result = await backfillChannel(knex, mockYt, channel, {
      ...options,
      apply: false,
    });
    expect(result).toEqual({ created: 0, wouldCreate: 2, skippedExisting: 0 });
    expect(knex.inserted).toHaveLength(0);
  });

  test("skips videos that already have a recording", async () => {
    withVideos([stream("a", 2), stream("b", 3)]);
    const knex = makeKnex(["a"]);
    const result = await backfillChannel(knex, mockYt, channel, options);
    expect(result).toEqual({ created: 1, wouldCreate: 0, skippedExisting: 1 });
    expect(knex.inserted.map((r) => r.recordingUrl)).toEqual([
      "https://youtu.be/b",
    ]);
  });

  test("keeps only the newest per-channel streams", async () => {
    withVideos([stream("a", 5), stream("b", 2), stream("c", 9)]);
    const knex = makeKnex();
    await backfillChannel(knex, mockYt, channel, { ...options, perChannel: 2 });
    expect(knex.inserted.map((r) => r.recordingUrl)).toEqual([
      "https://youtu.be/b",
      "https://youtu.be/a",
    ]);
  });

  test("fetches video details in chunks of 50", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `v${i}`);
    mockYt.getUploadsFromChannelId.mockResolvedValue(
      ids.map((videoId) => ({ videoId }))
    );
    mockYt.getVideoDataFromVideoIds.mockResolvedValue({});
    await backfillChannel(makeKnex(), mockYt, channel, options);
    expect(
      mockYt.getVideoDataFromVideoIds.mock.calls.map((c) => c[0].length)
    ).toEqual([50, 50, 20]);
  });

  test("a channel with no YouTube channel ID is skipped", async () => {
    mockYt.getChannelIdFromUrl.mockResolvedValue(false);
    const result = await backfillChannel(makeKnex(), mockYt, channel, options);
    expect(result.created).toBe(0);
    expect(mockYt.getUploadsFromChannelId).not.toHaveBeenCalled();
  });
});

describe("backfillRecordings", () => {
  test("one channel failing does not stop the others", async () => {
    const channels = [
      { id: 1, title: "bad", channelUrl: "u1" },
      { id: 2, title: "good", channelUrl: "u2" },
    ];
    mockYt.getChannelIdFromUrl.mockResolvedValue("UCFAuQ5fmYYVv5_Dim0EQpVA");
    mockYt.getUploadsFromChannelId
      .mockRejectedValueOnce(new Error("quota"))
      .mockResolvedValueOnce([{ videoId: "a" }]);
    mockYt.getVideoDataFromVideoIds.mockResolvedValue({ a: stream("a", 2) });
    const knex = makeKnex([], channels);
    const total = await backfillRecordings(knex, { apply: true, now: NOW });
    expect(total.created).toBe(1);
    expect(knex.inserted[0].channel).toBe(2);
    expect(mockYt.destroy).toHaveBeenCalled();
  });
});

describe("write gating", () => {
  test.each([undefined, false, "false", 1, "true"])(
    "apply = %p does not write",
    async (apply) => {
      withVideos([stream("a", 2)]);
      const knex = makeKnex();
      await backfillChannel(knex, mockYt, channel, { ...options, apply });
      expect(knex.inserted).toHaveLength(0);
    }
  );

  test("backfillRecordings without apply does not write", async () => {
    mockYt.getUploadsFromChannelId.mockResolvedValue([{ videoId: "a" }]);
    mockYt.getVideoDataFromVideoIds.mockResolvedValue({ a: stream("a", 2) });
    const knex = makeKnex([], [{ id: 2, title: "t", channelUrl: "u" }]);
    const total = await backfillRecordings(knex, { now: NOW });
    expect(total.wouldCreate).toBe(1);
    expect(knex.inserted).toHaveLength(0);
  });
});

describe("parseArgs", () => {
  test("defaults to a dry run", () => {
    expect(parseArgs([])).toEqual({ apply: false });
  });
  test("parses options", () => {
    expect(
      parseArgs(["--apply", "--days", "14", "--per-channel", "5"])
    ).toEqual({ apply: true, days: 14, perChannel: 5 });
  });
  test("rejects unknown and invalid arguments", () => {
    expect(() => parseArgs(["--aply"])).toThrow();
    expect(() => parseArgs(["--days", "abc"])).toThrow();
    for (const args of [
      ["--apply=false"],
      ["--dry-run"],
      ["--days"],
      ["--days", "--apply"],
      ["--days", "0"],
      ["--days", "-3"],
      ["--per-channel"],
    ]) {
      expect(() => parseArgs(args)).toThrow();
    }
  });
});

describe("YouTube.getUploadsFromChannelId", () => {
  const RealYouTube = jest.requireActual("@/youtube");
  const CHANNEL_ID = "UCFAuQ5fmYYVv5_Dim0EQpVA";
  const page = (items, nextPageToken) =>
    JSON.stringify({ items, nextPageToken });
  const item = (videoId, daysAgo) => ({
    contentDetails: { videoId, videoPublishedAt: day(daysAgo) },
  });

  test("follows pages and stops at the cutoff", async () => {
    const yt = new RealYouTube({ apiKey: "k" });
    const urls = [];
    const pages = [
      page([item("a", 1), item("b", 2)], "T2"),
      page([item("c", 5), item("d", 30), item("e", 31)], "T3"),
    ];
    yt._getTextFromUrl = jest.fn(async (url) => {
      urls.push(url);
      return pages.shift();
    });
    const uploads = await yt.getUploadsFromChannelId(CHANNEL_ID, {
      since: new Date(day(10)),
    });
    expect(uploads.map((u) => u.videoId)).toEqual(["a", "b", "c"]);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("playlistId=UUFAuQ5fmYYVv5_Dim0EQpVA");
    expect(urls[1]).toContain("pageToken=T2");
  });

  test("stops after maxPages", async () => {
    const yt = new RealYouTube({ apiKey: "k" });
    yt._getTextFromUrl = jest.fn(async () => page([item("a", 1)], "more"));
    await yt.getUploadsFromChannelId(CHANNEL_ID, { maxPages: 3 });
    expect(yt._getTextFromUrl).toHaveBeenCalledTimes(3);
  });

  test("non-channel IDs make no request", async () => {
    const yt = new RealYouTube({ apiKey: "k" });
    yt._getTextFromUrl = jest.fn();
    expect(await yt.getUploadsFromChannelId("bubble")).toEqual([]);
    expect(yt._getTextFromUrl).not.toHaveBeenCalled();
  });
});
