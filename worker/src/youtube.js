import * as cheerio from "cheerio";
import crypto from "crypto";
import fetch from "cross-fetch";

import Cache from "@/cache";

import { getYouTubeChannelLiveUrlFromChannelId } from "shared/youtube";

const DEFAULT_CACHE_PREFIX = "worker-cache";
const DEFAULT_CACHE_TIMEOUT = 60; // seconds

const CHANNEL_ID_REGEX = /^UC[-\w]{22}$/;

// A canonical link to a watch page means there is a live or upcoming stream.
const WATCH_CANONICAL_REGEX = /^(?:https?:)?\/\/(?:www\.)?youtube\.com\/watch\?(?:[^#]*&)?v=([-\w]+)/;
// A canonical link to the channel itself means there is no live or upcoming
// stream (YouTube serves the channel page instead).
const CHANNEL_CANONICAL_REGEX = /^(?:https?:)?\/\/(?:www\.)?youtube\.com\/(?:channel\/|c\/|user\/|@)/;

// Sent only on youtube.com HTML requests, never to the googleapis.com API.
const YOUTUBE_PAGE_HEADERS = {
  "Accept-Language": "en-US,en;q=0.9",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
};

class YouTube {
  constructor({
    apiKey = process.env.YOUTUBE_API_KEY,
    cache,
    cachePrefix = DEFAULT_CACHE_PREFIX,
    cacheTimeout = DEFAULT_CACHE_TIMEOUT,
  } = {}) {
    this.apiKey = apiKey;
    this.cache = cache === true ? new Cache() : cache;
    this.cachePrefix = cachePrefix;
    this.cacheTimeout = cacheTimeout;
  }

  async destroy() {
    if (this.cache) {
      await this.cache.quit();
    }
  }

  async getChannelIdFromUrl(url) {
    const regex = /^\s*(?:(?:https?):\/\/)?(?:(?:www|m)\.)?youtube\.com\/(c\/|channel\/|u\/|user\/)?([a-zA-Z0-9\-_]+)(?:[/?].+)??\s*$/;
    let channelId = false;
    const m = String(url).match(regex);
    if (!m) {
      return channelId;
    }
    const [, type, arg] = m;
    if (type === "channel/") {
      return arg;
    }
    let cacheKey;
    if (this.cache) {
      cacheKey = this._makeCacheKey("getChannelIdFromUrl:" + url);
      channelId = await this.cache.get(cacheKey);
      // A failed lookup is cached as the string "false"; return a real false.
      if (channelId === "false") {
        return false;
      }
      if (channelId) {
        return channelId;
      }
    }
    if (!channelId) {
      const s = type !== undefined ? type : "";
      const webUrl = `https://www.youtube.com/${s}${arg}`;
      const html = await this.getTextFromUrl(webUrl, {
        headers: YOUTUBE_PAGE_HEADERS,
      });
      const $ = cheerio.load(html);
      const nodes = $('meta[itemprop="channelId"]');
      channelId = nodes.first().attr("content") || false;
    }
    if (!channelId && this.apiKey) {
      const apiUrl =
        `https://www.googleapis.com/youtube/v3/channels` +
        `?part=id&forUsername=${arg}&key=${this.apiKey}`;
      const data = await this.getJsonFromUrl(apiUrl);
      channelId = data?.items?.[0]?.id || false;
    }
    if (this.cache) {
      await this.cache.setex(cacheKey, this.cacheTimeout, channelId);
    }
    return channelId;
  }

  async getJsonFromUrl(url) {
    return JSON.parse(await this.getTextFromUrl(url));
  }

  // Returns the video ID of the channel's current or upcoming live stream, or
  // false if the channel has none. Throws if the page can't be understood
  // (for example a consent page or a layout change) so callers can tell
  // "no stream" apart from "unknown".
  async getLatestVideoIdFromChannelId(channelId) {
    if (!CHANNEL_ID_REGEX.test(String(channelId))) {
      return false;
    }
    const url = getYouTubeChannelLiveUrlFromChannelId(channelId);
    const html = await this.getTextFromUrl(url, {
      headers: YOUTUBE_PAGE_HEADERS,
    });
    const $ = cheerio.load(html);
    const canonical = $('link[rel="canonical"]').first().attr("href");
    if (!canonical) {
      throw new Error(`No canonical link found at ${url}`);
    }
    const watchMatch = canonical.match(WATCH_CANONICAL_REGEX);
    if (watchMatch) {
      return watchMatch[1];
    }
    if (CHANNEL_CANONICAL_REGEX.test(canonical)) {
      return false;
    }
    throw new Error(`Unexpected canonical link ${canonical} at ${url}`);
  }

  async getTextFromUrl(url, options) {
    if (this.cache) {
      return await this._getCachedTextFromUrl(url, options);
    } else {
      return await this._getTextFromUrl(url, options);
    }
  }

  async getVideoDataFromVideoIds(ids) {
    if (!this.apiKey || !ids || ids.length === 0) {
      return false;
    }
    if (!Array.isArray(ids)) {
      ids = [ids];
    }
    const url =
      `https://www.googleapis.com/youtube/v3/videos` +
      `?part=liveStreamingDetails%2Csnippet%2Cstatus&` +
      ids.map((id) => `id=${id}`).join("&") +
      `&key=${this.apiKey}`;
    const data = await this.getJsonFromUrl(url);
    const result = {};
    data.items.forEach((item) => {
      result[item.id] = item;
    });
    return result;
  }

  // Returns recent uploads (newest first) from the channel's uploads playlist
  // as [{ videoId, publishedAt }], stopping once items are older than `since`
  // (a Date) or after `maxPages` pages of 50. Costs 1 API quota unit per page.
  async getUploadsFromChannelId(channelId, { since, maxPages = 4 } = {}) {
    if (!this.apiKey || !CHANNEL_ID_REGEX.test(String(channelId))) {
      return [];
    }
    const playlistId = "UU" + channelId.slice(2);
    const uploads = [];
    let pageToken = "";
    for (let page = 0; page < maxPages; page++) {
      const url =
        `https://www.googleapis.com/youtube/v3/playlistItems` +
        `?part=contentDetails&maxResults=50&playlistId=${playlistId}` +
        (pageToken ? `&pageToken=${pageToken}` : "") +
        `&key=${this.apiKey}`;
      const data = await this.getJsonFromUrl(url);
      let reachedSince = false;
      for (const item of data.items || []) {
        const publishedAt = item.contentDetails?.videoPublishedAt;
        if (since && publishedAt && new Date(publishedAt) < since) {
          reachedSince = true;
          break;
        }
        uploads.push({ videoId: item.contentDetails?.videoId, publishedAt });
      }
      pageToken = data.nextPageToken;
      if (reachedSince || !pageToken) {
        break;
      }
    }
    return uploads.filter((u) => u.videoId);
  }

  async _getCachedTextFromUrl(url, options) {
    const key = this._makeCacheKey(url);
    let data = await this.cache.get(key);
    if (data === null) {
      data = await this._getTextFromUrl(url, options);
      this.cache.setex(key, this.cacheTimeout, data);
    }
    return data;
  }

  async _getTextFromUrl(url, { headers } = {}) {
    const response = await fetch(url, headers ? { headers } : undefined);
    if (response.ok) {
      return await response.text();
    } else {
      throw new Error(`Could not fetch ${url}`);
    }
  }

  _makeCacheKey(url) {
    // We hash URLs because they can contain private keys
    const hash = crypto.createHash("sha1").update(url).digest("hex");
    return `${this.cachePrefix}-${hash}`;
  }
}

module.exports = YouTube;
