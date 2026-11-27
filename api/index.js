const { app, initDB } = require("../server");

module.exports = async (req, res) => {
  await initDB().catch((err) => {
    console.error("Vercel DB init warning:", err.message);
  });
  return app(req, res);
};
