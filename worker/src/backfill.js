// One-off backfill of recent finished YouTube livestreams as recordings, for
// when the automation missed a period (for example the Oct 2025 - Dec 2026
// outage). Dry run by default. See "Backfilling recordings" in worker/README.md.
//
//   node build/backfill.js [--days 28] [--per-channel 10] [--apply]
import _ from "lodash";

import { makeRecordingValuesFromData } from "@/automate";
import db from "@/db";
import logger, { cleanMessage } from "@/logger";
import YouTube from "@/youtube";
import { dayjs } from "shared/time";
import { getYouTubeVideoUrlFromVideoId } from "shared/youtube";

const DEFAULT_DAYS = 28;
const DEFAULT_PER_CHANNEL = 10;
// Uploads are listed by when they were added to the channel, which can be a
// little after the stream started, so look slightly further back.
const UPLOAD_SLACK_DAYS = 2;

// Output goes to the terminal, since this is run by hand. Only the summary is
// also written to the worker log (errors are kept out of it so a one-off run
// doesn't trigger the daily worker error email).
const out = {
  info: (m) => console.log(cleanMessage(m)),
  warn: (m) => console.warn(cleanMessage(m)),
  error: (m) => console.error(cleanMessage(m)),
};

const chunk50 = (ids) => _.chunk(ids, 50);

export const backfillChannel = async (
  knex,
  yt,
  channel,
  { days = DEFAULT_DAYS, perChannel = DEFAULT_PER_CHANNEL, apply = false, now }
) => {
  const result = { created: 0, wouldCreate: 0, skippedExisting: 0 };
  const ytChannelId = await yt.getChannelIdFromUrl(channel.channelUrl);
  if (!ytChannelId) {
    out.warn(`  no YouTube channel ID, skipping`);
    return result;
  }
  const cutoff = dayjs(now).subtract(days, "day");
  const uploads = await yt.getUploadsFromChannelId(ytChannelId, {
    since: cutoff.subtract(UPLOAD_SLACK_DAYS, "day").toDate(),
  });
  const datas = {};
  for (const ids of chunk50(uploads.map((u) => u.videoId))) {
    Object.assign(datas, await yt.getVideoDataFromVideoIds(ids));
  }

  // Finished livestreams that started inside the window, newest first.
  const candidates = _.orderBy(
    Object.values(datas).filter((data) => {
      const details = data.liveStreamingDetails;
      return (
        details?.actualStartTime &&
        details?.actualEndTime &&
        data.snippet?.liveBroadcastContent === "none" &&
        dayjs(details.actualStartTime).isAfter(cutoff)
      );
    }),
    [(data) => data.liveStreamingDetails.actualStartTime],
    ["desc"]
  ).slice(0, perChannel);

  for (const data of candidates) {
    const videoId = data.id;
    const existing = await knex
      .select("id")
      .from("recordings")
      .whereRaw('strpos("recordingUrl", ?) > 0', [videoId])
      .first();
    if (existing) {
      out.info(`  ${videoId} already has recording id = ${existing.id}`);
      result.skippedExisting++;
      continue;
    }
    const values = makeRecordingValuesFromData(data);
    const startAt = data.liveStreamingDetails.actualStartTime;
    if (apply !== true) {
      out.info(`  would create ${videoId} ${startAt} ${values.title}`);
      result.wouldCreate++;
      continue;
    }
    const created = new Date();
    // knex 1+ returns rows ([{ id }]) from returning(), not bare ids.
    const [{ id: recordingId }] = await knex
      .insert({
        ...values,
        recordingUrl: getYouTubeVideoUrlFromVideoId(videoId),
        channel: channel.id,
        created_at: created,
      })
      .into("recordings")
      .returning("id");
    out.info(
      `  created recording id = ${recordingId} ${videoId} ${values.title}`
    );
    result.created++;
  }
  return result;
};

export const backfillRecordings = async (knex, options = {}) => {
  const opts = { now: new Date(), ...options };
  out.info(
    `Backfill (${opts.apply === true ? "APPLY" : "dry run"}): last ` +
      `${opts.days ?? DEFAULT_DAYS} days, up to ` +
      `${opts.perChannel ?? DEFAULT_PER_CHANNEL} per channel`
  );
  const channels = await knex
    .select("*")
    .from("channels")
    .where("automate", "youtube")
    .whereNotNull("channelUrl")
    .orderBy("id");
  const yt = new YouTube();
  const total = { created: 0, wouldCreate: 0, skippedExisting: 0 };
  try {
    for (const channel of channels) {
      out.info(`channel id = ${channel.id}, title = ${channel.title}`);
      try {
        const result = await backfillChannel(knex, yt, channel, opts);
        for (const key of Object.keys(total)) {
          total[key] += result[key];
        }
      } catch (error) {
        out.error(`  got error: ${error.message}`);
      }
    }
  } finally {
    await yt.destroy();
  }
  logger.info(
    `Backfill done: ${
      opts.apply === true ? "applied" : "dry run"
    } ${JSON.stringify(total)}`
  );
  out.info(`Done: ${JSON.stringify(total)}`);
  return total;
};

export const parseArgs = (argv) => {
  const options = { apply: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--apply") options.apply = true;
    else if (argv[i] === "--days") options.days = Number(argv[++i]);
    else if (argv[i] === "--per-channel")
      options.perChannel = Number(argv[++i]);
    else throw new Error(`Unknown argument ${argv[i]}`);
  }
  for (const key of ["days", "perChannel"]) {
    if (key in options && !(options[key] > 0)) {
      throw new Error(`Invalid value for ${key}`);
    }
  }
  return options;
};

if (require.main === module) {
  (async () => {
    if (!process.env.YOUTUBE_API_KEY) {
      console.warn("YOUTUBE_API_KEY not defined");
      return;
    }
    const knex = db.init();
    try {
      await backfillRecordings(knex, parseArgs(process.argv.slice(2)));
    } finally {
      await knex.destroy();
    }
  })().catch((error) => {
    console.error(cleanMessage(error.stack || error));
    process.exitCode = 1;
  });
}
