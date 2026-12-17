import _ from "lodash";

import db from "@/db";
import logger from "@/logger";
import YouTube from "@/youtube";
import { dayjs } from "shared/time";
import {
  getYouTubeVideoIdFromUrl,
  getYouTubeVideoUrlFromVideoId,
} from "shared/youtube";

const getChannels = async (knex) => {
  logger.info(`Pass 1: get channels`);
  const channels = await knex
    .select("channels.*", "recordings.id AS rid")
    .from("channels")
    .leftJoin("recordings", "recordings.id", "channels.activeStream")
    .where("channels.automate", "youtube")
    .whereNotNull("channels.channelUrl")
    .orderBy("channels.id");
  const recordingIds = [];
  const channelMap = {};
  for (const channel of channels) {
    channelMap[channel.rid] = channel;
    recordingIds.push(channel.rid);
    delete channel.rid;
  }
  const recordings = await knex
    .select("*")
    .from("recordings")
    .whereIn("id", recordingIds);
  for (const recording of recordings) {
    const channel = channels[recording.id];
    if (channel) {
      channel.activeStream = recording;
    }
  }
  return channels;
};

// Finding a channel's current or upcoming stream means downloading a large
// YouTube page (about 320 KB compressed), so each channel's answer is
// remembered in memory for a few minutes instead of being looked up on every
// run. Whether a known stream is live right now still comes from the YouTube
// API on every run. See "Polling and bandwidth" in worker/README.md.
const DEFAULT_LIVE_LOOKUP_CACHE_SECONDS = 5 * 60;
const liveLookupCache = new Map(); // YouTube channel ID -> { videoId, at }

const getLiveLookupCacheMs = () => {
  const seconds = parseFloat(process.env.LIVE_LOOKUP_CACHE_SECONDS);
  return (
    (Number.isFinite(seconds) && seconds >= 0
      ? seconds
      : DEFAULT_LIVE_LOOKUP_CACHE_SECONDS) * 1000
  );
};

export const resetLiveLookupCache = () => liveLookupCache.clear();

// Errors are not cached, so a failed lookup is retried on the next run.
const getLatestVideoId = async (yt, ytChannelId) => {
  const cached = liveLookupCache.get(ytChannelId);
  if (cached && Date.now() - cached.at < getLiveLookupCacheMs()) {
    return cached.videoId;
  }
  const videoId = await yt.getLatestVideoIdFromChannelId(ytChannelId);
  liveLookupCache.set(ytChannelId, { videoId, at: Date.now() });
  return videoId;
};

export const getVideoIdsFromChannels = async (channels) => {
  logger.info(`Pass 2: get YouTube video ids from channels`);
  const videoIds = [];
  const yt = new YouTube();
  const cyt = new YouTube({ cache: true, cacheTimeout: 60 * 60 * 24 });
  try {
    for (const channel of channels) {
      logger.info(`  channel id = ${channel.id}, title = ${channel.title}`);
      channel.videoId = false;
      // Set when we could not tell whether the channel is live, so its
      // current activeStream must be left alone instead of cleared.
      channel.videoIdUnknown = false;
      try {
        const ytChannelId = await cyt.getChannelIdFromUrl(channel.channelUrl);
        logger.info(`    ytChannelId = ${ytChannelId}`);
        if (!ytChannelId) {
          logger.warn(`    aborting (no ytChannelId)...`);
          channel.videoIdUnknown = true;
          continue;
        }
        const videoId = await getLatestVideoId(yt, ytChannelId);
        logger.info(`    videoId = ${videoId}`);
        if (videoId) {
          channel.videoId = videoId;
          videoIds.push(videoId);
        }
      } catch (error) {
        logger.error(`    got error: ${error.message}`);
        channel.videoIdUnknown = true;
      }
    }
  } finally {
    await cyt.destroy();
  }
  return _.uniq(videoIds);
};

