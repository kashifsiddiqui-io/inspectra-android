import "dotenv/config";
import cors from "cors";
import express from "express";

const app = express();
const port = Number(process.env.PORT || 4000);

app.use(cors({ origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173" }));
app.use(express.json());

app.get("/health", (_request, response) => {
  response.json({ status: "ok", service: "project-b-backend" });
});

app.get("/api/communities", (_request, response) => {
  response.json({ communities: [] });
});

app.listen(port, () => {
  console.log(`Oculus companion service running on port ${port}`);
});
