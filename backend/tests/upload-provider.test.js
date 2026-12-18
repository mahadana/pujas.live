const path = require("path");

const providerDir = path.join(
  __dirname,
  "..",
  "providers",
  "strapi-provider-upload-s3"
);
// The provider has its own node_modules (file: dependency).
const AWS = require(require.resolve("aws-sdk", { paths: [providerDir] }));
const provider = require(providerDir);
const { detectImage } = require(path.join(providerDir, "lib", "detect-image"));

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const GIF = Buffer.from("GIF89a\u0001\u0000", "latin1");
const WEBP = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([0x10, 0, 0, 0]),
  Buffer.from("WEBPVP8 "),
]);

describe("upload provider", () => {
  let s3;
  let instance;

  beforeEach(() => {
    s3 = {
      upload: jest.fn((params, cb) =>
        cb(null, { Location: `https://bucket.example/${params.Key}` })
      ),
      deleteObject: jest.fn((params, cb) => cb(null, {})),
    };
    jest.spyOn(AWS, "S3").mockImplementation(() => s3);
    instance = provider.init({ pathPrefix: "uploads/" });
  });

  afterEach(() => jest.restoreAllMocks());

  const makeFile = (buffer, ext, extra = {}) => ({
    buffer,
    hash: "abc123",
    ext,
    mime: "image/png",
    ...extra,
  });

  test.each([
    ["jpeg", JPEG, ".jpg", "image/jpeg"],
    ["jpeg", JPEG, ".JPEG", "image/jpeg"],
    ["png", PNG, ".png", "image/png"],
    ["gif", GIF, ".gif", "image/gif"],
    ["webp", WEBP, ".webp", "image/webp"],
  ])(
    "accepts %s and sets the detected content type",
    async (_, buf, ext, mime) => {
      const file = makeFile(buf, ext);
      await instance.upload(file);
      expect(s3.upload).toHaveBeenCalledTimes(1);
      const params = s3.upload.mock.calls[0][0];
      expect(params.ContentType).toBe(mime);
      expect(params.ACL).toBe("public-read");
      expect(params.Key).toBe(`uploads/abc123${ext}`);
      expect(file.url).toBe(`https://bucket.example/uploads/abc123${ext}`);
    }
  );

  test("ignores the client supplied mime type", async () => {
    await instance.upload(makeFile(JPEG, ".jpg", { mime: "text/html" }));
    expect(s3.upload.mock.calls[0][0].ContentType).toBe("image/jpeg");
  });

  test("customParams cannot override ACL or ContentType", async () => {
    await instance.upload(makeFile(PNG, ".png"), {
      ACL: "private",
      ContentType: "text/html",
      CacheControl: "max-age=60",
    });
    const params = s3.upload.mock.calls[0][0];
    expect(params.ACL).toBe("public-read");
    expect(params.ContentType).toBe("image/png");
    expect(params.CacheControl).toBe("max-age=60");
  });

  test.each([
    [
      "html renamed .png",
      Buffer.from("<html><script>alert(1)</script>"),
      ".png",
    ],
    ["svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), ".svg"],
    ["svg renamed .png", Buffer.from("<svg onload=alert(1)>"), ".png"],
    ["pdf", Buffer.from("%PDF-1.4"), ".pdf"],
    ["empty", Buffer.alloc(0), ".png"],
    ["riff but not webp", Buffer.from("RIFF\0\0\0\0WAVEfmt "), ".webp"],
  ])("rejects %s and never calls S3", async (_, buf, ext) => {
    await expect(instance.upload(makeFile(buf, ext))).rejects.toThrow(
      /images can be uploaded/
    );
    expect(s3.upload).not.toHaveBeenCalled();
  });

  test("rejects a real image whose extension says otherwise", async () => {
    await expect(instance.upload(makeFile(PNG, ".html"))).rejects.toThrow(
      /extension does not match/
    );
    expect(s3.upload).not.toHaveBeenCalled();
  });

  test("a missing buffer is rejected, not thrown synchronously", async () => {
    await expect(instance.upload({ hash: "x", ext: ".png" })).rejects.toThrow(
      /images can be uploaded/
    );
  });

  test("delete uses the same key as upload, including the prefix", async () => {
    await instance.delete({ hash: "abc123", ext: ".png" });
    expect(s3.deleteObject.mock.calls[0][0].Key).toBe("uploads/abc123.png");
  });

  test.each(["../evil", "a/../b", "/abs", "a b", "a//b", "x/"])(
    "rejects unsafe upload path %j for upload and delete",
    async (badPath) => {
      await expect(
        instance.upload(makeFile(PNG, ".png", { path: badPath }))
      ).rejects.toThrow(/Invalid upload path/);
      await expect(
        instance.delete({ hash: "abc123", ext: ".png", path: badPath })
      ).rejects.toThrow(/Invalid upload path/);
      expect(s3.upload).not.toHaveBeenCalled();
      expect(s3.deleteObject).not.toHaveBeenCalled();
    }
  );

  test("accepts a plain nested folder path", async () => {
    await instance.upload(makeFile(PNG, ".png", { path: "group_1/avatars" }));
    expect(s3.upload.mock.calls[0][0].Key).toBe(
      "uploads/group_1/avatars/abc123.png"
    );
  });

  test("detectImage returns null for non-buffers", () => {
    expect(detectImage("GIF89a")).toBeNull();
    expect(detectImage(undefined)).toBeNull();
  });
});
