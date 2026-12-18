module.exports = {
  settings: {
    cors: {
      headers: [
        "Content-Type",
        "Authorization",
        "X-Frame-Options",
        "X-Captcha-Token",
      ],
    },
    parser: {
      enabled: true,
      multipart: true,
      formidable: {
        // Images only (see the upload provider); phone photos are 3-8MB. Keep this
        // small: uploads are buffered in memory on a 2GB server.
        maxFileSize: 10 * 1024 * 1024, // 10MB
      },
    },
  },
};