// Returns an object of video data keyed by video ID (empty if no channel is
// live), or false if the data could not be fetched.
export const getYouTubeDatas = async (videoIds) => {
  logger.info(`Pass 3: get latest YouTube data for channels`);
  if (!videoIds || videoIds.length === 0) {
    logger.info(`  no live or upcoming videos`);
    return {};
  }
  const yt = new YouTube();
  let datas;
  try {
    // TODO, there is a limit of 50 videos per request
    datas = await yt.getVideoDataFromVideoIds(videoIds);
  } catch (error) {
    logger.error(`  got error: ${error.message}`);
    datas = false;
  }
  if (datas) {
    logger.info(`  ${Object.keys(datas).length} data entries`);
  } else {
    logger.warn("  aborting (no data)...");
  }
  return datas;
};

export const updateChannels = async (knex, channels, datas) => {
  logger.info(`Pass 4: update channels with latest data`);
  for (const channel of channels) {
    const videoId = channel.videoId;
    logger.info(
      `  channel id = ${channel.id}, ` +
        `videoId = ${channel.videoId}, title = ${channel.title}`
    );
    if (channel.videoIdUnknown) {
      logger.warn(`    live status unknown, leaving as is...`);
      continue;
    }
    if (videoId) {
      const data = datas[videoId];
      if (data) {
        await updateChannelWithData(knex, channel, data);
      } else {
        logger.warn(`    unexpectedly data not found, aborting...`);
      }
    } else {
      await updateChannelWithoutData(knex, channel);
    }
  }
};

export const makeRecordingValuesFromData = (data) => {
  const startAt =
    data.liveStreamingDetails?.actualStartTime ||
    data.liveStreamingDetails?.scheduledStartTime ||
    null;
  const endAt =
    data.liveStreamingDetails?.actualEndTime ||
    data.liveStreamingDetails?.scheduledEndTime ||
    null;
  const now = new Date();
  return {
    title: data.snippet?.title,
    description: data.snippet?.description,
    automate: "youtube",
    embed: !!data.status?.embeddable,
    live:
      data.snippet?.liveBroadcastContent &&
      data.snippet.liveBroadcastContent !== "none",
    startAt,
    endAt,
    duration:
      startAt && endAt ? dayjs(endAt).diff(dayjs(startAt), "minute") : null,
    extra: data.snippet?.thumbnails
      ? {
          image: { provider: "youtube", thumbnails: data.snippet.thumbnails },
        }
      : null,
    published_at: now,
    updated_at: now,
  };
};

const updateChannelWithData = async (knex, channel, data) => {
  let recordingId, action;
  const now = new Date();
  const values = makeRecordingValuesFromData(data);
  const recordingUrl = getYouTubeVideoUrlFromVideoId(channel.videoId);
  try {
    const existing = (
      await knex
        .select("*")
        .from("recordings")
        .where("recordingUrl", recordingUrl)
    )?.[0];
    if (existing) {
      if (existing.automate != "youtube") {
        logger.info(
          `    skipping existing recording id = ${existing.id}` +
            `, automate = ${existing.automate}`
        );
        return;
      }
      recordingId = existing.id;
      await knex("recordings")
        .update(values)
        .where("recordingUrl", recordingUrl);
      action = "updated";
    } else {
      // knex 1+ returns rows ([{ id }]) from returning(), not bare ids.
      const [inserted] = await knex
        .insert({
          ...values,
          recordingUrl,
          channel: channel.id,
          created_at: now,
        })
        .into("recordings")
        .returning("id");
      recordingId = inserted.id;
      action = "created";
    }
    logger.info(
      `    ${action} recording id = ${recordingId}, title = ${values.title}`
    );
    await knex("channels")
      .update({ activeStream: recordingId })
      .where("id", channel.id);
  } catch (error) {
    logger.error(`    error during update: ${error}`);
  }
};

