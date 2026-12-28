require("dotenv").config();
const express = require("express");
const path = require("path");
const cookieParser = require("cookie-parser");

const authRoutes = require("./routes/auth");
const triageRoutes = require("./routes/triage");
const hospitalsRoutes = require("./routes/hospitals");
const recommendRoutes = require("./routes/recommend");
const { runSeed } = require("./db/seed");

// Ensure SQLite database is initialized and seeded on startup
try {
  runSeed(false);
} catch (err) {
  console.error("Database initialization warning:", err.message);
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/triage", triageRoutes);
app.use("/api/hospitals", hospitalsRoutes);
app.use("/api/recommend", recommendRoutes);

// Static frontend (login page is public; app.html checks auth client-side
// via /api/auth/me and redirects to /login.html if not signed in)
app.use(express.static(path.join(__dirname, "public")));
app.use("/data", express.static(path.join(__dirname, "data")));

app.get("/", (req, res) => {
  res.redirect("/app.html");
});

app.listen(PORT, () => {
  console.log(`AI-Emergeny server running at http://localhost:${PORT}`);
});
