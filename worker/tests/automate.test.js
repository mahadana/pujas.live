import db from "@/db";
import {
  getVideoIdsFromChannels,
  getYouTubeDatas,
  processAutomations,
  resetLiveLookupCache,
  updateChannels,
} from "@/automate";

const mockYt = {
  destroy: jest.fn(),
  getChannelIdFromUrl: jest.fn(),
  getLatestVideoIdFromChannelId: jest.fn(),
  getVideoDataFromVideoIds: jest.fn(),
};

jest.mock("@/youtube", () => jest.fn().mockImplementation(() => mockYt));
jest.mock("@/db", () => ({ __esModule: true, default: { init: jest.fn() } }));
jest.mock("@/logger", () => ({
  error: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  resetLiveLookupCache();
  delete process.env.LIVE_LOOKUP_CACHE_SECONDS;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("getYouTubeDatas", () => {
  test("no video IDs is an empty result, not a failure", async () => {
    expect(await getYouTubeDatas([])).toEqual({});
    expect(mockYt.getVideoDataFromVideoIds).not.toHaveBeenCalled();
  });

  test("API data is returned", async () => {
    const datas = { abc: { id: "abc" } };
    mockYt.getVideoDataFromVideoIds.mockResolvedValue(datas);
    expect(await getYouTubeDatas(["abc"])).toBe(datas);
  });

  test("API error is a failure", async () => {
    mockYt.getVideoDataFromVideoIds.mockRejectedValue(new Error("quota"));
    expect(await getYouTubeDatas(["abc"])).toBe(false);
  });
});

describe("getVideoIdsFromChannels", () => {
  test("live, not live and unknown channels", async () => {
    const channels = [
      { id: 1, title: "live", channelUrl: "u1" },
      { id: 2, title: "not live", channelUrl: "u2" },
      { id: 3, title: "lookup fails", channelUrl: "u3" },
      { id: 4, title: "no channel id", channelUrl: "u4" },
    ];
    mockYt.getChannelIdFromUrl.mockImplementation(async (url) =>
      url === "u4" ? false : `UC-${url}`
    );
    mockYt.getLatestVideoIdFromChannelId.mockImplementation(async (id) => {
      if (id === "UC-u1") return "video1";
      if (id === "UC-u3") throw new Error("No canonical link found");
      return false;
    });

    expect(await getVideoIdsFromChannels(channels)).toEqual(["video1"]);

    expect(channels.map((c) => [c.id, c.videoId, c.videoIdUnknown])).toEqual([
      [1, "video1", false],
      [2, false, false],
      [3, false, true],
      [4, false, true],
    ]);
  });
});

describe("getVideoIdsFromChannels lookup cache", () => {
  const makeChannel = () => ({ id: 1, title: "one", channelUrl: "u1" });

  beforeEach(() => {
    mockYt.getChannelIdFromUrl.mockResolvedValue("UC-u1");
  });

  test("reuses a recent answer, even 'no stream', until it expires", async () => {
    const now = jest.spyOn(Date, "now");
    mockYt.getLatestVideoIdFromChannelId.mockResolvedValue(false);

    now.mockReturnValue(1000000);
    await getVideoIdsFromChannels([makeChannel()]);
    now.mockReturnValue(1000000 + 299 * 1000); // within the 5 minute default
    await getVideoIdsFromChannels([makeChannel()]);
    expect(mockYt.getLatestVideoIdFromChannelId).toHaveBeenCalledTimes(1);

    mockYt.getLatestVideoIdFromChannelId.mockResolvedValue("video1");
    now.mockReturnValue(1000000 + 301 * 1000); // expired
    const channel = makeChannel();
    expect(await getVideoIdsFromChannels([channel])).toEqual(["video1"]);
    expect(mockYt.getLatestVideoIdFromChannelId).toHaveBeenCalledTimes(2);
    expect(channel.videoId).toBe("video1");
  });

  test("does not cache errors", async () => {
    mockYt.getLatestVideoIdFromChannelId
      .mockRejectedValueOnce(new Error("No canonical link found"))
      .mockResolvedValueOnce("video1");

    const first = makeChannel();
    await getVideoIdsFromChannels([first]);
    expect(first.videoIdUnknown).toBe(true);

    const second = makeChannel();
    await getVideoIdsFromChannels([second]);
    expect(second.videoIdUnknown).toBe(false);
    expect(second.videoId).toBe("video1");
    expect(mockYt.getLatestVideoIdFromChannelId).toHaveBeenCalledTimes(2);
  });

  test("LIVE_LOOKUP_CACHE_SECONDS=0 turns the cache off", async () => {
    process.env.LIVE_LOOKUP_CACHE_SECONDS = "0";
    mockYt.getLatestVideoIdFromChannelId.mockResolvedValue(false);
    await getVideoIdsFromChannels([makeChannel()]);
    await getVideoIdsFromChannels([makeChannel()]);
    expect(mockYt.getLatestVideoIdFromChannelId).toHaveBeenCalledTimes(2);
  });

  test("LIVE_LOOKUP_CACHE_SECONDS sets how long answers are kept", async () => {
    process.env.LIVE_LOOKUP_CACHE_SECONDS = "60";
    const now = jest.spyOn(Date, "now");
    mockYt.getLatestVideoIdFromChannelId.mockResolvedValue(false);

    now.mockReturnValue(1000000);
    await getVideoIdsFromChannels([makeChannel()]);
    now.mockReturnValue(1000000 + 61 * 1000);
    await getVideoIdsFromChannels([makeChannel()]);
    expect(mockYt.getLatestVideoIdFromChannelId).toHaveBeenCalledTimes(2);
  });
});

describe("updateChannels", () => {
  const makeKnex = () => {
    const updates = [];
    const knex = (table) => ({
      update: (values) => ({
        where: async (column, value) => {
          updates.push({ table, values, column, value });
        },
      }),
    });
    return { knex, updates };
  };

  test("clears a stale activeStream when nothing is live", async () => {
    const { knex, updates } = makeKnex();
    const channels = [
      { id: 1, title: "stale", videoId: false, activeStream: 2395 },
    ];
    await updateChannels(knex, channels, {});
    expect(updates).toEqual([
      {
        table: "channels",
        values: { activeStream: null },
        column: "id",
        value: 1,
      },
    ]);
  });

  test("leaves a channel with unknown live status alone", async () => {
    const { knex, updates } = makeKnex();
    const channels = [
      {
        id: 1,
        title: "unknown",
        videoId: false,
        videoIdUnknown: true,
        activeStream: 2395,
      },
    ];
    await updateChannels(knex, channels, {});
    expect(updates).toEqual([]);
  });

  test("does nothing for a channel that is not live and has no stream", async () => {
    const { knex, updates } = makeKnex();
    const channels = [
      { id: 1, title: "idle", videoId: false, activeStream: null },
    ];
    await updateChannels(knex, channels, {});
    expect(updates).toEqual([]);
  });
});

describe("processAutomations", () => {
  // A fake knex that returns the given channels for the channels query, no
  // recordings for any other query, and records channel updates.
  const makeKnex = (channels) => {
    const updates = [];
    let table;
    const chain = {
      select: () => chain,
      from: (name) => {
        table = name;
        return chain;
      },
      leftJoin: () => chain,
      where: () => chain,
      whereNotNull: () => chain,
      whereIn: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      then: (resolve, reject) =>
        Promise.resolve(table === "channels" ? channels : []).then(
          resolve,
          reject
        ),
    };
    const knex = (name) => ({
      update: (values) => ({
        where: async (column, value) => {
          updates.push({ table: name, values, column, value });
        },
      }),
    });
    Object.assign(knex, chain, { destroy: jest.fn() });
    return { knex, updates };
  };

  const makeChannel = () => ({
    id: 1,
    title: "Abhayagiri",
    channelUrl: "https://www.youtube.com/c/Abhayagiri",
    activeStream: 2395,
  });

  test("clears a stale activeStream when no channel is live", async () => {
    const { knex, updates } = makeKnex([makeChannel()]);
    db.init.mockReturnValue(knex);
    mockYt.getChannelIdFromUrl.mockResolvedValue("UCFAuQ5fmYYVv5_Dim0EQpVA");
    mockYt.getLatestVideoIdFromChannelId.mockResolvedValue(false);

    await processAutomations();

    expect(mockYt.getVideoDataFromVideoIds).not.toHaveBeenCalled();
    expect(updates).toEqual([
      {
        table: "channels",
        values: { activeStream: null },
        column: "id",
        value: 1,
      },
    ]);
  });

  test("does not clear anything when the YouTube API call fails", async () => {
    const { knex, updates } = makeKnex([makeChannel()]);
    db.init.mockReturnValue(knex);
    mockYt.getChannelIdFromUrl.mockResolvedValue("UCFAuQ5fmYYVv5_Dim0EQpVA");
    mockYt.getLatestVideoIdFromChannelId.mockResolvedValue("live-video");
    mockYt.getVideoDataFromVideoIds.mockRejectedValue(new Error("quota"));

    await processAutomations();

    expect(mockYt.getVideoDataFromVideoIds).toHaveBeenCalledWith([
      "live-video",
    ]);
    expect(updates).toEqual([]);
  });
});