const updateChannelWithoutData = async (knex, channel) => {
  if (channel.activeStream) {
    await knex("channels")
      .update({ activeStream: null })
      .where("id", channel.id);
    logger.info(`    removed activeStream from channel id = ${channel.id}`);
  } else {
    logger.info(`    nothing to do...`);
  }
};

const getInactiveYouTubeRecordings = async (knex) => {
  const dbRecordings = await knex
    .select("recordings.id", "recordings.recordingUrl")
    .from("recordings")
    .leftJoin("channels", "channels.activeStream", "recordings.id")
    .where("recordings.automate", "=", "youtube")
    .where(function () {
      this.where("channels.automate", "!=", "youtube").orWhereNull(
        "channels.activeStream"
      );
    })
    .orderBy("recordings.updated_at", "asc")
    .orderBy("recordings.id", "desc")
    .limit(50); // TODO we currently limit these queries by 50 per YouTube limits
  let recordings = [];
  for (const recording of dbRecordings) {
    const videoId = getYouTubeVideoIdFromUrl(recording.recordingUrl);
    if (videoId) {
      recording.videoId = videoId;
      recordings.push(recording);
    }
  }
  return recordings;
};

const updateRecording = async (knex, recording, values) => {
  await knex("recordings").update(values).where("id", recording.id);
};

const unpublishRecording = async (knex, recording) => {
  await knex("recordings")
    .update({ published_at: null, updated_at: new Date() })
    .where("id", recording.id);
};

const updateInactiveYouTubeRecordings = async (knex) => {
  logger.info(`Pass 5: update inactive YouTube recordings`);

  logger.info(`  get inactive YouTube recordings`);
  let recordings;
  try {
    // TODO, there is a limit of 50 videos per request
    recordings = await getInactiveYouTubeRecordings(knex);
  } catch (error) {
    logger.error(`    got error: ${error.message}`);
    return;
  }
  if (recordings.length > 0) {
    logger.info(`    ${recordings.length} entries`);
  } else {
    logger.warn(`     aborting (no recordings)...`);
    return;
  }

  logger.info(`  get latest YouTube data for recordings`);
  const yt = new YouTube();
  const videoIds = _.uniq(recordings.map((r) => r.videoId));
  let datas;
  try {
    // TODO, there is a limit of 50 videos per request
    datas = await yt.getVideoDataFromVideoIds(videoIds);
  } catch (error) {
    logger.error(`    got error: ${error.message}`);
    return;
  }
  const datasLength = Object.keys(datas).length;
  if (datas && datasLength > 0) {
    logger.info(`    ${datasLength} entries`);
  } else {
    logger.warn("     aborting (no data)...");
    return;
  }

  logger.info(`  update recordings`);
  for (const recording of recordings) {
    logger.info(`    id = ${recording.id}, videoId = ${recording.videoId}`);
    const data = datas[recording.videoId];
    try {
      if (data) {
        const values = makeRecordingValuesFromData(data);
        await updateRecording(knex, recording, values);
      } else {
        logger.info(`      no data (private?), unpublishing`);
        await unpublishRecording(knex, recording);
      }
    } catch (error) {
      logger.error(`      got error: ${error.message}`);
    }
  }
};

export const processAutomations = async () => {
  try {
    const knex = db.init();
    try {
      logger.info();
      const channels = await getChannels(knex);
      logger.info();
      const videoIds = await getVideoIdsFromChannels(channels);
      logger.info();
      const datas = await getYouTubeDatas(videoIds);
      if (datas) {
        logger.info();
        await updateChannels(knex, channels, datas);
      }
      logger.info();
      await updateInactiveYouTubeRecordings(knex);
      logger.info();
    } finally {
      await knex.destroy();
    }
  } catch (error) {
    logger.error(`Uncaught exception in processAutomations: ${error.message}`);
    console.error(error);
  }
};

if (require.main === module) {
  if (process.env.YOUTUBE_API_KEY) {
    processAutomations().catch(console.error);
  } else {
    console.warn("YOUTUBE_API_KEY not defined in worker/.env");
  }
}
